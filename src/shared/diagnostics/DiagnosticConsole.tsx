'use client';

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CircadianOverride } from '@core/contracts/atmosphere';
import type { ChamberBlueprint, UrduCouplet } from '@core/contracts/blueprint';
import type {
  ChamberErrorReport,
  DeviceCapabilities,
  QualityBudget,
  SandboxMetrics,
} from '@core/contracts/chamber';
import type {
  GestureEvent,
  HapticPattern,
  PressHoldState,
  TiltVector,
} from '@core/contracts/input';
import type { CameraPose, DepthLayerSpec } from '@core/contracts/spatial';
import type {
  ThreeQualityTier,
  ThreeSceneTelemetry,
  VramSnapshot,
} from '@core/contracts/three-stage';
import type { NetworkOverridePreset } from '@core/contracts/streaming';
import type {
  PhaseCertificationStatus,
  StressBenchmarkReport,
  StressProgressUpdate,
} from '@core/contracts/telemetry';
import { coreEventBus } from '@core/events/bus';
import {
  encodeLocationHash,
  formatLocationKey,
  getLocationDepth,
} from '@core/navigation/machine';
import { projectDepthLayers } from '@core/spatial/camera-math';
import { analyzeUrduText } from '@core/typography/urdu-metrics';
import type { ChimeKind } from '@engine/audio/synth-engine';
import { archetypeRegistry } from '@engine/blueprint/archetype-registry';
import { loadIsolatedLibrary } from '@engine/isolation/library-guard';
import { createGestureRecognizer } from '@engine/input/gesture-recognizer';
import {
  createGyroscopeSensor,
  type GyroscopeSensor,
} from '@engine/input/gyroscope-sensor';
import { isHapticsSupported, triggerHaptic } from '@engine/input/haptics';
import { ChamberHost } from '@engine/runtime/ChamberHost';
import { usePalace } from '@engine/runtime/PalaceProvider';
import {
  createCameraController,
  type CameraController,
} from '@engine/spatial/camera-controller';
import { createFrameMonitor } from '@engine/telemetry/frame-monitor';
import { createChamberSandbox } from '@engine/sandbox/resource-ledger';
import { runArchitectureCertification } from '@engine/telemetry/stress-runner';
import { ACTS, CHAMBER_MANIFEST } from '@registry/manifest';
import { chamberRegistry, createChamberRegistry } from '@registry/resolver';
import { getStageMetricsFromCapabilities } from '@shared/layout/ResponsiveStage';

const ENABLE_XRAY_PROVING_GROUND = true;
const ENABLE_THREE_PROVING_STAGE = true;

const LazyThreeProvingChamber = lazy(() => import('@chambers/_stress/ThreeProvingChamber'));
const THREE_QUALITY_TIERS: readonly (ThreeQualityTier | 'auto')[] = [
  'auto',
  'ultra',
  'balanced',
  'performance',
];

const ALL_PROBE_CHAMBERS = [
  { actId: 'act-1', chamberId: '_template' },
  { actId: 'act-1', chamberId: '_probe-alpha' },
  { actId: 'act-2', chamberId: '_probe-beta' },
  { actId: 'act-2', chamberId: '_probe-gamma' },
  { actId: 'act-3', chamberId: '_probe-delta' },
] as const;

const NETWORK_PRESETS: readonly NetworkOverridePreset[] = [
  'auto',
  'fast-4g',
  'slow-3g',
  'save-data',
  'offline',
];

const CIRCADIAN_OVERRIDES: readonly CircadianOverride[] = [
  'auto',
  'chandni-midnight',
  'tahajjud-night',
  'fajr-dawn',
  'roz-daylight',
  'shaam-twilight',
];

const SAMPLE_COUPLETS: readonly UrduCouplet[] = [
  {
    id: 'couplet-act2-01',
    chamberId: '_probe-beta',
    actId: 'act-2',
    actOrder: 2,
    chamberOrder: 0,
    misraFirst: 'ستاروں سے آگے جہاں اور بھی ہیں',
    misraSecond: 'ابھی عشق کے امتحاں اور بھی ہیں',
  },
  {
    id: 'couplet-act1-01',
    chamberId: '_probe-alpha',
    actId: 'act-1',
    actOrder: 1,
    chamberOrder: 1,
    misraFirst: 'دلِ ناداں تجھے ہوا کیا ہے',
    misraSecond: 'آخر اس درد کی دوا کیا ہے',
  },
  {
    id: 'couplet-act3-01',
    chamberId: '_probe-delta',
    actId: 'act-3',
    actOrder: 3,
    chamberOrder: 0,
    misraFirst: 'ہزاروں خواہشیں ایسی کہ ہر خواہش پہ دم نکلے',
    misraSecond: 'بہت نکلے مرے ارمان لیکن پھر بھی کم نکلے',
  },
];

const SAMPLE_BLUEPRINT: ChamberBlueprint<{ readonly constellationCount: number }> = {
  chamberId: '_blueprint-probe',
  actId: 'act-2',
  archetypeId: 'star-map',
  config: { constellationCount: 12 },
  couplet: SAMPLE_COUPLETS[0]!,
};

const SAMPLE_DEPTH_LAYERS: readonly DepthLayerSpec[] = [
  { id: 'sky-backdrop', depthFactor: 0.0, maxParallaxPx: 12, focalPlaneZ: 0 },
  { id: 'palace-arch', depthFactor: 0.5, maxParallaxPx: 12, focalPlaneZ: 1.5 },
  { id: 'foreground-portal', depthFactor: 1.0, maxParallaxPx: 12, focalPlaneZ: 3 },
];

const HAPTIC_PATTERNS: readonly HapticPattern[] = [
  'tick',
  'seal-charge',
  'door-unlock',
  'chamber-complete',
];

const CHIME_KINDS: readonly ChimeKind[] = ['tap', 'seal', 'unlock', 'complete'];

const INITIAL_QUALITY_BUDGET: QualityBudget = {
  tier: 'ultra',
  resolutionScale: 1,
  particleMultiplier: 1,
  averageFps: 60,
  jitterMs: 0,
  isPausedByVisibility: false,
};

const INITIAL_CAMERA_POSE: CameraPose = {
  x: 0,
  y: 0,
  z: 0,
  scale: 1,
  focalBlur: 0,
};

const INITIAL_TILT: TiltVector = {
  pitch: 0,
  roll: 0,
  source: 'none',
  permissionState: 'unsupported',
  timestamp: 0,
};

const INITIAL_HOLD: PressHoldState = {
  phase: 'idle',
  progress: 0,
  elapsedMs: 0,
  durationMs: 650,
};

export function DiagnosticConsole({ capabilities }: { readonly capabilities: DeviceCapabilities }) {
  const {
    state,
    progress,
    acts,
    storageBackend,
    isHydrated,
    networkProfile,
    networkOverride,
    streamingPolicy,
    slidingWindow,
    diwan,
    atmosphere,
    atmosphereOverride,
    audioState,
    setNetworkOverride,
    setAtmosphereOverride,
    unlockDiwanCouplet,
    resetDiwan,
    unlockAudio,
    playAudioChime,
    toggleAudioDrone,
    setAudioMuted,
    evictWarmCache,
    enterPalace,
    openCorridor,
    enterChamber,
    stepUp,
    nextChamber,
    prevChamber,
    teleportTo,
    markChamberCompleted,
    markChamberErrored,
    resetProgress,
  } = usePalace();

  const validation = useMemo(() => chamberRegistry.getValidationResult(), []);
  const stageMetrics = useMemo(() => getStageMetricsFromCapabilities(capabilities), [capabilities]);
  const urduProbeMetrics = useMemo(
    () =>
      analyzeUrduText(`${SAMPLE_COUPLETS[1]!.misraFirst} ${SAMPLE_COUPLETS[1]!.misraSecond}`),
    []
  );

  const [busListenerCount, setBusListenerCount] = useState(0);
  const [cachedModules, setCachedModules] = useState(0);
  const [eventLog, setEventLog] = useState<readonly string[]>([]);
  const [lastErrorReport, setLastErrorReport] = useState<ChamberErrorReport | null>(null);
  const [qualityBudget, setQualityBudget] = useState<QualityBudget>(INITIAL_QUALITY_BUDGET);
  const [activeSandboxMetrics, setActiveSandboxMetrics] = useState<SandboxMetrics | null>(null);
  const [lastDisposedSandbox, setLastDisposedSandbox] = useState<SandboxMetrics | null>(null);

  const [cameraPose, setCameraPose] = useState<CameraPose>(INITIAL_CAMERA_POSE);
  const [tiltVector, setTiltVector] = useState<TiltVector>(INITIAL_TILT);
  const [holdState, setHoldState] = useState<PressHoldState>(INITIAL_HOLD);
  const [lastGestureSummary, setLastGestureSummary] = useState<string>('none');
  const [lastHapticResult, setLastHapticResult] = useState<string>('idle');
  const [hapticsSupported, setHapticsSupported] = useState<boolean>(false);
  const [blueprintStatus, setBlueprintStatus] = useState<string>('not resolved');
  const [longTaskCount, setLongTaskCount] = useState<number>(0);
  const [hotPlugResult, setHotPlugResult] = useState<string>('not run');

  const [certStatus, setCertStatus] = useState<PhaseCertificationStatus>('idle');
  const [certProgress, setCertProgress] = useState<StressProgressUpdate | null>(null);
  const [certReport, setCertReport] = useState<StressBenchmarkReport | null>(null);

  const [showThreeProvingStage, setShowThreeProvingStage] = useState<boolean>(false);
  const [threeCycleKey, setThreeCycleKey] = useState<number>(0);
  const [threeTierOverride, setThreeTierOverride] = useState<ThreeQualityTier | 'auto'>('auto');
  const [threeTelemetry, setThreeTelemetry] = useState<ThreeSceneTelemetry | null>(null);
  const [lastThreeVramDisposed, setLastThreeVramDisposed] = useState<VramSnapshot | null>(null);
  const [poolStressStatus, setPoolStressStatus] = useState<'idle' | 'running' | 'passed' | 'failed'>('idle');
  const [poolStressCycle, setPoolStressCycle] = useState<number>(0);
  const [poolStressSummary, setPoolStressSummary] = useState<{
    readonly finalGeometries: number;
    readonly finalTextures: number;
    readonly contextLostCount: number;
    readonly lastTriangles: number;
  }>({
    finalGeometries: -1,
    finalTextures: -1,
    contextLostCount: 0,
    lastTriangles: 0,
  });

  const slidingWindowRef = useRef(slidingWindow);
  const certAbortRef = useRef<AbortController | null>(null);
  const gesturePadRef = useRef<HTMLDivElement | null>(null);
  const cameraControllerRef = useRef<CameraController | null>(null);
  const gyroSensorRef = useRef<GyroscopeSensor | null>(null);
  const threeReadyWaiterRef = useRef<((snapshot: ThreeSceneTelemetry) => void) | null>(null);
  const threeDisposeWaiterRef = useRef<((snapshot: VramSnapshot) => void) | null>(null);

  useEffect(() => {
    slidingWindowRef.current = slidingWindow;
  }, [slidingWindow]);

  const appendLog = useCallback((entry: string) => {
    setEventLog((prev) => [entry, ...prev].slice(0, 10));
  }, []);

  const refreshMetrics = useCallback(() => {
    setBusListenerCount(coreEventBus.listenerCount());
    setCachedModules(chamberRegistry.getCachedModuleCount());
  }, []);

  const handleThreeTelemetry = useCallback((snapshot: ThreeSceneTelemetry) => {
    setThreeTelemetry(snapshot);
    if (snapshot.triangles >= 100_000 && threeReadyWaiterRef.current) {
      const resolve = threeReadyWaiterRef.current;
      threeReadyWaiterRef.current = null;
      resolve(snapshot);
    }
  }, []);

  const handleThreeVramDisposed = useCallback(
    (snapshot: VramSnapshot) => {
      setLastThreeVramDisposed(snapshot);
      if (threeDisposeWaiterRef.current) {
        const resolve = threeDisposeWaiterRef.current;
        threeDisposeWaiterRef.current = null;
        resolve(snapshot);
      } else {
        appendLog(
          `Three VRAM disposed: geo=${snapshot.geometries}, tex=${snapshot.textures}, lost=${String(snapshot.contextLost)}`
        );
      }
    },
    [appendLog]
  );

  const handleRun20CyclePoolStress = useCallback(async () => {
    if (poolStressStatus === 'running') {
      return;
    }
    setPoolStressStatus('running');
    setPoolStressCycle(0);

    try {
      let lastTris = 0;
      let lastGeo = 0;
      let lastTex = 0;
      let maxCtxLost = 0;

      for (let cycle = 1; cycle <= 20; cycle += 1) {
        const telemetryPromise = new Promise<ThreeSceneTelemetry>((resolve) => {
          threeReadyWaiterRef.current = resolve;
        });

        setThreeCycleKey(cycle);
        setShowThreeProvingStage(true);
        const mounted = await telemetryPromise;
        lastTris = mounted.triangles;
        maxCtxLost = Math.max(maxCtxLost, mounted.contextLostCount);

        // Allow 1 compositor frame before tearing down cleanly.
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

        const disposedPromise = new Promise<VramSnapshot>((resolve) => {
          threeDisposeWaiterRef.current = resolve;
        });
        setShowThreeProvingStage(false);
        const disposed = await disposedPromise;

        lastGeo = disposed.geometries;
        lastTex = disposed.textures;
        setPoolStressCycle(cycle);
        setPoolStressSummary({
          finalGeometries: lastGeo,
          finalTextures: lastTex,
          contextLostCount: maxCtxLost,
          lastTriangles: lastTris,
        });

        if (lastGeo !== 0 || lastTex !== 0 || maxCtxLost > 0 || lastTris < 100_000) {
          throw new Error(
            `Pool stress invariant violated on cycle ${cycle}: geo=${lastGeo}, tex=${lastTex}, ctxLost=${maxCtxLost}, tris=${lastTris}`
          );
        }
      }

      setPoolStressStatus('passed');
      appendLog(
        `20-cycle 3D pool stress PASSED: geo=${lastGeo}, tex=${lastTex}, ctxLost=${maxCtxLost}, tris=${lastTris}`
      );
    } catch (err: unknown) {
      threeReadyWaiterRef.current = null;
      threeDisposeWaiterRef.current = null;
      setShowThreeProvingStage(false);
      setPoolStressStatus('failed');
      appendLog(`20-cycle pool stress FAILED: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [appendLog, poolStressStatus]);

  useEffect(() => {
    const reducedMotion = capabilities.motionPreference === 'reduced';
    const camera = createCameraController({
      initialLocation: state.location,
      initialStageMetrics: stageMetrics,
      reducedMotion,
    });
    cameraControllerRef.current = camera;

    const unsubCamera = camera.subscribe((nextPose) => {
      setCameraPose(nextPose);
    });

    const gyro = createGyroscopeSensor();
    gyroSensorRef.current = gyro;
    const unsubGyro = gyro.subscribe((nextTilt) => {
      setTiltVector(nextTilt);
      camera.setTilt(nextTilt);
    });

    let recognizerCleanup: (() => void) | null = null;
    if (gesturePadRef.current) {
      const recognizer = createGestureRecognizer(gesturePadRef.current, {
        holdDurationMs: 650,
      });
      const unsubGesture = recognizer.subscribe((ev: GestureEvent) => {
        if (ev.type === 'press-hold') {
          setHoldState(ev.state);
          if (ev.state.phase === 'charging' && ev.state.progress > 0) {
            triggerHaptic('seal-charge', { reducedMotion });
          } else if (ev.state.phase === 'completed') {
            triggerHaptic('door-unlock', { reducedMotion });
          }
          setLastGestureSummary(
            `press-hold(${ev.state.phase}, p=${ev.state.progress.toFixed(2)})`
          );
          return;
        }
        if (ev.type === 'drag-move' || ev.type === 'drag-start') {
          camera.setGestureOffset(ev.pointer.normalizedX, ev.pointer.normalizedY);
          setLastGestureSummary(
            `${ev.type}(nx=${ev.pointer.normalizedX.toFixed(2)}, ny=${ev.pointer.normalizedY.toFixed(2)})`
          );
          return;
        }
        if (ev.type === 'drag-end') {
          camera.setGestureOffset(0, 0);
          setLastGestureSummary('drag-end');
          return;
        }
        if (ev.type === 'swipe') {
          triggerHaptic('tick', { reducedMotion });
          setLastGestureSummary(`swipe(${ev.direction}, v=${ev.velocity})`);
          return;
        }
        if (ev.type === 'tap') {
          triggerHaptic('tick', { reducedMotion });
          setLastGestureSummary(
            `tap(${ev.pointer.pointerType}, nx=${ev.pointer.normalizedX.toFixed(2)}, ny=${ev.pointer.normalizedY.toFixed(2)})`
          );
        }
      });

      recognizerCleanup = () => {
        unsubGesture();
        recognizer.dispose();
      };
    }

    const initFrame = window.requestAnimationFrame(() => {
      setTiltVector(gyro.getVector());
      setCameraPose(camera.getPose());
    });

    return () => {
      window.cancelAnimationFrame(initFrame);
      recognizerCleanup?.();
      unsubGyro();
      gyro.dispose();
      gyroSensorRef.current = null;
      unsubCamera();
      camera.dispose();
      cameraControllerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    cameraControllerRef.current?.setLocation(state.location);
  }, [state.location]);

  useEffect(() => {
    cameraControllerRef.current?.setStageMetrics(stageMetrics);
    cameraControllerRef.current?.setReducedMotion(capabilities.motionPreference === 'reduced');
  }, [capabilities.motionPreference, stageMetrics]);

  useEffect(() => {
    const scope = coreEventBus.createScope();
    const monitor = createFrameMonitor({
      initialPerformanceTier: capabilities.isServer ? 'balanced' : capabilities.performanceTier,
    });

    const unsubMonitor = monitor.subscribe((budget) => {
      setQualityBudget(budget);
    });
    monitor.start();

    scope.on('navigation:changed', (p) => {
      appendLog(`nav: ${p.from} -> ${p.to} (${p.reason})`);
      refreshMetrics();
    });
    scope.on('streaming:telemetry', (ev) => {
      appendLog(`stream[${ev.type}]: ${ev.detail}`);
      refreshMetrics();
    });
    scope.on('diwan:unlocked', (entry) => {
      appendLog(`diwan: unlocked ${entry.couplet.id}`);
      refreshMetrics();
    });
    scope.on('chamber:mounted', (p) => {
      appendLog(`mounted: ${p.chamberId} (${p.durationMs}ms)`);
      refreshMetrics();
    });
    scope.on('chamber:error', (p) => {
      appendLog(`error: ${p.chamberId} -> ${p.message}`);
      refreshMetrics();
    });
    scope.on('sandbox:metrics', (metrics) => {
      if (!metrics.isDisposed) {
        setActiveSandboxMetrics(metrics);
      }
    });
    scope.on('sandbox:disposed', (metrics) => {
      setLastDisposedSandbox(metrics);
      setActiveSandboxMetrics(null);
      refreshMetrics();
    });

    const frameId = window.requestAnimationFrame(() => {
      setHapticsSupported(isHapticsSupported());
      refreshMetrics();
    });

    let longTaskObserver: PerformanceObserver | null = null;
    if (
      typeof PerformanceObserver !== 'undefined' &&
      PerformanceObserver.supportedEntryTypes?.includes('longtask')
    ) {
      longTaskObserver = new PerformanceObserver((list) => {
        const count = list.getEntries().length;
        if (count > 0) {
          setLongTaskCount((prev) => prev + count);
        }
      });
      try {
        longTaskObserver.observe({ entryTypes: ['longtask'] });
      } catch {
        longTaskObserver = null;
      }
    }

    return () => {
      window.cancelAnimationFrame(frameId);
      longTaskObserver?.disconnect();
      certAbortRef.current?.abort();
      unsubMonitor();
      monitor.stop();
      scope.dispose();
    };
  }, [appendLog, capabilities.isServer, capabilities.performanceTier, refreshMetrics]);

  const projectedLayers = useMemo(
    () => projectDepthLayers(cameraPose, SAMPLE_DEPTH_LAYERS, stageMetrics),
    [cameraPose, stageMetrics]
  );

  const handleResolveBlueprintProbe = async () => {
    const mod = await archetypeRegistry.resolveArchetype(SAMPLE_BLUEPRINT.archetypeId);
    setBlueprintStatus(
      `resolved ${SAMPLE_BLUEPRINT.archetypeId} (fallback=${String(Boolean(mod.isFallback))})`
    );
  };

  const handleHotPlug51st = async () => {
    const hotPlugId = 'stress-hotplug-51';
    const extendedActs = ACTS.map((act) =>
      act.id === 'act-5' ? { ...act, chamberIds: [...act.chamberIds, hotPlugId] } : act
    );
    const hotPlugEntry = {
      meta: {
        id: hotPlugId,
        actId: 'act-5',
        slug: hotPlugId,
        order: 999,
        titleKey: 'chamber.stress.hotplug.51',
        capabilities: {
          requiresWebGL: false,
          supportsReducedMotion: true,
          recommendedTier: 'balanced' as const,
          heavyLibraries: ['three' as const],
        },
      },
      load: () => import('@chambers/_stress/chunk-act-5'),
    };

    const hotRegistry = createChamberRegistry({
      acts: extendedActs,
      chambers: [...CHAMBER_MANIFEST, hotPlugEntry],
    });

    const lookupStart = performance.now();
    const entry = hotRegistry.getChamber(hotPlugId);
    const lookupMs = Number((performance.now() - lookupStart).toFixed(4));
    const mod = await hotRegistry.resolve(hotPlugId);

    const sb = createChamberSandbox(hotPlugId, { emitMetricsEvents: false });
    const canvas = document.createElement('canvas');
    sb.registerCanvas(canvas);
    const gpuMod = await loadIsolatedLibrary(
      'gpu-stress-workload',
      () => import('@engine/isolation/gpu-stress-workload')
    );
    const field = gpuMod.createGpuParticleField(canvas, { particleCount: 250 });
    sb.registerDisposable(field, 'hotplug-gpu');
    field.step(16.67, qualityBudget);
    const disposedMetrics = sb.dispose();

    setHotPlugResult(
      `count=${hotRegistry.count}, lookupMs=${lookupMs}, resolved=${String(Boolean(entry && typeof mod.default === 'function'))}, activeAfterDispose=${disposedMetrics.activeCount}`
    );
  };

  const handleRequestGyroPermission = async () => {
    if (!gyroSensorRef.current) return;
    const perm = await gyroSensorRef.current.requestPermission();
    setTiltVector((prev) => ({ ...prev, permissionState: perm }));
  };

  const handleSyntheticTilt = () => {
    gyroSensorRef.current?.injectSyntheticTilt(0.42, -0.68);
  };

  const handleTriggerHaptic = (pattern: HapticPattern) => {
    const fired = triggerHaptic(pattern, {
      reducedMotion: capabilities.motionPreference === 'reduced',
    });
    setLastHapticResult(
      `${pattern}: ${fired ? 'vibrated' : isHapticsSupported() ? 'throttled/reduced' : 'unsupported'}`
    );
  };

  const handleRunCertification = async () => {
    certAbortRef.current?.abort();
    const controller = new AbortController();
    certAbortRef.current = controller;

    setCertStatus('running');
    setCertReport(null);

    const report = await runArchitectureCertification({
      controller: {
        teleportTo,
        getCurrentSlidingWindow: () => slidingWindowRef.current,
      },
      registry: chamberRegistry,
      signal: controller.signal,
      onProgress: (update) => {
        setCertProgress(update);
      },
    });

    if (controller.signal.aborted) return;
    setCertReport(report);
    setCertStatus(report.status);
    setCertProgress(null);
    refreshMetrics();
  };

  const handleChamberReady = useCallback(() => {
    refreshMetrics();
  }, [refreshMetrics]);

  const handleChamberComplete = useCallback(
    (chamberId: string) => {
      markChamberCompleted(chamberId);
      refreshMetrics();
    },
    [markChamberCompleted, refreshMetrics]
  );

  const handleChamberError = useCallback(
    (report: ChamberErrorReport) => {
      setLastErrorReport(report);
      markChamberErrored(report.chamberId);
      refreshMetrics();
    },
    [markChamberErrored, refreshMetrics]
  );

  const handleSandboxDisposed = useCallback((metrics: SandboxMetrics) => {
    setLastDisposedSandbox(metrics);
  }, []);

  const currentCorridorChambers =
    state.location.level === 'corridor'
      ? chamberRegistry.listChambersByAct(state.location.actId)
      : [];

  return (
    <div className="flex flex-col gap-[var(--fluid-space-sm)] font-mono text-[length:var(--fluid-text-xs)]">
      <header className="border border-current/25 p-[var(--fluid-space-xs)]">
        <h1 className="text-[length:var(--fluid-text-lg)] font-bold">
          Qasr-e-Kainaat — Phase 7.5 X-Ray Proving Ground &amp; Architecture Console
        </h1>
        <p className="mt-0.5">
          Technical X-Ray wireframe stage, WebGL2/Canvas2D GPU particle workload, V8 heap &amp;
          CPU-throttled frame pacing diagnostics (zero final UI).
        </p>
      </header>

      {ENABLE_XRAY_PROVING_GROUND && (
        <section
          data-xray-proving-ground="true"
          className="border border-current/25 p-[var(--fluid-space-xs)]"
        >
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <strong>0. Visual X-Ray Spatial Depth Wireframe Stage</strong>
            <span>
              Camera z={cameraPose.z.toFixed(2)} | scale={cameraPose.scale.toFixed(3)}x
            </span>
          </div>
          <div
            data-xray-stage-box="true"
            className="relative w-full overflow-hidden border border-current/40"
            style={{ height: 'clamp(84px, 20dvh, 160px)' }}
          >
            <div
              data-xray-safe-area="true"
              className="pointer-events-none absolute inset-0 border border-dashed border-current/35"
            />
            {projectedLayers.map((layer, index) => {
              const insetPx = 4 + index * 6;
              return (
                <div
                  key={layer.id}
                  data-xray-layer={layer.id}
                  className="pointer-events-none absolute border border-current/60 px-1 text-[10px]"
                  style={{
                    top: `${insetPx}px`,
                    right: `${insetPx}px`,
                    bottom: `${insetPx}px`,
                    left: `${insetPx}px`,
                    transform: layer.cssTransform,
                  }}
                >
                  {layer.id} (d={layer.depthFactor})
                </div>
              );
            })}
          </div>
        </section>
      )}

      {ENABLE_THREE_PROVING_STAGE && (
        <section
          data-three-proving-section="true"
          className="border border-current/25 p-[var(--fluid-space-xs)]"
        >
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <strong>0b. Lazy Three.js 3D Core &amp; Deterministic VRAM GC Stage</strong>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-three-toggle="true"
                disabled={poolStressStatus === 'running'}
                onClick={() => setShowThreeProvingStage((prev) => !prev)}
                className="cursor-pointer border border-current px-2 py-1 font-bold disabled:opacity-40"
              >
                {showThreeProvingStage
                  ? 'Unmount & Verify VRAM Disposal'
                  : 'Mount Three.js 3D Proving Stage'}
              </button>
              <button
                type="button"
                data-three-stress-trigger="true"
                disabled={poolStressStatus === 'running'}
                onClick={() => void handleRun20CyclePoolStress()}
                className="cursor-pointer border border-current px-2 py-1 font-bold disabled:opacity-40"
              >
                {poolStressStatus === 'running'
                  ? `Running 20-Cycle Pool Stress (${poolStressCycle}/20)`
                  : 'Run 20-Cycle 3D Pool Stress'}
              </button>
              {THREE_QUALITY_TIERS.map((tier) => (
                <button
                  key={`three-tier-${tier}`}
                  type="button"
                  data-three-tier-btn={tier}
                  onClick={() => setThreeTierOverride(tier)}
                  className={`cursor-pointer border border-current px-2 py-1 ${
                    threeTierOverride === tier ? 'font-bold underline' : ''
                  }`}
                >
                  DPR Tier: {tier}
                </button>
              ))}
            </div>
          </div>

          {showThreeProvingStage ? (
            <Suspense
              fallback={
                <div className="border border-dashed border-current/40 p-2">
                  Loading isolated Three.js proving chunk asynchronously...
                </div>
              }
            >
              <LazyThreeProvingChamber
                key={`three-cycle-${threeCycleKey}`}
                capabilities={capabilities}
                qualityBudget={qualityBudget}
                qualityTierOverride={threeTierOverride}
                cameraPose={cameraPose}
                onTelemetry={handleThreeTelemetry}
                onVramDisposed={handleThreeVramDisposed}
              />
            </Suspense>
          ) : (
            <div className="border border-dashed border-current/35 p-2">
              Three.js runtime unmounted (0 KB loaded until Mount pressed).
              {threeTelemetry && !lastThreeVramDisposed && ' Initializing telemetry...'}
            </div>
          )}

          <div
            className="mt-1 flex flex-wrap gap-x-4 gap-y-1"
            data-three-vram-report={lastThreeVramDisposed ? 'disposed' : 'active-or-idle'}
            data-three-vram-geometries={lastThreeVramDisposed?.geometries ?? -1}
            data-three-vram-textures={lastThreeVramDisposed?.textures ?? -1}
            data-three-vram-context-lost={
              lastThreeVramDisposed ? String(lastThreeVramDisposed.contextLost) : 'none'
            }
            data-three-vram-canvas-w={lastThreeVramDisposed?.canvasWidth ?? -1}
            data-three-vram-canvas-h={lastThreeVramDisposed?.canvasHeight ?? -1}
            data-three-disposed-resources={lastThreeVramDisposed?.disposedResourceCount ?? 0}
          >
            <span>
              <strong>Active Telemetry:</strong>{' '}
              {threeTelemetry
                ? `${threeTelemetry.backend}, calls=${threeTelemetry.drawCalls}/${threeTelemetry.activeDrawLimit}, tris=${threeTelemetry.triangles}, dpr=${threeTelemetry.appliedDpr}, compile=${threeTelemetry.compileMode}(${threeTelemetry.compileDurationMs}ms)`
                : 'idle'}
            </span>
            <span>
              <strong>Last VRAM Disposal:</strong>{' '}
              {lastThreeVramDisposed
                ? `geo=${lastThreeVramDisposed.geometries}, tex=${lastThreeVramDisposed.textures}, freed=${lastThreeVramDisposed.disposedResourceCount}, contextLost=${String(lastThreeVramDisposed.contextLost)}, canvas=${lastThreeVramDisposed.canvasWidth}x${lastThreeVramDisposed.canvasHeight}`
                : 'none'}
            </span>
            <span
              data-three-pool-stress-status={poolStressStatus}
              data-three-pool-stress-cycles={poolStressCycle}
              data-three-pool-stress-geo={poolStressSummary.finalGeometries}
              data-three-pool-stress-tex={poolStressSummary.finalTextures}
              data-three-pool-stress-context-lost={poolStressSummary.contextLostCount}
            >
              <strong>20-Cycle Pool Stress:</strong> {poolStressStatus.toUpperCase()} (
              {poolStressCycle}/20, geo={poolStressSummary.finalGeometries}, tex=
              {poolStressSummary.finalTextures}, ctxLost={poolStressSummary.contextLostCount})
            </span>
          </div>
        </section>
      )}

      <section className="border border-current/25 p-[var(--fluid-space-sm)]">
        <h2 className="text-[length:var(--fluid-text-sm)] font-bold">
          1. Circadian Atmosphere Resolver &amp; Procedural Web Audio Synth
        </h2>
        <div className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2">
          <div data-atmosphere-period={atmosphere.period}>
            <strong>Atmosphere:</strong> {atmosphere.period} (hour={atmosphere.hour24}, act=
            {atmosphere.activeActId ?? 'none'}, override={String(atmosphere.isOverridden)})
          </div>
          <div>
            <strong>Tokens:</strong> void={atmosphere.tokens['--atmo-bg-void']}, accent=
            {atmosphere.tokens['--atmo-accent-primary']}, glow=
            {atmosphere.tokens['--atmo-glow-alpha']}
          </div>
          <div data-audio-status={audioState.status}>
            <strong>Audio Engine:</strong> status={audioState.status}, unlocked=
            {String(audioState.isUnlocked)}, drone={String(audioState.droneActive)}
          </div>
          <div data-audio-active-nodes={audioState.activeNodeCount}>
            <strong>Audio Nodes:</strong> active={audioState.activeNodeCount}, created=
            {audioState.totalNodesCreated}, disposed={audioState.totalNodesDisposed}
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span>
            <strong>Circadian:</strong>
          </span>
          {CIRCADIAN_OVERRIDES.map((period) => (
            <button
              key={period}
              type="button"
              onClick={() => setAtmosphereOverride(period)}
              className={`cursor-pointer border border-current px-2 py-1 ${
                atmosphereOverride === period ? 'font-bold underline' : ''
              }`}
            >
              {period}
            </button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void unlockAudio()}
            className="cursor-pointer border border-current px-2 py-1 font-bold"
          >
            Unlock Audio (Gesture)
          </button>
          {CHIME_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => playAudioChime(kind)}
              className="cursor-pointer border border-current px-2 py-1"
            >
              Chime: {kind}
            </button>
          ))}
          <button
            type="button"
            onClick={() => toggleAudioDrone()}
            className="cursor-pointer border border-current px-2 py-1"
          >
            {audioState.droneActive ? 'Stop Drone' : 'Start Drone'}
          </button>
          <button
            type="button"
            onClick={() => setAudioMuted(!audioState.isMuted)}
            className="cursor-pointer border border-current px-2 py-1"
          >
            {audioState.isMuted ? 'Unmute Audio' : 'Mute Audio'}
          </button>
        </div>
      </section>

      <section className="border border-current/25 p-[var(--fluid-space-sm)]">
        <h2 className="text-[length:var(--fluid-text-sm)] font-bold">
          2. 45-Couplet Diwan Ledger, Nastaleeq RTL Metrics &amp; Blueprint Archetypes
        </h2>
        <div className="mt-2 flex flex-col gap-1">
          <div data-diwan-count={diwan.unlockedCount}>
            <strong>Diwan Progress:</strong> {diwan.unlockedCount}/{diwan.targetTotalCouplets}{' '}
            couplets | <strong>Canonical Order:</strong>{' '}
            {diwan.entries.length === 0
              ? 'none unlocked'
              : diwan.entries
                  .map((e) => `${e.couplet.actId}#${e.couplet.chamberOrder}(${e.couplet.id})`)
                  .join(' -> ')}
          </div>
          <div
            data-urdu-dir={urduProbeMetrics.dir}
            data-urdu-line-height={urduProbeMetrics.recommendedLineHeight}
          >
            <strong>Nastaleeq Analyzer:</strong> dir={urduProbeMetrics.dir}, rtl=
            {String(urduProbeMetrics.hasRtlScript)}, urduChars=
            {String(urduProbeMetrics.hasUrduSpecificChars)}, lineHeight=
            {urduProbeMetrics.recommendedLineHeight}, padBlock={urduProbeMetrics.verticalPaddingEm}
            em, uniqueGlyphs={urduProbeMetrics.uniqueCodepoints.length}
          </div>
          <div>
            <strong>Archetype Registry Probe:</strong> {blueprintStatus}
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {SAMPLE_COUPLETS.map((couplet) => (
            <button
              key={couplet.id}
              type="button"
              onClick={() => unlockDiwanCouplet(couplet)}
              className="cursor-pointer border border-current px-2 py-1"
            >
              Unlock {couplet.actId} ({couplet.id})
            </button>
          ))}
          <button
            type="button"
            onClick={resetDiwan}
            className="cursor-pointer border border-current px-2 py-1"
          >
            Reset Diwan
          </button>
          <button
            type="button"
            onClick={() => void handleResolveBlueprintProbe()}
            className="cursor-pointer border border-current px-2 py-1"
          >
            Resolve Blueprint (star-map)
          </button>
        </div>
      </section>

      <section className="border border-current/25 p-[var(--fluid-space-sm)]">
        <h2 className="text-[length:var(--fluid-text-sm)] font-bold">
          3. 2.5D Spatial Camera Kinematics, Tilt &amp; Gesture Probe
        </h2>
        <div className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
          <div data-camera-z={cameraPose.z} data-camera-settled={String(Boolean(cameraPose.isSettled ?? true))}>
            <strong>Camera (x, y, z):</strong> ({cameraPose.x.toFixed(3)}, {cameraPose.y.toFixed(3)},{' '}
            {cameraPose.z.toFixed(3)}) | scale={cameraPose.scale.toFixed(4)}x
          </div>
          <div data-tilt-source={tiltVector.source}>
            <strong>Tilt:</strong> pitch={tiltVector.pitch.toFixed(3)}, roll=
            {tiltVector.roll.toFixed(3)} ({tiltVector.source})
          </div>
          <div data-hold-phase={holdState.phase} data-hold-progress={holdState.progress}>
            <strong>Hold / Gesture:</strong> {holdState.phase} ({holdState.progress.toFixed(2)}) |{' '}
            {lastGestureSummary}
          </div>
        </div>
        <div className="mt-1">
          <strong>Layer Transforms:</strong>{' '}
          {projectedLayers.map((l) => `${l.id}=${l.cssTransform}`).join(' | ')}
        </div>
        <div
          ref={gesturePadRef}
          data-gesture-pad="true"
          className="mt-2 flex min-h-[60px] touch-none select-none items-center justify-center border border-dashed border-current p-2 text-center"
        >
          Gesture Probe Surface (Tap, Drag, Swipe, or Press &amp; Hold 650ms)
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleRequestGyroPermission()}
            className="cursor-pointer border border-current px-2 py-1"
          >
            Gyro Permission
          </button>
          <button
            type="button"
            onClick={handleSyntheticTilt}
            className="cursor-pointer border border-current px-2 py-1"
          >
            Synthetic Tilt
          </button>
          {HAPTIC_PATTERNS.map((pattern) => (
            <button
              key={pattern}
              type="button"
              onClick={() => handleTriggerHaptic(pattern)}
              className="cursor-pointer border border-current px-2 py-1"
            >
              Haptic: {pattern}
            </button>
          ))}
          <span>
            <strong>Haptics ({hapticsSupported ? 'supported' : 'no-op'}):</strong>{' '}
            {lastHapticResult}
          </span>
        </div>
      </section>

      <section className="border border-current/25 p-[var(--fluid-space-sm)]">
        <h2 className="text-[length:var(--fluid-text-sm)] font-bold">
          4. Palace FSM, Streaming Window, 50-Chamber Stress &amp; ChamberHost (Level{' '}
          {getLocationDepth(state.location)})
        </h2>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span data-location-key={formatLocationKey(state.location)}>
            <strong>Location:</strong> {formatLocationKey(state.location)} | <strong>Hash:</strong>{' '}
            {encodeLocationHash(state.location)} | <strong>Hydrated:</strong> {String(isHydrated)}
          </span>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {state.location.level === 'gate' && (
            <button
              type="button"
              onClick={enterPalace}
              className="cursor-pointer border border-current px-2 py-1"
            >
              Enter Palace
            </button>
          )}
          <button
            type="button"
            onClick={stepUp}
            disabled={state.location.level === 'gate'}
            className="cursor-pointer border border-current px-2 py-1 disabled:opacity-40"
          >
            Step Up
          </button>
          <button
            type="button"
            onClick={prevChamber}
            disabled={state.location.level === 'gate'}
            className="cursor-pointer border border-current px-2 py-1 disabled:opacity-40"
          >
            Prev
          </button>
          <button
            type="button"
            onClick={nextChamber}
            className="cursor-pointer border border-current px-2 py-1"
          >
            Next
          </button>
          <button
            type="button"
            onClick={() => teleportTo({ level: 'courtyard' })}
            className="cursor-pointer border border-current px-2 py-1"
          >
            Courtyard
          </button>
          {ALL_PROBE_CHAMBERS.map((target) => (
            <button
              key={`tp-${target.chamberId}`}
              type="button"
              onClick={() =>
                teleportTo({
                  level: 'chamber',
                  actId: target.actId,
                  chamberId: target.chamberId,
                })
              }
              className="cursor-pointer border border-current px-2 py-1"
            >
              {target.chamberId}
            </button>
          ))}
          <button
            type="button"
            data-cert-trigger="true"
            disabled={certStatus === 'running'}
            onClick={() => void handleRunCertification()}
            className="cursor-pointer border border-current px-2 py-1 font-bold disabled:opacity-40"
          >
            {certStatus === 'running' ? 'Certifying...' : 'Run 50-Chamber Certification'}
          </button>
          <span data-cert-status={certStatus}>
            <strong>Cert:</strong> {certStatus.toUpperCase()}
            {certProgress ? ` (${certProgress.completedSteps}/${certProgress.totalSteps})` : ''}
          </span>
        </div>

        {certReport && (
          <div
            data-cert-report="true"
            data-cert-peak-warm={certReport.peakWarmEntries}
            data-cert-final-active={certReport.finalSandboxActiveAfterExit}
            data-cert-lookup-ms={certReport.registryLookup10kMs}
            data-cert-rejections={certReport.unhandledRejections}
          >
            <ul className="mt-2 list-disc pl-4">
              {certReport.assertions.map((a) => (
                <li key={a.id}>
                  <strong>[{a.passed ? 'PASS' : 'FAIL'}]</strong> {a.name} ({a.actual})
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span>
            <strong>Streaming:</strong> {streamingPolicy.mode} ({networkProfile.effectiveType}) |{' '}
            <strong>Warm ({slidingWindow.warmEntries.length}/4):</strong>{' '}
            {slidingWindow.warmEntries.map((e) => e.chamberId).join(', ') || 'empty'} |{' '}
            <strong>Cached:</strong> {cachedModules}
          </span>
          {NETWORK_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setNetworkOverride(preset)}
              className={`cursor-pointer border border-current px-2 py-1 ${
                networkOverride === preset ? 'font-bold underline' : ''
              }`}
            >
              {preset}
            </button>
          ))}
          <button
            type="button"
            onClick={evictWarmCache}
            className="cursor-pointer border border-current px-2 py-1"
          >
            Evict Warm
          </button>
        </div>

        {state.location.level === 'courtyard' && (
          <div className="mt-2 flex flex-wrap gap-2">
            {acts.map((act) => (
              <button
                key={act.id}
                type="button"
                onClick={() => openCorridor(act.id)}
                className="cursor-pointer border border-current px-2 py-1"
              >
                {act.id} ({chamberRegistry.listChambersByAct(act.id).length})
              </button>
            ))}
          </div>
        )}

        {state.location.level === 'corridor' && (
          <div className="mt-2 flex flex-wrap gap-2">
            {currentCorridorChambers.map((entry) => (
              <button
                key={entry.meta.id}
                type="button"
                onClick={() => enterChamber(entry.meta.actId, entry.meta.id)}
                className="cursor-pointer border border-current px-2 py-1"
              >
                {entry.meta.id}
              </button>
            ))}
          </div>
        )}

        {state.location.level === 'chamber' && (
          <div className="mt-3">
            <ChamberHost
              actId={state.location.actId}
              chamberId={state.location.chamberId}
              capabilities={capabilities}
              qualityBudget={qualityBudget}
              onChamberReady={handleChamberReady}
              onChamberComplete={handleChamberComplete}
              onChamberError={handleChamberError}
              onSandboxDisposed={handleSandboxDisposed}
              onSkipToNext={nextChamber}
              onExitToCorridor={stepUp}
            />
          </div>
        )}

        {lastErrorReport && (
          <div className="mt-2">
            <strong>Last Fault:</strong> {lastErrorReport.category} — {lastErrorReport.message}
          </div>
        )}
      </section>

      <section className="border border-current/25 p-[var(--fluid-space-sm)]">
        <h2 className="text-[length:var(--fluid-text-sm)] font-bold">
          5. Telemetry, Progress &amp; Sandbox Ledger
        </h2>
        <div className="mt-2 flex flex-col gap-1">
          <div
            data-quality-tier={qualityBudget.tier}
            data-quality-fps={qualityBudget.averageFps}
            data-quality-scale={qualityBudget.resolutionScale}
            data-quality-particles={qualityBudget.particleMultiplier}
            data-long-tasks={longTaskCount}
          >
            <strong>FPS:</strong> {qualityBudget.averageFps} ({qualityBudget.tier}, scale=
            {qualityBudget.resolutionScale}, particles={qualityBudget.particleMultiplier},
            longTasks={longTaskCount}) | <strong>Active Sandbox:</strong>{' '}
            {activeSandboxMetrics
              ? `${activeSandboxMetrics.chamberId}(${activeSandboxMetrics.activeCount})`
              : 'none'}{' '}
            | <strong>Last Disposed:</strong>{' '}
            {lastDisposedSandbox
              ? `${lastDisposedSandbox.chamberId}(active=${lastDisposedSandbox.activeCount})`
              : 'none'}
          </div>
          <div>
            <strong>Progress:</strong> v{progress.version} ({storageBackend}) |{' '}
            <strong>Manifest:</strong> {String(validation.valid)} ({validation.chamberCount}{' '}
            chambers) | <strong>Bus Listeners:</strong> {busListenerCount} |{' '}
            <span data-hotplug-result={hotPlugResult}>
              <strong>51st Hot-Plug:</strong> {hotPlugResult}
            </span>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            data-hotplug-trigger="true"
            onClick={() => void handleHotPlug51st()}
            className="cursor-pointer border border-current px-2 py-1"
          >
            Test 51st Chamber Hot-Plug
          </button>
          <button
            type="button"
            onClick={resetProgress}
            className="cursor-pointer border border-current px-2 py-1"
          >
            Reset Progress Store
          </button>
        </div>
        {eventLog.length > 0 && (
          <ul className="mt-2 list-disc pl-4">
            {eventLog.map((item, idx) => (
              <li key={`${idx}-${item}`}>{item}</li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default DiagnosticConsole;
