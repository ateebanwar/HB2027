'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { QualityBudget } from '@core/contracts/chamber';
import type { TeleportTarget } from '@core/contracts/navigation';
import type { CameraPose } from '@core/contracts/spatial';
import type {
  BirthdayMomentStage,
  PalacePreloadProgress,
  SealProjectedOffset,
  VramSnapshot,
} from '@core/contracts/three-stage';
import {
  getBaselineCapabilities,
  getDeviceCapabilitiesSnapshot,
  subscribeDeviceCapabilities,
} from '@core/device/profiler';
import {
  createGyroscopeFppLook,
  type GyroscopeFppLook,
} from '@engine/input/gyroscope-fpp-look';
import {
  createGyroscopeSensor,
  type GyroscopeSensor,
} from '@engine/input/gyroscope-sensor';
import { PalaceProvider, usePalace } from '@engine/runtime/PalaceProvider';
import {
  createCameraController,
  type CameraController,
} from '@engine/spatial/camera-controller';
import { createFrameMonitor } from '@engine/telemetry/frame-monitor';
import {
  getStageMetricsFromCapabilities,
  ResponsiveStage,
} from '@shared/layout/ResponsiveStage';
import { PalaceHud } from './PalaceHud';
import { PalaceInnerPlaceholder } from './PalaceInnerPlaceholder';
import { SadarDarwaza3DHost, type SealChargeBridge } from './SadarDarwaza3DHost';
import {
  SadarDarwazaShell,
  type ExteriorPhaseSnapshot,
} from './SadarDarwazaShell';
import { NastaleeqText } from '@shared/typography/NastaleeqText';

const INITIAL_POSE: CameraPose = {
  x: 0,
  y: 0,
  z: 0,
  scale: 1,
  focalBlur: 0,
  isSettled: true,
};

const INITIAL_QUALITY_BUDGET: QualityBudget = {
  tier: 'ultra',
  resolutionScale: 1,
  particleMultiplier: 1,
  averageFps: 60,
  jitterMs: 0,
  isPausedByVisibility: false,
};

function PalaceStageContent() {
  const {
    state,
    acts,
    diwan,
    atmosphere,
    audioState,
    enterPalace,
    openCorridor,
    enterChamber,
    stepUp,
    teleportTo,
    unlockAudio,
    playAudioChime,
    setAudioMuted,
    setSealChargeIntensity,
    setAtmosphereMood,
    unlockDiwanCouplet,
  } = usePalace();

  const capabilities = useSyncExternalStore(
    subscribeDeviceCapabilities,
    getDeviceCapabilitiesSnapshot,
    getBaselineCapabilities
  );
  const stageMetrics = useMemo(
    () => getStageMetricsFromCapabilities(capabilities),
    [capabilities]
  );
  const reducedMotion = capabilities.motionPreference === 'reduced';

  const [cameraPose, setCameraPose] = useState<CameraPose>(INITIAL_POSE);
  const [qualityBudget, setQualityBudget] = useState<QualityBudget>(INITIAL_QUALITY_BUDGET);
  const [lastVramDisposed, setLastVramDisposed] = useState<VramSnapshot | null>(null);
  const [is3DReady, setIs3DReady] = useState(false);
  const [preloadProgress, setPreloadProgress] = useState<PalacePreloadProgress>({
    percent: 0,
    stageLabel: 'Loading Mansion Architecture',
    stageLabelUrdu: 'قصرِ کائنات کی عمارت لوڈ ہو رہی ہے',
    complete: false,
  });
  const [showPreloaderOverlay, setShowPreloaderOverlay] = useState(true);
  const [isReturningToGate, setIsReturningToGate] = useState(false);
  const [gyroEnabled, setGyroEnabled] = useState<boolean>(false);
  const [exteriorPhase, setExteriorPhase] = useState<ExteriorPhaseSnapshot>({
    approachProgress: 0,
    gateOpenedByTap: false,
    entryProgress: 0,
  });
  const [focusedDoor, setFocusedDoor] = useState<{
    readonly actId: string;
    readonly titleUrdu: string;
  } | null>(null);
  const [birthdayStage, setBirthdayStage] = useState<BirthdayMomentStage>('idle');

  const cameraRef = useRef<CameraController | null>(null);
  const gyroRef = useRef<GyroscopeSensor | null>(null);
  const gyroFppRef = useRef<GyroscopeFppLook | null>(null);
  const is3DReadyRef = useRef<boolean>(false);
  const sealBridgeRef = useRef<SealChargeBridge | null>(null);
  const sealTrackRef = useRef<HTMLDivElement | null>(null);
  const poseBridgeRef = useRef<((pose: CameraPose) => void) | null>(null);
  const prevLevelRef = useRef(state.location.level);
  const exitedViaWalkRef = useRef(false);

  useEffect(() => {
    // Purge any stale service workers so LAN mobile browsers never serve cached legacy builds.
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => {
          for (const reg of regs) {
            void reg.unregister();
          }
        })
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    // Wait until startup preload & shader warmup finish so loading slices never trigger false FPS downgrades.
    if (!preloadProgress.complete) {
      return;
    }

    const monitor = createFrameMonitor({
      initialPerformanceTier: capabilities.isServer ? 'balanced' : capabilities.performanceTier,
      emitBusEvents: false,
    });
    const unsubMonitor = monitor.subscribe((budget) => {
      setQualityBudget(budget);
    });
    monitor.start();

    return () => {
      unsubMonitor();
      monitor.stop();
    };
  }, [preloadProgress.complete, capabilities.isServer, capabilities.performanceTier]);

  useEffect(() => {
    const camera = createCameraController({
      initialLocation: state.location,
      initialStageMetrics: stageMetrics,
      reducedMotion,
    });
    cameraRef.current = camera;

    const unsubCam = camera.subscribe((nextPose) => {
      if (is3DReadyRef.current && poseBridgeRef.current) {
        poseBridgeRef.current(nextPose);
      } else {
        setCameraPose(nextPose);
      }
    });

    const gyro = createGyroscopeSensor();
    gyroRef.current = gyro;
    const unsubGyro = gyro.subscribe((tilt) => {
      camera.setTilt(tilt);
    });

    const gyroFpp = createGyroscopeFppLook();
    gyroFppRef.current = gyroFpp;
    const syncGyroTimer = window.setTimeout(() => {
      setGyroEnabled(gyroFpp.isEnabled());
    }, 0);
    const unsubGyroFpp = gyroFpp.subscribe((dYaw, dPitch) => {
      sealBridgeRef.current?.applyFppLookDelta(dYaw, dPitch);
    });

    return () => {
      window.clearTimeout(syncGyroTimer);
      unsubGyroFpp();
      gyroFpp.dispose();
      gyroFppRef.current = null;
      unsubGyro();
      gyro.dispose();
      gyroRef.current = null;
      unsubCam();
      camera.dispose();
      cameraRef.current = null;
    };
    // Mount controller once per experience lifecycle; dynamic inputs sync below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    cameraRef.current?.setLocation(state.location);
    const bridge = sealBridgeRef.current;
    const prevLevel = prevLevelRef.current;
    prevLevelRef.current = state.location.level;

    if (bridge && prevLevel !== state.location.level) {
      if (state.location.level === 'gate') {
        if (exitedViaWalkRef.current) {
          exitedViaWalkRef.current = false;
        } else {
          const telemetry = bridge.getPalaceStageTelemetry();
          if (telemetry && telemetry.activeZone === 'courtyard') {
            bridge.flyBackToGate({ reducedMotion });
          }
        }
      } else if (state.location.level === 'courtyard') {
        exitedViaWalkRef.current = false;
        const telemetry = bridge.getPalaceStageTelemetry();
        if (telemetry && (telemetry.activeZone === 'gate' || prevLevel === 'corridor')) {
          bridge.syncPalaceZone('courtyard');
        }
      }
    }
  }, [reducedMotion, state.location]);

  useEffect(() => {
    setAtmosphereMood(atmosphere.period, state.location.level);
  }, [atmosphere.period, setAtmosphereMood, state.location.level]);

  useEffect(() => {
    cameraRef.current?.setStageMetrics(stageMetrics);
    cameraRef.current?.setReducedMotion(reducedMotion);
  }, [stageMetrics, reducedMotion]);

  const handleUnlockStart = useCallback(() => {
    void unlockAudio();
    if (gyroRef.current) {
      void gyroRef.current.requestPermission();
    }
    const fppGyro = gyroFppRef.current;
    if (fppGyro && !fppGyro.isEnabled() && fppGyro.getPermissionState() === 'prompt') {
      void fppGyro.enable().then((res) => {
        setGyroEnabled(res === 'granted');
      });
    }
    playAudioChime('tap');
  }, [playAudioChime, unlockAudio]);

  const handleToggleGyro = useCallback(() => {
    const fppGyro = gyroFppRef.current;
    if (!fppGyro) return;
    if (fppGyro.isEnabled()) {
      fppGyro.disable();
      setGyroEnabled(false);
    } else {
      void fppGyro.enable().then((res) => {
        setGyroEnabled(res === 'granted');
      });
    }
  }, []);

  const handleChargeStep = useCallback(
    (progress: number) => {
      playAudioChime('seal-tick', progress);
    },
    [playAudioChime]
  );

  const handleUnlockSequenceStart = useCallback(() => {
    setSealChargeIntensity(0);
    playAudioChime('unlock');
  }, [playAudioChime, setSealChargeIntensity]);

  const handleUnlockComplete = useCallback(() => {
    setSealChargeIntensity(0);
    enterPalace();
  }, [enterPalace, setSealChargeIntensity]);

  const handleStepBack = useCallback(() => {
    if (isReturningToGate) return;
    if (state.location.level === 'courtyard' && sealBridgeRef.current) {
      setIsReturningToGate(true);
      setFocusedDoor(null);
      sealBridgeRef.current.flyBackToGate({
        reducedMotion,
        onGateRestored: () => {
          setIsReturningToGate(false);
          stepUp();
        },
      });
      return;
    }
    stepUp();
  }, [isReturningToGate, reducedMotion, state.location.level, stepUp]);

  const handleDroneScrollDelta = useCallback((deltaNormalized: number) => {
    sealBridgeRef.current?.applyDroneScrollDelta(deltaNormalized);
  }, []);

  const handleDroneHorizontalDelta = useCallback((deltaNormalized: number) => {
    sealBridgeRef.current?.applyDroneHorizontalDelta(deltaNormalized);
  }, []);

  const handleFppLookDelta = useCallback((deltaYawRad: number, deltaPitchRad: number) => {
    sealBridgeRef.current?.applyFppLookDelta(deltaYawRad, deltaPitchRad);
  }, []);

  const handleExteriorPhaseChange = useCallback(
    (phase: {
      readonly approachProgress: number;
      readonly gateOpenedByTap: boolean;
      readonly entryProgress: number;
      readonly enteredMansion: boolean;
    }) => {
      setExteriorPhase({
        approachProgress: phase.approachProgress,
        gateOpenedByTap: phase.gateOpenedByTap,
        entryProgress: phase.entryProgress,
      });
      if (phase.enteredMansion && prevLevelRef.current === 'gate') {
        exitedViaWalkRef.current = false;
        playAudioChime('unlock');
        enterPalace();
      } else if (!phase.enteredMansion && prevLevelRef.current === 'courtyard') {
        exitedViaWalkRef.current = true;
        stepUp();
      }
    },
    [enterPalace, playAudioChime, stepUp]
  );

  const handleCanvasTap = useCallback(
    (normalizedX: number, normalizedY: number) => {
      const hitActId = sealBridgeRef.current?.handleCanvasTap(normalizedX, normalizedY) ?? null;
      if (hitActId === '__birthday_balloon__') {
        playAudioChime('balloon-pop');
      } else if (hitActId === '__birthday_letter__') {
        playAudioChime('letter-unfold');
      } else if (hitActId) {
        playAudioChime('tap');
      }
    },
    [playAudioChime]
  );

  const handleCloseBirthdayLetter = useCallback(() => {
    sealBridgeRef.current?.closeBirthdayLetter();
  }, []);

  const handleBirthdayStageChange = useCallback((stage: BirthdayMomentStage) => {
    setBirthdayStage(stage);
  }, []);

  const handleUnfocusDoor = useCallback(() => {
    sealBridgeRef.current?.focusWingDoor(null);
  }, []);

  const handleWingDoorEnterCommit = useCallback(
    (actId: string) => {
      playAudioChime('unlock');
      openCorridor(actId);
    },
    [openCorridor, playAudioChime]
  );

  const handleFocusedDoorChange = useCallback(
    (actId: string | null, titleUrdu: string | null) => {
      if (actId && titleUrdu) {
        setFocusedDoor({ actId, titleUrdu });
      } else {
        setFocusedDoor(null);
      }
    },
    []
  );

  const handleEntranceCelebration = useCallback(() => {
    playAudioChime('celebration');
  }, [playAudioChime]);

  const handleTeleport = useCallback(
    (target: TeleportTarget) => {
      if (target.level === 'gate' && state.location.level !== 'gate' && sealBridgeRef.current) {
        setIsReturningToGate(true);
        sealBridgeRef.current.flyBackToGate({
          reducedMotion,
          onGateRestored: () => {
            setIsReturningToGate(false);
            teleportTo(target);
          },
        });
        return;
      }
      if (target.level !== 'gate' && sealBridgeRef.current) {
        sealBridgeRef.current.syncPalaceZone('courtyard');
      }
      teleportTo(target);
    },
    [reducedMotion, state.location.level, teleportTo]
  );

  const handleSealScreenOffset = useCallback((_offset: SealProjectedOffset) => {
    void _offset;
  }, []);

  const handle3DSceneReady = useCallback(() => {
    is3DReadyRef.current = true;
    setIs3DReady(true);
    setPreloadProgress({
      percent: 100,
      stageLabel: 'Palace Ready',
      stageLabelUrdu: 'قصرِ کائنات تیار ہے',
      complete: true,
    });
    poseBridgeRef.current = (pose: CameraPose) => {
      sealBridgeRef.current?.setCameraPose(pose);
    };
  }, []);

  const handlePreloadProgress = useCallback((progress: PalacePreloadProgress) => {
    setPreloadProgress(progress);
  }, []);

  useEffect(() => {
    if (!preloadProgress.complete) return;
    const timer = window.setTimeout(() => {
      setShowPreloaderOverlay(false);
    }, 380);
    return () => {
      window.clearTimeout(timer);
    };
  }, [preloadProgress.complete]);

  const handleVramDisposed = useCallback((snapshot: VramSnapshot) => {
    is3DReadyRef.current = false;
    poseBridgeRef.current = null;
    setLastVramDisposed(snapshot);
  }, []);

  const initialZone = state.location.level === 'gate' ? 'gate' : 'courtyard';

  return (
    <ResponsiveStage atmosphereTokens={atmosphere.tokens} immersive>
      <div
        data-palace-experience="true"
        data-palace-fps={qualityBudget.averageFps}
        data-palace-quality-tier={qualityBudget.tier}
        data-audio-unlocked={String(audioState.isUnlocked)}
        data-audio-ambient-active={String(audioState.ambientActive)}
        data-last-vram-geometries={lastVramDisposed?.geometries ?? -1}
        data-last-vram-textures={lastVramDisposed?.textures ?? -1}
        data-last-vram-context-lost={
          lastVramDisposed ? String(lastVramDisposed.contextLost) : 'none'
        }
        className="relative h-full w-full"
      >
        {/* Single Persistent Unified 3D World mounted continuously across gate <-> courtyard */}
        <SadarDarwaza3DHost
          capabilities={capabilities}
          qualityBudget={qualityBudget}
          cameraPose={cameraPose}
          initialZone={initialZone}
          sealChargeBridgeRef={sealBridgeRef}
          onSealScreenOffset={handleSealScreenOffset}
          onSceneReady={handle3DSceneReady}
          onPreloadProgress={handlePreloadProgress}
          onVramDisposed={handleVramDisposed}
          onWingDoorEnterCommit={handleWingDoorEnterCommit}
          onFocusedDoorChange={handleFocusedDoorChange}
          onEntranceCelebration={handleEntranceCelebration}
          onBirthdayStageChange={handleBirthdayStageChange}
          onExteriorPhaseChange={handleExteriorPhaseChange}
        />

        {showPreloaderOverlay ? (
          <div
            data-palace-preloader="true"
            data-preload-percent={preloadProgress.percent}
            data-preload-complete={String(preloadProgress.complete)}
            className="fixed inset-0 z-30 flex flex-col items-center justify-center px-6 text-center transition-opacity duration-350"
            style={{
              opacity: preloadProgress.complete ? 0 : 1,
              pointerEvents: preloadProgress.complete ? 'none' : 'auto',
              background:
                'radial-gradient(ellipse 120% 85% at 50% 24%, #0d2b33 0%, #06181e 50%, #030a0d 100%)',
            }}
          >
            <div className="w-full max-w-sm rounded-3xl border border-[#d4af37]/30 bg-[#051419]/85 px-6 py-8 shadow-[0_24px_60px_rgba(0,0,0,0.65)] backdrop-blur-md">
              <NastaleeqText
                as="h2"
                goldGlow
                className="text-2xl text-[#f5d684]"
                style={{ lineHeight: 2.0 }}
              >
                قصرِ کائنات
              </NastaleeqText>
              <NastaleeqText
                as="p"
                className="mt-1 text-sm text-[#e8dfcc]/90"
                style={{ lineHeight: 1.9 }}
              >
                {preloadProgress.stageLabelUrdu}
              </NastaleeqText>
              <p className="mt-2 text-xs tracking-wider text-[#d4af37]/85 uppercase">
                {preloadProgress.stageLabel}
              </p>
              <div className="mt-5 h-2 w-full overflow-hidden rounded-full border border-[#d4af37]/25 bg-[#030b0e]">
                <div
                  data-preload-bar="true"
                  className="h-full rounded-full transition-[width] duration-150 ease-out"
                  style={{
                    width: `${preloadProgress.percent}%`,
                    background:
                      'linear-gradient(90deg, #9f7c23 0%, #d4af37 50%, #fae39c 100%)',
                    boxShadow: '0 0 12px rgba(245, 214, 132, 0.5)',
                  }}
                />
              </div>
              <p
                data-preload-pct-text="true"
                className="mt-2.5 font-mono text-xs font-semibold tabular-nums text-[#f5d684]"
              >
                {preloadProgress.percent}%
              </p>
            </div>
          </div>
        ) : null}

        {state.location.level === 'gate' ? (
          <SadarDarwazaShell
            is3DReady={is3DReady}
            isExitingToGate={isReturningToGate}
            cameraPose={cameraPose}
            stageMetrics={stageMetrics}
            reducedMotion={reducedMotion}
            exteriorPhase={exteriorPhase}
            sealBridgeRef={sealBridgeRef}
            sealTrackRef={sealTrackRef}
            onUnlockStart={handleUnlockStart}
            onChargeStep={handleChargeStep}
            onChargeAudioSync={setSealChargeIntensity}
            onUnlockSequenceStart={handleUnlockSequenceStart}
            onUnlockComplete={handleUnlockComplete}
          />
        ) : isReturningToGate ? null : (
          <PalaceInnerPlaceholder
            location={state.location}
            acts={acts}
            focusedDoor={focusedDoor}
            birthdayStage={birthdayStage}
            onCloseBirthdayLetter={handleCloseBirthdayLetter}
            onDroneScrollDelta={handleDroneScrollDelta}
            onDroneHorizontalDelta={handleDroneHorizontalDelta}
            onFppLookDelta={handleFppLookDelta}
            onCanvasTap={handleCanvasTap}
            onUnfocusDoor={handleUnfocusDoor}
            onOpenCorridor={openCorridor}
            onEnterChamber={enterChamber}
            onStepBack={handleStepBack}
            onUnlockSampleCouplet={unlockDiwanCouplet}
          />
        )}

        <PalaceHud
          location={state.location}
          acts={acts}
          diwan={diwan}
          audioState={audioState}
          gyroEnabled={gyroEnabled}
          onToggleGyro={handleToggleGyro}
          onUnlockAudio={unlockAudio}
          onToggleMute={setAudioMuted}
          onStepBack={handleStepBack}
          onTeleport={handleTeleport}
        />
      </div>
    </ResponsiveStage>
  );
}

/** Top-level user-facing Qasr-e-Kainaat Palace UI experience. */
export function PalaceExperience() {
  const capabilities = useSyncExternalStore(
    subscribeDeviceCapabilities,
    getDeviceCapabilitiesSnapshot,
    getBaselineCapabilities
  );

  return (
    <PalaceProvider performanceTier={capabilities.performanceTier}>
      <PalaceStageContent />
    </PalaceProvider>
  );
}
