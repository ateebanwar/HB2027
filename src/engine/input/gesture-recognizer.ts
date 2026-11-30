import type { ChamberSandbox } from '@core/contracts/chamber';
import type {
  GestureEvent,
  NormalizedPointer,
  PointerKind,
  PressHoldState,
  SwipeDirection,
} from '@core/contracts/input';
import { coreEventBus } from '@core/events/bus';
import { normalizeStageCoordinates, type StageRectLike } from '@shared/layout/ResponsiveStage';

export interface GestureRecognizerOptions {
  readonly sandbox?: ChamberSandbox;
  readonly holdDurationMs?: number;
  readonly holdSlopPx?: number;
  readonly moveTolerancePx?: number;
  readonly swipeThresholdPx?: number;
  readonly swipeMinVelocity?: number;
  readonly tapMaxDurationMs?: number;
  readonly emitBusEvents?: boolean;
  readonly onGesture?: (event: GestureEvent) => void;
}

export interface GestureRecognizer {
  getHoldState(): PressHoldState;
  subscribe(listener: (event: GestureEvent) => void): () => void;
  dispose(): void;
}

function toPointerKind(raw: string | undefined): PointerKind {
  switch (raw) {
    case 'touch':
    case 'mouse':
    case 'pen':
      return raw;
    default:
      return 'unknown';
  }
}

function readTargetRect(target: HTMLElement | Window): StageRectLike {
  if ('getBoundingClientRect' in target && typeof target.getBoundingClientRect === 'function') {
    const r = target.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }
  return {
    left: 0,
    top: 0,
    width: typeof window !== 'undefined' ? window.innerWidth : 390,
    height: typeof window !== 'undefined' ? window.innerHeight : 844,
  };
}

export function createGestureRecognizer(
  target: HTMLElement | Window,
  options?: GestureRecognizerOptions
): GestureRecognizer {
  const holdDurationMs = Math.max(150, options?.holdDurationMs ?? 650);
  const moveTolerancePx = Math.max(4, options?.moveTolerancePx ?? 20);
  const holdSlopPx = Math.max(moveTolerancePx, options?.holdSlopPx ?? 22);
  const swipeThresholdPx = Math.max(16, options?.swipeThresholdPx ?? 36);
  const swipeMinVelocity = Math.max(0.05, options?.swipeMinVelocity ?? 0.25);
  const tapMaxDurationMs = Math.max(100, options?.tapMaxDurationMs ?? 260);
  const emitBus = options?.emitBusEvents ?? false;

  const listeners = new Set<(event: GestureEvent) => void>();

  let disposed = false;
  let activePointerId: number | null = null;
  let cachedRect: StageRectLike = { left: 0, top: 0, width: 390, height: 844 };
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastY = 0;
  let startTime = 0;
  let lastTime = 0;
  let isDragging = false;
  let holdTimerCleanup: (() => void) | null = null;

  let holdState: PressHoldState = {
    phase: 'idle',
    progress: 0,
    elapsedMs: 0,
    durationMs: holdDurationMs,
  };

  function emitGesture(event: GestureEvent): void {
    options?.onGesture?.(event);
    for (const listener of listeners) {
      listener(event);
    }
    if (emitBus) {
      coreEventBus.emit('input:gesture', event);
    }
  }

  function buildPointer(
    ev: PointerEvent,
    dx: number,
    dy: number,
    vx: number,
    vy: number
  ): NormalizedPointer {
    const { normalizedX, normalizedY } = normalizeStageCoordinates(
      ev.clientX,
      ev.clientY,
      cachedRect
    );
    return {
      clientX: ev.clientX,
      clientY: ev.clientY,
      normalizedX,
      normalizedY,
      deltaX: dx,
      deltaY: dy,
      velocityX: Number(vx.toFixed(4)),
      velocityY: Number(vy.toFixed(4)),
      pointerType: toPointerKind(ev.pointerType),
    };
  }

  function stopHoldTicker(): void {
    if (holdTimerCleanup) {
      holdTimerCleanup();
      holdTimerCleanup = null;
    }
  }

  function startHoldTicker(initialPointer: NormalizedPointer): void {
    stopHoldTicker();
    holdState = {
      phase: 'charging',
      progress: 0,
      elapsedMs: 0,
      durationMs: holdDurationMs,
    };
    emitGesture({ type: 'press-hold', state: holdState, pointer: initialPointer });

    const tickProgress = (elapsedMs: number) => {
      if (disposed || activePointerId === null || isDragging) {
        stopHoldTicker();
        return;
      }

      const progress = Math.min(1, Math.max(0, Number((elapsedMs / holdDurationMs).toFixed(3))));
      if (progress >= 1) {
        holdState = {
          phase: 'completed',
          progress: 1,
          elapsedMs: holdDurationMs,
          durationMs: holdDurationMs,
        };
        stopHoldTicker();
        emitGesture({ type: 'press-hold', state: holdState, pointer: initialPointer });
      } else {
        holdState = {
          phase: 'charging',
          progress,
          elapsedMs: Math.round(elapsedMs),
          durationMs: holdDurationMs,
        };
        emitGesture({ type: 'press-hold', state: holdState, pointer: initialPointer });
      }
    };

    if (options?.sandbox) {
      holdTimerCleanup = options.sandbox.registerRaf((_dt, totalElapsed) => {
        tickProgress(totalElapsed);
      }, 'gesture-press-hold');
    } else if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      let rafId = 0;
      const started = performance.now();
      const step = (now: number) => {
        rafId = 0;
        tickProgress(now - started);
        if (holdState.phase === 'charging' && activePointerId !== null && !isDragging) {
          rafId = window.requestAnimationFrame(step);
        }
      };
      rafId = window.requestAnimationFrame(step);
      holdTimerCleanup = () => {
        if (rafId !== 0) window.cancelAnimationFrame(rafId);
      };
    }
  }

  const onPointerDown = (rawEv: Event) => {
    const ev = rawEv as PointerEvent;
    if (disposed || activePointerId !== null) return;

    activePointerId = ev.pointerId;
    if ('setPointerCapture' in target && typeof target.setPointerCapture === 'function') {
      try {
        target.setPointerCapture(ev.pointerId);
      } catch {
        // Ignore synthetic or non-active pointer capture errors.
      }
    }
    cachedRect = readTargetRect(target);
    startX = ev.clientX;
    startY = ev.clientY;
    lastX = ev.clientX;
    lastY = ev.clientY;
    startTime = ev.timeStamp || performance.now();
    lastTime = startTime;
    isDragging = false;

    const pointer = buildPointer(ev, 0, 0, 0, 0);
    startHoldTicker(pointer);
  };

  const onPointerMove = (rawEv: Event) => {
    const ev = rawEv as PointerEvent;
    if (disposed || ev.pointerId !== activePointerId) return;

    const now = ev.timeStamp || performance.now();
    const dt = Math.max(1, now - lastTime);
    const dx = ev.clientX - lastX;
    const dy = ev.clientY - lastY;
    const vx = dx / dt;
    const vy = dy / dt;

    lastX = ev.clientX;
    lastY = ev.clientY;
    lastTime = now;

    const totalDx = ev.clientX - startX;
    const totalDy = ev.clientY - startY;
    const totalDist = Math.hypot(totalDx, totalDy);
    const pointer = buildPointer(ev, totalDx, totalDy, vx, vy);

    const dragThreshold = holdState.phase === 'charging' ? holdSlopPx : moveTolerancePx;
    if (!isDragging && totalDist >= dragThreshold) {
      isDragging = true;
      if (holdState.phase === 'charging') {
        stopHoldTicker();
        holdState = {
          phase: 'cancelled',
          progress: 0,
          elapsedMs: Math.round(now - startTime),
          durationMs: holdDurationMs,
        };
        emitGesture({ type: 'press-hold', state: holdState, pointer });
      }
      emitGesture({ type: 'drag-start', pointer });
    } else if (isDragging) {
      emitGesture({ type: 'drag-move', pointer });
    }
  };

  const finishPointer = (rawEv: Event, cancelled: boolean) => {
    const ev = rawEv as PointerEvent;
    if (disposed || ev.pointerId !== activePointerId) return;

    const now = ev.timeStamp || performance.now();
    const totalDt = Math.max(1, now - startTime);
    const totalDx = ev.clientX - startX;
    const totalDy = ev.clientY - startY;
    const totalDist = Math.hypot(totalDx, totalDy);
    const vx = totalDx / totalDt;
    const vy = totalDy / totalDt;
    const overallVelocity = totalDist / totalDt;
    const pointer = buildPointer(ev, totalDx, totalDy, vx, vy);

    stopHoldTicker();

    if (holdState.phase === 'charging') {
      holdState = {
        phase: 'cancelled',
        progress: 0,
        elapsedMs: Math.round(totalDt),
        durationMs: holdDurationMs,
      };
      emitGesture({ type: 'press-hold', state: holdState, pointer });
    }

    if (!cancelled) {
      if (isDragging) {
        if (totalDist >= swipeThresholdPx && overallVelocity >= swipeMinVelocity) {
          const direction: SwipeDirection =
            Math.abs(totalDx) >= Math.abs(totalDy)
              ? totalDx >= 0
                ? 'right'
                : 'left'
              : totalDy >= 0
                ? 'down'
                : 'up';
          emitGesture({
            type: 'swipe',
            direction,
            velocity: Number(overallVelocity.toFixed(4)),
            pointer,
          });
        }
        emitGesture({ type: 'drag-end', pointer });
      } else if (totalDt <= tapMaxDurationMs && holdState.phase !== 'completed') {
        emitGesture({ type: 'tap', pointer });
      }
    } else if (isDragging) {
      emitGesture({ type: 'drag-end', pointer });
    }

    if ('releasePointerCapture' in target && typeof target.releasePointerCapture === 'function') {
      try {
        target.releasePointerCapture(ev.pointerId);
      } catch {
        // Ignore if capture was already released.
      }
    }
    activePointerId = null;
    isDragging = false;
  };

  const onPointerUp = (ev: Event) => finishPointer(ev, false);
  const onPointerCancel = (ev: Event) => finishPointer(ev, true);

  const cleanups: Array<() => void> = [];
  const register = (type: string, fn: EventListener) => {
    if (options?.sandbox) {
      cleanups.push(options.sandbox.registerListener(target, type, fn, { passive: true }));
    } else {
      target.addEventListener(type, fn, { passive: true });
      cleanups.push(() => target.removeEventListener(type, fn));
    }
  };

  register('pointerdown', onPointerDown);
  register('pointermove', onPointerMove);
  register('pointerup', onPointerUp);
  register('pointercancel', onPointerCancel);

  function subscribe(listener: (event: GestureEvent) => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    stopHoldTicker();
    for (const cleanup of cleanups) {
      cleanup();
    }
    cleanups.length = 0;
    listeners.clear();
  }

  if (options?.sandbox) {
    options.sandbox.registerDisposable(dispose, 'gesture-recognizer');
  }

  return {
    getHoldState: () => holdState,
    subscribe,
    dispose,
  };
}
