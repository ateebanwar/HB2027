'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { QualityBudget } from '@core/contracts/chamber';
import type { TeleportTarget } from '@core/contracts/navigation';
import type { CameraPose } from '@core/contracts/spatial';
import type { StargazingHudSnapshot } from '@core/contracts/stargazing-room';
import type {
  BirthdayMomentStage,
  MemoryGalleryHudSnapshot,
  PalacePreloadProgress,
  SealProjectedOffset,
  VramSnapshot,
} from '@core/contracts/three-stage';
import {
  getBaselineCapabilities,
  getDeviceCapabilitiesSnapshot,
  subscribeDeviceCapabilities,
} from '@core/device/profiler';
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
    setAmbientDucking,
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
  const [memoryGalleryState, setMemoryGalleryState] = useState<MemoryGalleryHudSnapshot | null>(
    null
  );
  const [stargazingState, setStargazingState] = useState<StargazingHudSnapshot | null>(null);
  const prevOpenScrollIdRef = useRef<string | null>(null);
  const prevCardFloatingRef = useRef<boolean>(false);
  const prevLanternLitRef = useRef<boolean>(false);
  const prevLetterSavedRef = useRef<boolean>(false);
  const prevStarDescendedRef = useRef<boolean>(false);
  const prevGazeSecStepRef = useRef<number>(0);

  const cameraRef = useRef<CameraController | null>(null);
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

  const monitorRef = useRef<ReturnType<typeof createFrameMonitor> | null>(null);

  useEffect(() => {
    // Wait until startup preload & shader warmup finish so loading slices never trigger false FPS downgrades.
    if (!preloadProgress.complete) {
      return;
    }

    const monitor = createFrameMonitor({
      initialPerformanceTier: capabilities.isServer ? 'balanced' : capabilities.performanceTier,
      emitBusEvents: false,
    });
    monitorRef.current = monitor;
    const unsubMonitor = monitor.subscribe((budget) => {
      setQualityBudget((prev) => {
        if (
          prev.tier === budget.tier &&
          prev.resolutionScale === budget.resolutionScale &&
          prev.particleMultiplier === budget.particleMultiplier &&
          prev.isPausedByVisibility === budget.isPausedByVisibility &&
          Math.abs(prev.averageFps - budget.averageFps) < 2
        ) {
          return prev;
        }
        return budget;
      });
    });
    monitor.start();

    return () => {
      unsubMonitor();
      monitor.stop();
      monitorRef.current = null;
    };
  }, [preloadProgress.complete, capabilities.isServer, capabilities.performanceTier]);

  const handle3DFrameDelta = useCallback((dtMs: number) => {
    monitorRef.current?.recordFrameDelta(dtMs);
  }, []);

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

    return () => {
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
    (normalizedX: number, normalizedY: number): string | null => {
      const hitActId = sealBridgeRef.current?.handleCanvasTap(normalizedX, normalizedY) ?? null;
      if (hitActId === '__birthday_balloon__') {
        playAudioChime('balloon-pop');
      } else if (hitActId === '__birthday_letter__') {
        playAudioChime('letter-unfold');
      } else if (hitActId) {
        playAudioChime('tap');
      }
      return hitActId;
    },
    [playAudioChime]
  );

  const handleCloseBirthdayLetter = useCallback(() => {
    sealBridgeRef.current?.closeBirthdayLetter();
  }, []);

  const handleBirthdayStageChange = useCallback((stage: BirthdayMomentStage) => {
    setBirthdayStage(stage);
  }, []);

  const handleMemoryGalleryStateChange = useCallback(
    (next: MemoryGalleryHudSnapshot) => {
      setMemoryGalleryState(next);
      setAmbientDucking(next.active && next.videoAudioDucked ? 0.18 : 1.0);
      if (next.cardFloating && !prevCardFloatingRef.current) {
        playAudioChime('letter-unfold');
      } else if (next.focusedFrameId && next.focusedFrameId !== prevOpenScrollIdRef.current) {
        playAudioChime('tap');
      }
      prevOpenScrollIdRef.current = next.focusedFrameId;
      prevCardFloatingRef.current = Boolean(next.cardFloating);
    },
    [playAudioChime, setAmbientDucking]
  );

  const handleStepMemoryVideoSlide = useCallback((delta: -1 | 1) => {
    sealBridgeRef.current?.stepMemoryVideoSlide(delta);
  }, []);

  const handleSetMemoryCardFloating = useCallback((floating: boolean) => {
    sealBridgeRef.current?.setMemoryCardFloating(floating);
  }, []);

  const handleExitMemoryFocusLock = useCallback(() => {
    sealBridgeRef.current?.exitMemoryFocusLock();
  }, []);

  const handleSetMemoryVideoReaderOpen = useCallback((open: boolean) => {
    sealBridgeRef.current?.setMemoryVideoReaderOpen(open);
  }, []);

  const handleToggleMemoryVideoPlayback = useCallback(() => {
    sealBridgeRef.current?.toggleMemoryVideoPlayback();
  }, []);

  const handleStargazingStateChange = useCallback(
    (next: StargazingHudSnapshot) => {
      setStargazingState(next);
      if (next.lanternLit && !prevLanternLitRef.current) {
        playAudioChime('unlock');
      }
      if (next.letterSaved && !prevLetterSavedRef.current) {
        playAudioChime('seal');
      }
      const gazeStep = next.isStarInFrame ? Math.floor(next.gazeElapsedSec) : 0;
      if (gazeStep > prevGazeSecStepRef.current && !next.starDescended) {
        playAudioChime('seal-tick', gazeStep / 4);
      }
      if (next.starDescended && !prevStarDescendedRef.current) {
        playAudioChime('star-descent');
      }
      prevLanternLitRef.current = next.lanternLit;
      prevLetterSavedRef.current = next.letterSaved;
      prevStarDescendedRef.current = next.starDescended;
      prevGazeSecStepRef.current = gazeStep;
    },
    [playAudioChime]
  );

  const handleUpdateStargazingWishText = useCallback((wishText: string) => {
    sealBridgeRef.current?.updateStargazingWishText(wishText);
  }, []);

  const handleSubmitStargazingWishLetter = useCallback((wishText: string) => {
    sealBridgeRef.current?.submitStargazingWishLetter(wishText);
  }, []);

  const handleCloseStargazingWishLetter = useCallback(() => {
    sealBridgeRef.current?.closeStargazingWishLetter();
  }, []);

  const handleSetTelescopeActive = useCallback((active: boolean) => {
    sealBridgeRef.current?.setTelescopeActive(active);
  }, []);

  const handlePanTelescopeView = useCallback((deltaYawRad: number, deltaPitchRad: number) => {
    sealBridgeRef.current?.panTelescopeView(deltaYawRad, deltaPitchRad);
  }, []);

  const handleSetTelescopeZoom = useCallback((zoom: number) => {
    sealBridgeRef.current?.setTelescopeZoom(zoom);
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

  const isInteractiveUnlocked = !showPreloaderOverlay && preloadProgress.complete;

  useEffect(() => {
    if (!preloadProgress.complete) return;
    const timer = window.setTimeout(() => {
      setShowPreloaderOverlay(false);
    }, 380);
    return () => {
      window.clearTimeout(timer);
    };
  }, [preloadProgress.complete]);

  useEffect(() => {
    if (!is3DReady) return;
    sealBridgeRef.current?.setPreloaderUnlocked?.(isInteractiveUnlocked);
  }, [is3DReady, isInteractiveUnlocked]);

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
          onFrameDelta={handle3DFrameDelta}
          onVramDisposed={handleVramDisposed}
          onWingDoorEnterCommit={handleWingDoorEnterCommit}
          onFocusedDoorChange={handleFocusedDoorChange}
          onEntranceCelebration={handleEntranceCelebration}
          onBirthdayStageChange={handleBirthdayStageChange}
          onMemoryGalleryStateChange={handleMemoryGalleryStateChange}
          onStargazingStateChange={handleStargazingStateChange}
          onExteriorPhaseChange={handleExteriorPhaseChange}
        />

        {showPreloaderOverlay ? (
          <div
            data-palace-preloader="true"
            data-preload-percent={preloadProgress.percent}
            data-preload-complete={String(preloadProgress.complete)}
            className="fixed inset-0 z-30 flex flex-col items-center justify-center overflow-hidden px-6 text-center transition-opacity duration-400"
            style={{
              opacity: preloadProgress.complete ? 0 : 1,
              pointerEvents: preloadProgress.complete ? 'none' : 'auto',
              background:
                'radial-gradient(ellipse 110% 85% at 50% 42%, #340b19 0%, #17040b 54%, #080205 100%)',
            }}
          >
            {/* Subtle ambient golden heart sparkles */}
            <div
              className="pointer-events-none relative flex items-center justify-center"
              style={{ width: 'min(260px, 66vw)', height: 'min(240px, 60vw)' }}
            >
              <div
                aria-hidden="true"
                className="absolute inset-0 rounded-full blur-2xl"
                style={{
                  background:
                    'radial-gradient(circle, rgba(224, 52, 92, 0.36) 0%, rgba(232, 180, 110, 0.18) 48%, transparent 72%)',
                }}
              />
              {[
                { top: '6%', left: '12%', delay: '0s', size: 12 },
                { top: '10%', right: '10%', delay: '0.7s', size: 14 },
                { bottom: '16%', left: '8%', delay: '1.3s', size: 10 },
                { bottom: '12%', right: '12%', delay: '0.4s', size: 11 },
              ].map((sp, idx) => (
                <span
                  key={idx}
                  aria-hidden="true"
                  className="absolute text-[#f5d684]"
                  style={{
                    ...sp,
                    fontSize: `${sp.size}px`,
                    animation: `qasr-sparkle-float 3.2s ease-in-out ${sp.delay} infinite`,
                    textShadow: '0 0 10px rgba(245, 214, 132, 0.8)',
                  }}
                >
                  ✦
                </span>
              ))}

              {/* 3D Glossy Crimson & Rose-Gold Heart SVG with smooth bottom-to-top liquid fill */}
              <svg
                viewBox="0 0 240 220"
                className="relative h-full w-full"
                style={{
                  animation: 'qasr-heart-pulse 2.6s ease-in-out infinite',
                }}
                aria-hidden="true"
              >
                <defs>
                  <clipPath id="qasr-heart-clip">
                    <path d="M120 202 C120 202 22 142 22 72 C22 36 50 14 82 14 C102 14 114 25 120 38 C126 25 138 14 158 14 C190 14 218 36 218 72 C218 142 120 202 120 202 Z" />
                  </clipPath>
                  <linearGradient id="qasr-heart-empty" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#3d0e1d" />
                    <stop offset="55%" stopColor="#260711" />
                    <stop offset="100%" stopColor="#140308" />
                  </linearGradient>
                  <linearGradient id="qasr-heart-liquid" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ff6b8b" />
                    <stop offset="35%" stopColor="#d91a46" />
                    <stop offset="78%" stopColor="#9c0b2a" />
                    <stop offset="100%" stopColor="#5e0518" />
                  </linearGradient>
                  <linearGradient id="qasr-heart-rim" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#fff0c8" />
                    <stop offset="45%" stopColor="#e8b46e" />
                    <stop offset="100%" stopColor="#b5763a" />
                  </linearGradient>
                  <radialGradient id="qasr-heart-gloss" cx="34%" cy="28%" r="48%">
                    <stop offset="0%" stopColor="rgba(255, 240, 244, 0.52)" />
                    <stop offset="50%" stopColor="rgba(255, 190, 206, 0.12)" />
                    <stop offset="100%" stopColor="rgba(255, 255, 255, 0)" />
                  </radialGradient>
                </defs>

                {/* Shadowed crimson heart core */}
                <path
                  d="M120 202 C120 202 22 142 22 72 C22 36 50 14 82 14 C102 14 114 25 120 38 C126 25 138 14 158 14 C190 14 218 36 218 72 C218 142 120 202 120 202 Z"
                  fill="url(#qasr-heart-empty)"
                />

                {/* Smooth bottom-to-top liquid crimson-rose progress fill */}
                <g clipPath="url(#qasr-heart-clip)">
                  <rect
                    x="0"
                    y={204 - (preloadProgress.percent / 100) * 194}
                    width="240"
                    height="220"
                    fill="url(#qasr-heart-liquid)"
                    className="transition-[y] duration-200 ease-out"
                  />
                  {/* Soft glowing liquid meniscus shimmer */}
                  <rect
                    x="0"
                    y={202 - (preloadProgress.percent / 100) * 194}
                    width="240"
                    height="6"
                    fill="rgba(255, 224, 184, 0.65)"
                    className="transition-[y] duration-200 ease-out"
                  />
                </g>

                {/* Glossy 3D dome specular highlight + rose-gold rim */}
                <path
                  d="M120 202 C120 202 22 142 22 72 C22 36 50 14 82 14 C102 14 114 25 120 38 C126 25 138 14 158 14 C190 14 218 36 218 72 C218 142 120 202 120 202 Z"
                  fill="url(#qasr-heart-gloss)"
                  stroke="url(#qasr-heart-rim)"
                  strokeWidth="4.2"
                />
              </svg>

              {/* Glowing Liquid-Gold "رُخسار" centered cleanly inside the heart */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center pb-3">
                <NastaleeqText
                  as="span"
                  goldGlow
                  className="text-4xl font-bold text-[#ffeaa8] sm:text-5xl"
                  style={{
                    lineHeight: 1.6,
                    textShadow: '0 0 22px rgba(255, 226, 140, 0.85), 0 3px 10px rgba(45, 5, 16, 0.9)',
                  }}
                >
                  رُخسار
                </NastaleeqText>
              </div>
            </div>

            {/* Romantic Urdu anticipation caption + refined rose-gold percentage pill (zero technical logs!) */}
            <div className="mt-5 flex max-w-md flex-col items-center gap-3">
              <NastaleeqText
                as="p"
                goldGlow
                data-preloader-romantic-line="true"
                className="text-lg text-[#fce7d8] sm:text-xl"
                style={{ lineHeight: 2.0 }}
              >
                {preloadProgress.percent < 35
                  ? 'رُخسار کے لیے ایک خاص دنیا سجائی جا رہی ہے...'
                  : preloadProgress.percent < 75
                    ? 'قصرِ کائنات کے دروازے کھلنے ہی والے ہیں...'
                    : 'بس چند لمحے، آپ کا سرپرائز تیار ہے...'}
              </NastaleeqText>
              <span
                data-preload-pct-text="true"
                className="qasr-romantic-pill inline-flex min-w-[76px] items-center justify-center rounded-full px-4 py-1 font-mono text-xs font-semibold tabular-nums text-[#f5d684]"
              >
                {preloadProgress.percent}%
              </span>
            </div>
          </div>
        ) : null}

        {state.location.level === 'gate' ? (
          <SadarDarwazaShell
            is3DReady={is3DReady}
            isInteractiveUnlocked={isInteractiveUnlocked}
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
            isInteractiveUnlocked={isInteractiveUnlocked}
            focusedDoor={focusedDoor}
            birthdayStage={birthdayStage}
            memoryGalleryState={memoryGalleryState}
            stargazingState={stargazingState}
            onCloseBirthdayLetter={handleCloseBirthdayLetter}
            onStepMemoryVideoSlide={handleStepMemoryVideoSlide}
            onSetMemoryCardFloating={handleSetMemoryCardFloating}
            onExitMemoryFocusLock={handleExitMemoryFocusLock}
            onSetMemoryVideoReaderOpen={handleSetMemoryVideoReaderOpen}
            onToggleMemoryVideoPlayback={handleToggleMemoryVideoPlayback}
            onUpdateStargazingWishText={handleUpdateStargazingWishText}
            onSubmitStargazingWishLetter={handleSubmitStargazingWishLetter}
            onCloseStargazingWishLetter={handleCloseStargazingWishLetter}
            onSetTelescopeActive={handleSetTelescopeActive}
            onPanTelescopeView={handlePanTelescopeView}
            onSetTelescopeZoom={handleSetTelescopeZoom}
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
          suppressTopRightAudio={Boolean(
            (memoryGalleryState?.active &&
              (memoryGalleryState.focusedFrameId || memoryGalleryState.videoReaderOpen)) ||
              (stargazingState?.active &&
                (stargazingState.letterOpen || stargazingState.telescopeActive))
          )}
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
