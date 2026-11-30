export type SwipeDirection = 'left' | 'right' | 'up' | 'down';

export type PointerKind = 'touch' | 'mouse' | 'pen' | 'unknown';

export interface NormalizedPointer {
  readonly clientX: number;
  readonly clientY: number;
  readonly normalizedX: number;
  readonly normalizedY: number;
  readonly deltaX: number;
  readonly deltaY: number;
  readonly velocityX: number;
  readonly velocityY: number;
  readonly pointerType: PointerKind;
}

export type PressHoldPhase = 'idle' | 'charging' | 'completed' | 'cancelled';

export interface PressHoldState {
  readonly phase: PressHoldPhase;
  readonly progress: number;
  readonly elapsedMs: number;
  readonly durationMs: number;
}

export type TiltSource = 'gyroscope' | 'pointer-fallback' | 'none';
export type SensorPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

export interface TiltVector {
  readonly pitch: number;
  readonly roll: number;
  readonly source: TiltSource;
  readonly permissionState: SensorPermissionState;
  readonly timestamp: number;
}

export type HapticPattern =
  | 'tick'
  | 'seal-charge'
  | 'seal-ignition'
  | 'seal-milestone-1'
  | 'seal-milestone-2'
  | 'seal-milestone-3'
  | 'seal-milestone-4'
  | 'seal-release'
  | 'door-unlock'
  | 'chamber-complete';

export type GestureEvent =
  | { readonly type: 'tap'; readonly pointer: NormalizedPointer }
  | {
      readonly type: 'drag-start' | 'drag-move' | 'drag-end';
      readonly pointer: NormalizedPointer;
    }
  | {
      readonly type: 'swipe';
      readonly direction: SwipeDirection;
      readonly velocity: number;
      readonly pointer: NormalizedPointer;
    }
  | {
      readonly type: 'press-hold';
      readonly state: PressHoldState;
      readonly pointer: NormalizedPointer;
    };
