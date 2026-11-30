import type { ChamberSandbox } from '@core/contracts/chamber';
import type { SensorPermissionState, TiltVector } from '@core/contracts/input';
import { coreEventBus } from '@core/events/bus';
import { clampUnit } from '@core/spatial/camera-math';
import { normalizeStageCoordinates } from '@shared/layout/ResponsiveStage';

interface DeviceOrientationEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export interface GyroscopeSensorOptions {
  readonly sandbox?: ChamberSandbox;
  readonly alpha?: number;
  readonly maxTiltDegrees?: number;
  readonly deadzoneDegrees?: number;
  readonly emitBusEvents?: boolean;
  readonly onChange?: (vector: TiltVector) => void;
}

export interface GyroscopeSensor {
  getVector(): TiltVector;
  requestPermission(): Promise<SensorPermissionState>;
  recalibrateNeutral(): void;
  injectSyntheticTilt(pitchRaw: number, rollRaw: number): TiltVector;
  subscribe(listener: (vector: TiltVector) => void): () => void;
  dispose(): void;
}

const DEFAULT_DEADZONE_DEG = 1.5;
const DEFAULT_TILT_SPAN_DEG = 26;
const GYRO_BLEND_RAMP_MS = 550;

function wrapDegreeDelta(delta: number): number {
  let d = ((delta + 180) % 360 + 360) % 360 - 180;
  if (d < -180) d += 360;
  return d;
}

function readScreenOrientationAngle(): number {
  if (typeof window === 'undefined') {
    return 0;
  }
  const screenAngle = window.screen?.orientation?.angle;
  if (typeof screenAngle === 'number' && Number.isFinite(screenAngle)) {
    return ((screenAngle % 360) + 360) % 360;
  }
  const legacy = (window as unknown as { readonly orientation?: number }).orientation;
  if (typeof legacy === 'number' && Number.isFinite(legacy)) {
    return ((legacy % 360) + 360) % 360;
  }
  return 0;
}

function applyErgonomicResponse(deltaDeg: number, deadzoneDeg: number, spanDeg: number): number {
  const abs = Math.abs(deltaDeg);
  if (abs <= deadzoneDeg) {
    return 0;
  }
  const sign = deltaDeg >= 0 ? 1 : -1;
  const effective = (abs - deadzoneDeg) / Math.max(1, spanDeg - deadzoneDeg);
  return Number(clampUnit(sign * Math.tanh(effective * 1.45)).toFixed(4));
}

function detectInitialPermissionState(): SensorPermissionState {
  if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
    return 'unsupported';
  }
  const ctor = DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
  if (typeof ctor.requestPermission === 'function') {
    return 'prompt';
  }
  return 'granted';
}

export function createGyroscopeSensor(options?: GyroscopeSensorOptions): GyroscopeSensor {
  const alpha = Math.min(1, Math.max(0.02, options?.alpha ?? 0.22));
  const maxTiltDeg = Math.max(10, options?.maxTiltDegrees ?? DEFAULT_TILT_SPAN_DEG);
  const deadzoneDeg = Math.max(0, options?.deadzoneDegrees ?? DEFAULT_DEADZONE_DEG);
  const emitBus = options?.emitBusEvents ?? false;
  const listeners = new Set<(vector: TiltVector) => void>();

  let permissionState: SensorPermissionState = detectInitialPermissionState();
  let hasGyroReading = false;
  let firstGyroTimestampMs: number | null = null;
  let baselineBeta: number | null = null;
  let baselineGamma: number | null = null;
  let pointerPitch = 0;
  let pointerRoll = 0;
  let disposed = false;

  let vector: TiltVector = {
    pitch: 0,
    roll: 0,
    source: 'none',
    permissionState,
    timestamp: 0,
  };

  function publish(nextPitch: number, nextRoll: number, source: TiltVector['source']): TiltVector {
    const filteredPitch = Number(
      clampUnit(vector.pitch + alpha * (clampUnit(nextPitch) - vector.pitch)).toFixed(4)
    );
    const filteredRoll = Number(
      clampUnit(vector.roll + alpha * (clampUnit(nextRoll) - vector.roll)).toFixed(4)
    );

    const nextVector: TiltVector = {
      pitch: filteredPitch,
      roll: filteredRoll,
      source,
      permissionState,
      timestamp: Date.now(),
    };
    vector = nextVector;

    options?.onChange?.(nextVector);
    for (const listener of listeners) {
      listener(nextVector);
    }
    if (emitBus) {
      coreEventBus.emit('input:tilt', nextVector);
    }
    return nextVector;
  }

  const handleDeviceOrientation = (event: DeviceOrientationEvent) => {
    if (disposed) return;
    if (typeof event.beta !== 'number' || typeof event.gamma !== 'number') return;
    if (!Number.isFinite(event.beta) || !Number.isFinite(event.gamma)) return;

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!hasGyroReading) {
      hasGyroReading = true;
      firstGyroTimestampMs = nowMs;
    }
    permissionState = 'granted';

    // Calibrate automatically to the user's natural resting hand posture on first valid reading.
    if (baselineBeta === null || baselineGamma === null) {
      baselineBeta = event.beta;
      baselineGamma = event.gamma;
    }

    const deltaBeta = wrapDegreeDelta(event.beta - baselineBeta);
    const deltaGamma = wrapDegreeDelta(event.gamma - baselineGamma);
    const screenAngle = readScreenOrientationAngle();

    let orientedPitchDeg = deltaBeta;
    let orientedRollDeg = deltaGamma;
    if (screenAngle === 90) {
      orientedRollDeg = deltaBeta;
      orientedPitchDeg = -deltaGamma;
    } else if (screenAngle === 270) {
      orientedRollDeg = -deltaBeta;
      orientedPitchDeg = deltaGamma;
    } else if (screenAngle === 180) {
      orientedRollDeg = -deltaGamma;
      orientedPitchDeg = -deltaBeta;
    }

    const gyroPitch = applyErgonomicResponse(orientedPitchDeg, deadzoneDeg, maxTiltDeg);
    const gyroRoll = applyErgonomicResponse(orientedRollDeg, deadzoneDeg, maxTiltDeg);

    const elapsedSinceGyro = firstGyroTimestampMs !== null ? nowMs - firstGyroTimestampMs : GYRO_BLEND_RAMP_MS;
    const blend = Math.min(1, Math.max(0.25, elapsedSinceGyro / GYRO_BLEND_RAMP_MS));
    const blendedPitch = pointerPitch * (1 - blend) + gyroPitch * blend;
    const blendedRoll = pointerRoll * (1 - blend) + gyroRoll * blend;

    publish(blendedPitch, blendedRoll, 'gyroscope');
  };

  const handlePointerFallback = (event: PointerEvent) => {
    if (disposed || hasGyroReading || typeof window === 'undefined') return;
    const { normalizedX, normalizedY } = normalizeStageCoordinates(
      event.clientX,
      event.clientY,
      {
        left: 0,
        top: 0,
        width: window.innerWidth,
        height: window.innerHeight,
      }
    );
    pointerPitch = normalizedY;
    pointerRoll = normalizedX;
    publish(normalizedY, normalizedX, 'pointer-fallback');
  };

  const cleanups: Array<() => void> = [];

  if (typeof window !== 'undefined') {
    if (options?.sandbox) {
      cleanups.push(
        options.sandbox.registerListener(
          window,
          'deviceorientation',
          handleDeviceOrientation,
          { passive: true }
        )
      );
      cleanups.push(
        options.sandbox.registerListener(window, 'pointermove', handlePointerFallback, {
          passive: true,
        })
      );
    } else {
      window.addEventListener('deviceorientation', handleDeviceOrientation, { passive: true });
      window.addEventListener('pointermove', handlePointerFallback, { passive: true });
      cleanups.push(() => {
        window.removeEventListener('deviceorientation', handleDeviceOrientation);
        window.removeEventListener('pointermove', handlePointerFallback);
      });
    }
  }

  async function requestPermission(): Promise<SensorPermissionState> {
    if (disposed || typeof DeviceOrientationEvent === 'undefined') {
      permissionState = 'unsupported';
      return permissionState;
    }

    const ctor = DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
    if (typeof ctor.requestPermission !== 'function') {
      permissionState = 'granted';
      return permissionState;
    }

    try {
      const result = await ctor.requestPermission();
      permissionState = result === 'granted' ? 'granted' : 'denied';
    } catch {
      permissionState = 'denied';
    }

    vector = { ...vector, permissionState };
    return permissionState;
  }

  function recalibrateNeutral(): void {
    baselineBeta = null;
    baselineGamma = null;
  }

  function injectSyntheticTilt(pitchRaw: number, rollRaw: number): TiltVector {
    if (disposed) return vector;
    hasGyroReading = true;
    return publish(pitchRaw, rollRaw, 'gyroscope');
  }

  function subscribe(listener: (v: TiltVector) => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    for (const cleanup of cleanups) {
      cleanup();
    }
    cleanups.length = 0;
    listeners.clear();
  }

  if (options?.sandbox) {
    options.sandbox.registerDisposable(dispose, 'gyroscope-sensor');
  }

  return {
    getVector: () => vector,
    requestPermission,
    recalibrateNeutral,
    injectSyntheticTilt,
    subscribe,
    dispose,
  };
}
