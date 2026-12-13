export type TouchGestureIntentMode = 'idle' | 'undecided' | 'walk' | 'look_joystick';

export interface TouchLookJoystickConfig {
  readonly classificationDeadzonePx?: number;
  readonly tapMaxTravelPx?: number;
  readonly tapMaxDurationMs?: number;
  readonly yawSensitivityRadPerScreen?: number;
  readonly pitchSensitivityRadPerScreen?: number;
  readonly walkSensitivityPerScreen?: number;
}

export interface TouchJoystickMoveResult {
  readonly handled: boolean;
  readonly mode: TouchGestureIntentMode;
  readonly walkDelta: number;
  readonly yawDelta: number;
  readonly pitchDelta: number;
}

export interface TouchJoystickUpResult {
  readonly handled: boolean;
  readonly isTap: boolean;
  readonly previousMode: TouchGestureIntentMode;
  readonly maxTravelPx: number;
}

export interface TouchLookJoystickController {
  onPointerDown(pointerId: number, clientX: number, clientY: number, timestampMs?: number): void;
  onPointerMove(
    pointerId: number,
    clientX: number,
    clientY: number,
    viewportW: number,
    viewportH: number
  ): TouchJoystickMoveResult;
  onPointerUp(
    pointerId: number,
    clientX: number,
    clientY: number,
    timestampMs?: number
  ): TouchJoystickUpResult;
  cancel(pointerId?: number): void;
  getMode(): TouchGestureIntentMode;
}

const DEFAULT_DEADZONE_PX = 8;
const DEFAULT_TAP_MAX_TRAVEL_PX = 10;
const DEFAULT_TAP_MAX_DURATION_MS = 350;
const DEFAULT_YAW_RAD_PER_SCREEN = 2.95;
const DEFAULT_PITCH_RAD_PER_SCREEN = 2.25;
const DEFAULT_WALK_PER_SCREEN = 2.2;

const NO_MOVE_RESULT: TouchJoystickMoveResult = {
  handled: false,
  mode: 'idle',
  walkDelta: 0,
  yawDelta: 0,
  pitchDelta: 0,
};

/**
 * Ambiguity-free touch/mouse FPP gesture intent classifier & virtual look joystick:
 * - Clean tap (<10px total travel & <350ms): passes through to 2-tier raycast tap handler.
 * - Initial >= 8px breakout with |dy| > |dx|: locks into `'walk'` mode until pointer lift
 *   (vertical swipe moves along gaze without rotating yaw or pitch).
 * - Initial >= 8px breakout with |dx| >= |dy|: locks into `'look_joystick'` mode until lift
 *   (horizontal motion controls 360° yaw; vertical motion without lifting controls pitch `-80°..+82°`,
 *   with strictly zero forward/backward walking during the held gesture).
 */
export function createTouchLookJoystickController(
  config: TouchLookJoystickConfig = {}
): TouchLookJoystickController {
  const deadzonePx = config.classificationDeadzonePx ?? DEFAULT_DEADZONE_PX;
  const tapMaxTravelPx = config.tapMaxTravelPx ?? DEFAULT_TAP_MAX_TRAVEL_PX;
  const tapMaxDurationMs = config.tapMaxDurationMs ?? DEFAULT_TAP_MAX_DURATION_MS;
  const yawSens = config.yawSensitivityRadPerScreen ?? DEFAULT_YAW_RAD_PER_SCREEN;
  const pitchSens = config.pitchSensitivityRadPerScreen ?? DEFAULT_PITCH_RAD_PER_SCREEN;
  const walkSens = config.walkSensitivityPerScreen ?? DEFAULT_WALK_PER_SCREEN;

  let activePointerId: number | null = null;
  let mode: TouchGestureIntentMode = 'idle';
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastY = 0;
  let startMs = 0;
  let maxTravelPx = 0;

  function nowMs(explicit?: number): number {
    if (typeof explicit === 'number' && Number.isFinite(explicit)) return explicit;
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  function reset(): void {
    activePointerId = null;
    mode = 'idle';
    maxTravelPx = 0;
  }

  return {
    onPointerDown(pointerId: number, clientX: number, clientY: number, timestampMs?: number): void {
      activePointerId = pointerId;
      mode = 'undecided';
      startX = clientX;
      startY = clientY;
      lastX = clientX;
      lastY = clientY;
      startMs = nowMs(timestampMs);
      maxTravelPx = 0;
    },

    onPointerMove(
      pointerId: number,
      clientX: number,
      clientY: number,
      viewportW: number,
      viewportH: number
    ): TouchJoystickMoveResult {
      if (activePointerId === null || activePointerId !== pointerId) {
        return NO_MOVE_RESULT;
      }

      const dx = clientX - lastX;
      const dy = clientY - lastY;
      lastX = clientX;
      lastY = clientY;

      const totalDx = clientX - startX;
      const totalDy = clientY - startY;
      const totalDist = Math.hypot(totalDx, totalDy);
      if (totalDist > maxTravelPx) {
        maxTravelPx = totalDist;
      }

      if (mode === 'undecided') {
        if (totalDist < deadzonePx) {
          return {
            handled: true,
            mode: 'undecided',
            walkDelta: 0,
            yawDelta: 0,
            pitchDelta: 0,
          };
        }
        mode = Math.abs(totalDx) >= Math.abs(totalDy) ? 'look_joystick' : 'walk';
      }

      const vw = Math.max(320, viewportW);
      const vh = Math.max(360, viewportH);

      if (mode === 'walk') {
        return {
          handled: true,
          mode: 'walk',
          walkDelta: (-dy / vh) * walkSens,
          yawDelta: 0,
          pitchDelta: 0,
        };
      }

      return {
        handled: true,
        mode: 'look_joystick',
        walkDelta: 0,
        yawDelta: (-dx / vw) * yawSens,
        pitchDelta: (-dy / vh) * pitchSens,
      };
    },

    onPointerUp(
      pointerId: number,
      clientX: number,
      clientY: number,
      timestampMs?: number
    ): TouchJoystickUpResult {
      if (activePointerId === null || activePointerId !== pointerId) {
        return {
          handled: false,
          isTap: false,
          previousMode: 'idle',
          maxTravelPx: 0,
        };
      }

      const totalDist = Math.hypot(clientX - startX, clientY - startY);
      const finalTravel = Math.max(maxTravelPx, totalDist);
      const elapsed = nowMs(timestampMs) - startMs;
      const previousMode = mode;
      const isTap = finalTravel < tapMaxTravelPx && elapsed < tapMaxDurationMs;
      reset();
      return {
        handled: true,
        isTap,
        previousMode,
        maxTravelPx: finalTravel,
      };
    },

    cancel(pointerId?: number): void {
      if (pointerId === undefined || activePointerId === pointerId) {
        reset();
      }
    },

    getMode(): TouchGestureIntentMode {
      return mode;
    },
  };
}
