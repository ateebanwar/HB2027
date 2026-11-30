export interface CameraPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly focalBlur: number;
  readonly isSettled?: boolean;
}

export interface SpringConfig {
  readonly stiffness: number;
  readonly damping: number;
  readonly mass: number;
  readonly restEpsilon?: number;
}

export interface DepthLayerSpec {
  readonly id: string;
  readonly depthFactor: number;
  readonly baseScale?: number;
  readonly maxParallaxPx?: number;
  readonly focalPlaneZ?: number;
}

export interface ComputedLayerTransform {
  readonly id: string;
  readonly depthFactor: number;
  readonly translateX: number;
  readonly translateY: number;
  readonly scale: number;
  readonly focalBlur: number;
  readonly cssTransform: string;
}

export interface StageMetrics {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
}
