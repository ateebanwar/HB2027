import type { ChamberSandbox } from '@core/contracts/chamber';
import type { TiltVector } from '@core/contracts/input';
import type { PalaceLocation } from '@core/contracts/navigation';
import type {
  CameraPose,
  ComputedLayerTransform,
  DepthLayerSpec,
  SpringConfig,
  StageMetrics,
} from '@core/contracts/spatial';
import { coreEventBus } from '@core/events/bus';
import {
  clampUnit,
  createCameraRigState,
  DEFAULT_CAMERA_SPRING,
  locationLevelToCameraZ,
  projectDepthLayers,
  rigStateToCameraPose,
  stepCameraRig,
  type CameraRigState,
} from '@core/spatial/camera-math';

export interface CameraControllerOptions {
  readonly sandbox?: ChamberSandbox;
  readonly springConfig?: SpringConfig;
  readonly initialLocation?: PalaceLocation;
  readonly initialStageMetrics?: StageMetrics;
  readonly reducedMotion?: boolean;
  readonly emitBusEvents?: boolean;
}

export interface CameraController {
  setLocation(location: PalaceLocation): void;
  setTilt(tilt: TiltVector): void;
  setGestureOffset(nx: number, ny: number): void;
  setStageMetrics(metrics: StageMetrics): void;
  setReducedMotion(reduced: boolean): void;
  getPose(): CameraPose;
  projectLayers(layers: readonly DepthLayerSpec[]): readonly ComputedLayerTransform[];
  subscribe(listener: (pose: CameraPose) => void): () => void;
  dispose(): void;
}

export function createCameraController(options?: CameraControllerOptions): CameraController {
  const springConfig = options?.springConfig ?? DEFAULT_CAMERA_SPRING;
  const emitBus = options?.emitBusEvents ?? false;
  const listeners = new Set<(pose: CameraPose) => void>();

  let targetX = 0;
  let targetY = 0;
  let targetZ = options?.initialLocation
    ? locationLevelToCameraZ(options.initialLocation.level)
    : 0;
  let tiltX = 0;
  let tiltY = 0;
  let gestureX = 0;
  let gestureY = 0;
  let reducedMotion = options?.reducedMotion ?? false;
  let stageMetrics: StageMetrics = options?.initialStageMetrics ?? {
    width: 390,
    height: 844,
    scale: 0.75,
  };

  let rig: CameraRigState = createCameraRigState(targetZ);
  let pose: CameraPose = rigStateToCameraPose(rig, targetZ);
  let rafCleanup: (() => void) | null = null;
  let disposed = false;

  function recomputeTarget(): void {
    const parallaxGain = reducedMotion ? 0.15 : 1;
    targetX = clampUnit((tiltX * 0.75 + gestureX * 0.5) * parallaxGain);
    targetY = clampUnit((tiltY * 0.75 + gestureY * 0.5) * parallaxGain);
  }

  function notifyPose(nextPose: CameraPose): void {
    pose = nextPose;
    for (const listener of listeners) {
      listener(nextPose);
    }
    if (emitBus) {
      coreEventBus.emit('spatial:camera-updated', nextPose);
    }
  }

  function stopTicker(): void {
    if (rafCleanup) {
      rafCleanup();
      rafCleanup = null;
    }
  }

  function snapImmediately(): void {
    stopTicker();
    rig = {
      x: { value: targetX, velocity: 0 },
      y: { value: targetY, velocity: 0 },
      z: { value: targetZ, velocity: 0 },
      isSettled: true,
    };
    notifyPose(rigStateToCameraPose(rig, targetZ));
  }

  function ensureTickerRunning(): void {
    if (disposed || rafCleanup) return;

    if (reducedMotion) {
      snapImmediately();
      return;
    }

    if (options?.sandbox) {
      rafCleanup = options.sandbox.registerRaf((dtMs) => {
        if (disposed) return;
        rig = stepCameraRig(rig, { x: targetX, y: targetY, z: targetZ }, dtMs, springConfig);
        notifyPose(rigStateToCameraPose(rig, targetZ));
        if (rig.isSettled) {
          stopTicker();
        }
      }, 'camera-spring-rig');
      return;
    }

    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      snapImmediately();
      return;
    }

    let rafId = 0;
    let lastTs = performance.now();
    let hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';

    const tick = (now: number) => {
      rafId = 0;
      if (disposed || hidden) return;
      const dtMs = Math.min(50, Math.max(1, now - lastTs));
      lastTs = now;

      rig = stepCameraRig(rig, { x: targetX, y: targetY, z: targetZ }, dtMs, springConfig);
      notifyPose(rigStateToCameraPose(rig, targetZ));

      if (rig.isSettled) {
        stopTicker();
      } else {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onVisibility = () => {
      if (disposed || typeof document === 'undefined') return;
      const nowHidden = document.visibilityState === 'hidden';
      if (nowHidden === hidden) return;
      hidden = nowHidden;
      if (hidden) {
        if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        lastTs = performance.now();
        if (!rig.isSettled && rafId === 0) {
          rafId = window.requestAnimationFrame(tick);
        }
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    if (!hidden) {
      rafId = window.requestAnimationFrame(tick);
    }

    rafCleanup = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }

  function setLocation(location: PalaceLocation): void {
    const nextZ = locationLevelToCameraZ(location.level);
    if (nextZ === targetZ && rig.isSettled) return;
    targetZ = nextZ;
    ensureTickerRunning();
  }

  function setTilt(tilt: TiltVector): void {
    tiltX = clampUnit(tilt.roll);
    tiltY = clampUnit(tilt.pitch);
    recomputeTarget();
    ensureTickerRunning();
  }

  function setGestureOffset(nx: number, ny: number): void {
    gestureX = clampUnit(nx);
    gestureY = clampUnit(ny);
    recomputeTarget();
    ensureTickerRunning();
  }

  function setStageMetrics(metrics: StageMetrics): void {
    stageMetrics = metrics;
  }

  function setReducedMotion(reduced: boolean): void {
    if (reducedMotion === reduced) return;
    reducedMotion = reduced;
    recomputeTarget();
    if (reducedMotion) {
      snapImmediately();
    } else {
      ensureTickerRunning();
    }
  }

  function projectLayers(layers: readonly DepthLayerSpec[]): readonly ComputedLayerTransform[] {
    return projectDepthLayers(pose, layers, stageMetrics);
  }

  function subscribe(listener: (nextPose: CameraPose) => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    stopTicker();
    listeners.clear();
  }

  if (options?.sandbox) {
    options.sandbox.registerDisposable(dispose, 'camera-controller');
  }

  return {
    setLocation,
    setTilt,
    setGestureOffset,
    setStageMetrics,
    setReducedMotion,
    getPose: () => pose,
    projectLayers,
    subscribe,
    dispose,
  };
}
