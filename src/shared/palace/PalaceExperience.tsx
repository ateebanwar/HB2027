'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { QualityBudget } from '@core/contracts/chamber';
import type { TeleportTarget } from '@core/contracts/navigation';
import type { CameraPose } from '@core/contracts/spatial';
import type { SealProjectedOffset, VramSnapshot } from '@core/contracts/three-stage';
import {
  getBaselineCapabilities,
  getDeviceCapabilitiesSnapshot,
  subscribeDeviceCapabilities,
} from '@core/device/profiler';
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
  applySealScreenOffsetToTrack,
  SadarDarwazaShell,
} from './SadarDarwazaShell';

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
  const [isReturningToGate, setIsReturningToGate] = useState(false);
  const [focusedDoor, setFocusedDoor] = useState<{
    readonly actId: string;
    readonly titleUrdu: string;
  } | null>(null);

  const cameraRef = useRef<CameraController | null>(null);
  const gyroRef = useRef<GyroscopeSensor | null>(null);
  const is3DReadyRef = useRef<boolean>(false);
  const sealBridgeRef = useRef<SealChargeBridge | null>(null);
  const sealTrackRef = useRef<HTMLDivElement | null>(null);
  const poseBridgeRef = useRef<((pose: CameraPose) => void) | null>(null);
  const prevLevelRef = useRef(state.location.level);

  useEffect(() => {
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
  }, [capabilities.isServer, capabilities.performanceTier]);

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

    return () => {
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
        const telemetry = bridge.getPalaceStageTelemetry();
        if (telemetry && telemetry.activeZone === 'courtyard') {
          bridge.flyBackToGate({ reducedMotion });
        }
      } else if (state.location.level === 'courtyard') {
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
    playAudioChime('tap');
  }, [playAudioChime, unlockAudio]);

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

  const handleCanvasTap = useCallback(
    (normalizedX: number, normalizedY: number) => {
      const hitActId = sealBridgeRef.current?.handleCanvasTap(normalizedX, normalizedY) ?? null;
      if (hitActId) {
        playAudioChime('tap');
      }
    },
    [playAudioChime]
  );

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

  const handleSealScreenOffset = useCallback((offset: SealProjectedOffset) => {
    applySealScreenOffsetToTrack(sealTrackRef.current, offset);
  }, []);

  const handle3DSceneReady = useCallback(() => {
    is3DReadyRef.current = true;
    setIs3DReady(true);
    poseBridgeRef.current = (pose: CameraPose) => {
      sealBridgeRef.current?.setCameraPose(pose);
    };
  }, []);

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
          onVramDisposed={handleVramDisposed}
          onWingDoorEnterCommit={handleWingDoorEnterCommit}
          onFocusedDoorChange={handleFocusedDoorChange}
        />

        {state.location.level === 'gate' ? (
          <SadarDarwazaShell
            is3DReady={is3DReady}
            isExitingToGate={isReturningToGate}
            cameraPose={cameraPose}
            stageMetrics={stageMetrics}
            reducedMotion={reducedMotion}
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
            onDroneScrollDelta={handleDroneScrollDelta}
            onDroneHorizontalDelta={handleDroneHorizontalDelta}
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
