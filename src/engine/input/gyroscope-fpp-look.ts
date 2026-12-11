import type { SensorPermissionState } from '@core/contracts/input';

interface DeviceOrientationWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export interface GyroscopeFppLook {
  isEnabled(): boolean;
  getPermissionState(): SensorPermissionState;
  enable(): Promise<SensorPermissionState>;
  disable(): void;
  recenter(): void;
  injectSyntheticOrientation(alphaDeg: number, betaDeg: number, gammaDeg: number): void;
  subscribe(listener: (deltaYawRad: number, deltaPitchRad: number) => void): () => void;
  dispose(): void;
}

interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

const DEG2RAD = Math.PI / 180;
const SQRT_HALF = Math.SQRT1_2;
const LOW_PASS_ALPHA = 0.22;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function wrapAngleRad(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function readScreenOrientationRad(): number {
  if (typeof window === 'undefined') return 0;
  const ang = window.screen?.orientation?.angle;
  if (typeof ang === 'number' && Number.isFinite(ang)) {
    return ang * DEG2RAD;
  }
  const legacy = (window as unknown as { readonly orientation?: number }).orientation;
  return typeof legacy === 'number' && Number.isFinite(legacy) ? legacy * DEG2RAD : 0;
}

function quatMultiply(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

/** Euler YXZ intrinsic -> quaternion (mirrors THREE.Euler('YXZ')). */
function quatFromEulerYXZ(x: number, y: number, z: number): Quat {
  const c1 = Math.cos(x * 0.5);
  const c2 = Math.cos(y * 0.5);
  const c3 = Math.cos(z * 0.5);
  const s1 = Math.sin(x * 0.5);
  const s2 = Math.sin(y * 0.5);
  const s3 = Math.sin(z * 0.5);
  return {
    x: s1 * c2 * c3 + c1 * s2 * s3,
    y: c1 * s2 * c3 - s1 * c2 * s3,
    z: c1 * c2 * s3 - s1 * s2 * c3,
    w: c1 * c2 * c3 + s1 * s2 * s3,
  };
}

function quatFromAxisZ(angle: number): Quat {
  const h = angle * 0.5;
  return { x: 0, y: 0, z: Math.sin(h), w: Math.cos(h) };
}

/** Computes W3C DeviceOrientation -> camera FPP yaw (360-deg) & pitch (-80..+82 deg). */
function computeFppYawPitch(
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number,
  screenOrientRad: number
): { yaw: number; pitch: number } {
  // Align device orientation with world space camera looking out the rear of phone
  const qBase = quatFromEulerYXZ(betaDeg * DEG2RAD, alphaDeg * DEG2RAD, -gammaDeg * DEG2RAD);
  const qCamOffset: Quat = { x: -SQRT_HALF, y: 0, z: 0, w: SQRT_HALF };
  const qScreen = quatFromAxisZ(-screenOrientRad);
  const q = quatMultiply(quatMultiply(qBase, qCamOffset), qScreen);

  // Rotate local camera forward (0, 0, -1) by q:
  const qx = q.x;
  const qy = q.y;
  const qz = q.z;
  const qw = q.w;
  const ix = qw * 0 + qy * -1 - qz * 0;
  const iy = qw * 0 + qz * 0 - qx * -1;
  const iz = qw * -1 + qx * 0 - qy * 0;
  const iw = -qx * 0 - qy * 0 - qz * -1;

  const fx = ix * qw + iw * -qx + iy * -qz - iz * -qy;
  const fy = iy * qw + iw * -qy + iz * -qx - ix * -qz;
  const fz = iz * qw + iw * -qz + ix * -qy - iy * -qx;

  const yaw = Math.atan2(-fx, -fz);
  const pitch = Math.asin(clamp(fy, -0.999, 0.999));
  return { yaw, pitch };
}

function detectInitialPermission(): SensorPermissionState {
  if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
    return 'unsupported';
  }
  try {
    const ctor = DeviceOrientationEvent as unknown as DeviceOrientationWithPermission;
    if (typeof ctor.requestPermission === 'function') {
      // On non-HTTPS LAN origins iOS blocks requestPermission cleanly; allow passive touch-drag without errors.
      return window.isSecureContext === false ? 'prompt' : 'prompt';
    }
    return 'granted';
  } catch {
    return 'unsupported';
  }
}

/**
 * Quaternion-based 360-deg FPP Smartphone Gyroscope Look controller.
 * - Calibrates relative to initial activation posture so user never spawns facing backward.
 * - Emits smooth low-pass-filtered angular deltas (`deltaYawRad`, `deltaPitchRad`)
 *   so pointer/touch-drag look and smartphone gyro look coexist harmoniously.
 */
export function createGyroscopeFppLook(): GyroscopeFppLook {
  let permissionState: SensorPermissionState = detectInitialPermission();
  let enabled = permissionState === 'granted';
  let disposed = false;

  let hasSample = false;
  let smoothYaw = 0;
  let smoothPitch = 0;

  const listeners = new Set<(dYaw: number, dPitch: number) => void>();

  function processOrientation(alphaDeg: number, betaDeg: number, gammaDeg: number): void {
    if (disposed || !enabled) return;
    if (!Number.isFinite(alphaDeg) || !Number.isFinite(betaDeg) || !Number.isFinite(gammaDeg)) {
      return;
    }
    const { yaw, pitch } = computeFppYawPitch(
      alphaDeg,
      betaDeg,
      gammaDeg,
      readScreenOrientationRad()
    );

    if (!hasSample) {
      hasSample = true;
      smoothYaw = yaw;
      smoothPitch = pitch;
      return;
    }

    const rawDeltaYaw = wrapAngleRad(yaw - smoothYaw);
    const rawDeltaPitch = pitch - smoothPitch;

    // Micro-jitter deadzone (< 0.0004 rad ~ 0.02 deg) + low-pass tremor damping
    const stepYaw = Math.abs(rawDeltaYaw) < 0.0004 ? 0 : rawDeltaYaw * LOW_PASS_ALPHA;
    const stepPitch = Math.abs(rawDeltaPitch) < 0.0004 ? 0 : rawDeltaPitch * LOW_PASS_ALPHA;

    smoothYaw = wrapAngleRad(smoothYaw + stepYaw);
    smoothPitch += stepPitch;

    if (stepYaw !== 0 || stepPitch !== 0) {
      for (const listener of listeners) {
        listener(stepYaw, stepPitch);
      }
    }
  }

  const handleDeviceOrientation = (event: DeviceOrientationEvent) => {
    if (
      typeof event.alpha !== 'number' ||
      typeof event.beta !== 'number' ||
      typeof event.gamma !== 'number'
    ) {
      return;
    }
    permissionState = 'granted';
    processOrientation(event.alpha, event.beta, event.gamma);
  };

  let listening = false;
  function attachListener(): void {
    if (listening || typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
      return;
    }
    window.addEventListener('deviceorientation', handleDeviceOrientation, { passive: true });
    listening = true;
  }

  function detachListener(): void {
    if (!listening || typeof window === 'undefined') return;
    window.removeEventListener('deviceorientation', handleDeviceOrientation);
    listening = false;
  }

  if (enabled) {
    attachListener();
  }

  async function enable(): Promise<SensorPermissionState> {
    if (disposed || typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
      permissionState = 'unsupported';
      enabled = false;
      return permissionState;
    }
    try {
      const ctor = DeviceOrientationEvent as unknown as DeviceOrientationWithPermission;
      if (typeof ctor.requestPermission === 'function') {
        const res = await ctor.requestPermission();
        permissionState = res === 'granted' ? 'granted' : 'denied';
      } else {
        permissionState = 'granted';
      }
    } catch {
      // Non-HTTPS LAN origin (http://<lan-ip>:3000) may deny iOS requestPermission; never fail or crash rendering.
      permissionState = 'denied';
    }

    if (permissionState === 'granted') {
      hasSample = false;
      enabled = true;
      attachListener();
    } else {
      enabled = false;
      detachListener();
    }
    return permissionState;
  }

  function disable(): void {
    enabled = false;
    hasSample = false;
    detachListener();
  }

  function recenter(): void {
    hasSample = false;
  }

  function injectSyntheticOrientation(alphaDeg: number, betaDeg: number, gammaDeg: number): void {
    if (!enabled) {
      enabled = true;
    }
    permissionState = 'granted';
    processOrientation(alphaDeg, betaDeg, gammaDeg);
  }

  function subscribe(listener: (deltaYawRad: number, deltaPitchRad: number) => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function dispose(): void {
    disposed = true;
    enabled = false;
    detachListener();
    listeners.clear();
  }

  return {
    isEnabled: () => enabled,
    getPermissionState: () => permissionState,
    enable,
    disable,
    recenter,
    injectSyntheticOrientation,
    subscribe,
    dispose,
  };
}
