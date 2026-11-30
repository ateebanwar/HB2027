import type { PalaceLevelName } from '../contracts/navigation';
import type {
  CameraPose,
  ComputedLayerTransform,
  DepthLayerSpec,
  SpringConfig,
  StageMetrics,
} from '../contracts/spatial';

export interface SpringAxisState {
  readonly value: number;
  readonly velocity: number;
}

export interface CameraRigState {
  readonly x: SpringAxisState;
  readonly y: SpringAxisState;
  readonly z: SpringAxisState;
  readonly isSettled: boolean;
}

export const DEFAULT_CAMERA_SPRING: SpringConfig = Object.freeze({
  stiffness: 180,
  damping: 26.83,
  mass: 1,
  restEpsilon: 0.0005,
});

const MAX_SPRING_DT_SEC = 0.05;
const DEFAULT_MAX_PARALLAX_PX = 36;
const MAX_FOCAL_BLUR_PX = 6;

export function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(-1, value));
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function computeCriticalDamping(stiffness: number, mass: number = 1): number {
  return 2 * Math.sqrt(Math.max(0.001, stiffness) * Math.max(0.001, mass));
}

export function createCameraRigState(initialZ: number = 0): CameraRigState {
  return {
    x: { value: 0, velocity: 0 },
    y: { value: 0, velocity: 0 },
    z: { value: initialZ, velocity: 0 },
    isSettled: true,
  };
}

export function locationLevelToCameraZ(level: PalaceLevelName): number {
  switch (level) {
    case 'gate':
      return 0;
    case 'courtyard':
      return 1;
    case 'corridor':
      return 2;
    case 'chamber':
      return 3;
  }
}

export function cameraZToScale(z: number): number {
  const clampedZ = Math.max(-0.5, Math.min(4.5, z));
  return Number((1 + clampedZ * 0.12).toFixed(4));
}

export function stepSpringAxis(
  state: SpringAxisState,
  target: number,
  dtSeconds: number,
  config: SpringConfig = DEFAULT_CAMERA_SPRING
): SpringAxisState {
  const dt = Math.min(MAX_SPRING_DT_SEC, Math.max(0.0001, dtSeconds));
  const epsilon = config.restEpsilon ?? 0.0005;
  const mass = Math.max(0.01, config.mass);
  const substeps = dt > 0.02 ? 2 : 1;
  const h = dt / substeps;

  let value = state.value;
  let velocity = state.velocity;

  for (let i = 0; i < substeps; i += 1) {
    const displacement = value - target;
    const springForce = -config.stiffness * displacement;
    const dampingForce = -config.damping * velocity;
    const acceleration = (springForce + dampingForce) / mass;
    velocity += acceleration * h;
    value += velocity * h;
  }

  if (Math.abs(value - target) <= epsilon && Math.abs(velocity) <= epsilon) {
    return { value: target, velocity: 0 };
  }

  return { value, velocity };
}

export function stepCameraRig(
  rig: CameraRigState,
  target: { readonly x: number; readonly y: number; readonly z: number },
  dtMs: number,
  config: SpringConfig = DEFAULT_CAMERA_SPRING
): CameraRigState {
  const dtSec = Math.min(MAX_SPRING_DT_SEC, Math.max(0.001, dtMs / 1000));
  const nextX = stepSpringAxis(rig.x, target.x, dtSec, config);
  const nextY = stepSpringAxis(rig.y, target.y, dtSec, config);
  const nextZ = stepSpringAxis(rig.z, target.z, dtSec, config);

  const isSettled =
    nextX.velocity === 0 &&
    nextY.velocity === 0 &&
    nextZ.velocity === 0 &&
    nextX.value === target.x &&
    nextY.value === target.y &&
    nextZ.value === target.z;

  return {
    x: nextX,
    y: nextY,
    z: nextZ,
    isSettled,
  };
}

export function rigStateToCameraPose(
  rig: CameraRigState,
  targetZ: number = rig.z.value
): CameraPose {
  const zDelta = Math.abs(rig.z.value - targetZ);
  const focalBlur = Number(Math.min(MAX_FOCAL_BLUR_PX, zDelta * 2.5).toFixed(3));

  return {
    x: Number(rig.x.value.toFixed(4)),
    y: Number(rig.y.value.toFixed(4)),
    z: Number(rig.z.value.toFixed(4)),
    scale: cameraZToScale(rig.z.value),
    focalBlur,
    isSettled: rig.isSettled,
  };
}

export function projectDepthLayer(
  pose: CameraPose,
  layer: DepthLayerSpec,
  stageMetrics: StageMetrics
): ComputedLayerTransform {
  const depthFactor = clamp01(layer.depthFactor);
  const baseScale = layer.baseScale ?? 1;
  const maxParallax = layer.maxParallaxPx ?? DEFAULT_MAX_PARALLAX_PX;

  // Normalize lateral displacement by stage scale so 320px phones and 56-inch 4K displays frame identically.
  const stageFactor = Math.max(0.75, Math.min(1.5, stageMetrics.scale || 1));
  const parallaxAmplitude = maxParallax * depthFactor * stageFactor;

  const translateX = Number((-pose.x * parallaxAmplitude).toFixed(2));
  const translateY = Number((-pose.y * parallaxAmplitude).toFixed(2));

  const depthZoomBoost = (pose.scale - 1) * (0.25 + 0.75 * depthFactor);
  const scale = Number((baseScale + depthZoomBoost).toFixed(4));

  const planeBlur =
    layer.focalPlaneZ !== undefined
      ? Math.min(MAX_FOCAL_BLUR_PX, Math.abs(pose.z - layer.focalPlaneZ) * 1.25)
      : pose.focalBlur * (1 - depthFactor * 0.5);

  const focalBlur = Number(planeBlur.toFixed(3));

  return {
    id: layer.id,
    depthFactor,
    translateX,
    translateY,
    scale,
    focalBlur,
    cssTransform: `translate3d(${translateX}px, ${translateY}px, 0) scale(${scale})`,
  };
}

export function projectDepthLayers(
  pose: CameraPose,
  layers: readonly DepthLayerSpec[],
  stageMetrics: StageMetrics
): readonly ComputedLayerTransform[] {
  return layers.map((layer) => projectDepthLayer(pose, layer, stageMetrics));
}
