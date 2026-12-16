'use client';

import { useEffect, useRef, type MutableRefObject } from 'react';
import type { CameraPose, StageMetrics } from '@core/contracts/spatial';
import { triggerHaptic } from '@engine/input/haptics';
import {
  createTouchLookJoystickController,
  type TouchLookJoystickController,
} from '@engine/input/touch-look-joystick';
import { NastaleeqText } from '@shared/typography/NastaleeqText';
import type { SealChargeBridge } from './SadarDarwaza3DHost';

export interface ExteriorPhaseSnapshot {
  readonly approachProgress: number;
  readonly gateOpenedByTap: boolean;
  readonly entryProgress: number;
}

export interface SadarDarwazaShellProps {
  readonly is3DReady: boolean;
  readonly isInteractiveUnlocked?: boolean;
  readonly isExitingToGate?: boolean;
  readonly cameraPose: CameraPose;
  readonly stageMetrics: StageMetrics;
  readonly reducedMotion: boolean;
  readonly exteriorPhase: ExteriorPhaseSnapshot;
  readonly sealBridgeRef: MutableRefObject<SealChargeBridge | null>;
  readonly sealTrackRef: MutableRefObject<HTMLDivElement | null>;
  readonly onUnlockStart: () => void;
  readonly onChargeStep: (progress: number) => void;
  readonly onChargeAudioSync?: (progress: number) => void;
  readonly onUnlockSequenceStart?: () => void;
  readonly onUnlockComplete: () => void;
}

/**
 * Clean outdoor Estate & Main Entrance FPP shell:
 * - Zero legacy lock/seal overlays: opens directly onto full exterior estate grass/walkway FPP
 * - Single-finger / mouse drag looks 360-deg freely; wheel, 2-finger swipe & thumb walk move along gaze
 * - Clean minimal prompt + tap-to-open carved entrance doors -> scroll-to-enter hall.
 */
export function SadarDarwazaShell({
  is3DReady,
  isInteractiveUnlocked = true,
  isExitingToGate = false,
  reducedMotion,
  exteriorPhase,
  sealBridgeRef,
  onUnlockStart,
  onUnlockSequenceStart,
}: SadarDarwazaShellProps) {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const joystickRef = useRef<TouchLookJoystickController | null>(null);
  const twoFingerRef = useRef<number | null>(null);
  const walkHoldRafRef = useRef<number>(0);

  const getJoystick = (): TouchLookJoystickController => {
    if (!joystickRef.current) {
      joystickRef.current = createTouchLookJoystickController();
    }
    return joystickRef.current;
  };

  const stopHoldWalk = () => {
    if (walkHoldRafRef.current !== 0 && typeof window !== 'undefined') {
      window.cancelAnimationFrame(walkHoldRafRef.current);
      walkHoldRafRef.current = 0;
    }
  };

  const startHoldWalk = (sign: 1 | -1) => {
    if (!isInteractiveUnlocked) return;
    onUnlockStart();
    stopHoldWalk();
    let lastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) * 0.001);
      lastTs = now;
      sealBridgeRef.current?.applyDroneScrollDelta(sign * dt * 0.6);
      walkHoldRafRef.current = window.requestAnimationFrame(tick);
    };
    sealBridgeRef.current?.applyDroneScrollDelta(sign * 0.12);
    walkHoldRafRef.current = window.requestAnimationFrame(tick);
  };

  useEffect(() => {
    return () => {
      stopHoldWalk();
    };
  }, []);

  useEffect(() => {
    const el = surfaceRef.current;
    if (!el || !is3DReady || !isInteractiveUnlocked) return;

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (Math.abs(event.deltaY) > 0.1) {
        sealBridgeRef.current?.applyDroneScrollDelta(event.deltaY * 0.00085);
      }
      if (Math.abs(event.deltaX) > 0.1) {
        sealBridgeRef.current?.applyFppLookDelta(-event.deltaX * 0.0022, 0);
      }
    };

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length === 2) {
        getJoystick().cancel();
        el.setAttribute('data-gesture-mode', 'idle');
        twoFingerRef.current = (event.touches[0]!.clientY + event.touches[1]!.clientY) * 0.5;
      } else if (event.touches.length < 2) {
        twoFingerRef.current = null;
      }
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (event.touches.length === 2 && twoFingerRef.current !== null) {
        const avgY = (event.touches[0]!.clientY + event.touches[1]!.clientY) * 0.5;
        const dy = twoFingerRef.current - avgY;
        twoFingerRef.current = avgY;
        const vh = Math.max(360, window.innerHeight || 800);
        if (Math.abs(dy) > 0.25) {
          sealBridgeRef.current?.applyDroneScrollDelta((dy / vh) * 1.45);
        }
      }
    };

    const handleTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) {
        twoFingerRef.current = null;
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    el.addEventListener('touchstart', handleTouchStart, { passive: true });
    el.addEventListener('touchmove', handleTouchMove, { passive: true });
    el.addEventListener('touchend', handleTouchEnd, { passive: true });
    return () => {
      el.removeEventListener('wheel', handleWheel);
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove', handleTouchMove);
      el.removeEventListener('touchend', handleTouchEnd);
    };
  }, [is3DReady, isInteractiveUnlocked, sealBridgeRef]);

  const handleTapOpenGate = () => {
    if (!isInteractiveUnlocked) return;
    onUnlockStart();
    const toggled = sealBridgeRef.current?.toggleExteriorGate() ?? false;
    if (toggled) {
      triggerHaptic('door-unlock', { reducedMotion });
      onUnlockSequenceStart?.();
    }
  };

  const { approachProgress, gateOpenedByTap } = exteriorPhase;
  const promptUrdu = gateOpenedByTap
    ? 'دروازہ کھل گیا — اندر داخل ہوں'
    : approachProgress >= 0.88
      ? 'دروازہ کھولنے کو ٹیپ کریں'
      : 'قصرِ کائنات — گھمائیں • چلیں';

  return (
    <section
      data-sadar-darwaza="true"
      data-three-crossfaded={String(is3DReady)}
      data-gate-opened-by-tap={String(gateOpenedByTap)}
      className="relative z-10 h-full w-full overflow-hidden select-none"
      style={{
        background: is3DReady
          ? 'transparent'
          : 'radial-gradient(ellipse 120% 85% at 50% 24%, var(--atmo-bg-surface) 0%, var(--qasr-emerald-deep) 44%, var(--atmo-bg-void) 100%)',
      }}
    >
      {is3DReady ? (
        <div
          ref={surfaceRef}
          data-exterior-tour-surface="true"
          data-gesture-mode="idle"
          className="fixed inset-0 z-10 touch-none select-none"
          style={{
            opacity: isExitingToGate ? 0 : 1,
            pointerEvents: isExitingToGate || !isInteractiveUnlocked ? 'none' : 'auto',
          }}
          onPointerDown={(e) => {
            if (!isInteractiveUnlocked) return;
            onUnlockStart();
            if (twoFingerRef.current !== null) return;
            getJoystick().onPointerDown(e.pointerId, e.clientX, e.clientY, e.timeStamp);
            surfaceRef.current?.setAttribute('data-gesture-mode', 'undecided');
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {}
          }}
          onPointerMove={(e) => {
            if (!isInteractiveUnlocked || twoFingerRef.current !== null) return;
            const res = getJoystick().onPointerMove(
              e.pointerId,
              e.clientX,
              e.clientY,
              window.innerWidth || 390,
              window.innerHeight || 800
            );
            if (!res.handled) return;
            surfaceRef.current?.setAttribute('data-gesture-mode', res.mode);
            if (res.mode === 'walk') {
              if (res.walkDelta !== 0) {
                sealBridgeRef.current?.applyDroneScrollDelta(res.walkDelta);
              }
              return;
            }
            if (res.mode === 'look_joystick' && (res.yawDelta !== 0 || res.pitchDelta !== 0)) {
              sealBridgeRef.current?.applyFppLookDelta(res.yawDelta, res.pitchDelta);
            }
          }}
          onPointerUp={(e) => {
            if (!isInteractiveUnlocked) return;
            onUnlockStart();
            try {
              if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            } catch {}
            const up = getJoystick().onPointerUp(e.pointerId, e.clientX, e.clientY, e.timeStamp);
            surfaceRef.current?.setAttribute('data-gesture-mode', 'idle');
            if (!up.handled || !up.isTap) return;
            const w = Math.max(1, window.innerWidth);
            const h = Math.max(1, window.innerHeight);
            const nx = (e.clientX / w) * 2 - 1;
            const ny = -(e.clientY / h) * 2 + 1;
            const hit = sealBridgeRef.current?.handleCanvasTap(nx, ny) ?? null;
            if (hit === '__gate__') {
              triggerHaptic('door-unlock', { reducedMotion });
              onUnlockSequenceStart?.();
            }
          }}
          onPointerCancel={(e) => {
            getJoystick().cancel(e.pointerId);
            surfaceRef.current?.setAttribute('data-gesture-mode', 'idle');
          }}
        >
          {/* Top-center compact translucent Urdu guidance header (< 7% viewport height, clear of Audio HUD) */}
          <div
            className="pointer-events-none fixed flex justify-center"
            style={{
              top: 'max(0.75rem, calc(var(--safe-top) + 0.5rem))',
              left: 'max(1.25rem, calc(var(--safe-left) + 1.0rem))',
              right: 'max(4.25rem, calc(var(--safe-right) + 4.0rem))',
            }}
          >
            <div className="qasr-romantic-pill inline-flex max-h-[54px] max-w-full min-w-0 items-center gap-2 overflow-hidden rounded-full px-3.5 py-1.5">
              <NastaleeqText
                as="p"
                goldGlow
                className="min-w-0 truncate text-center text-[#f5d684]"
                style={{ fontSize: 'clamp(0.64rem, 1.45vmin, 0.86rem)', lineHeight: 1.85 }}
              >
                {promptUrdu}
              </NastaleeqText>
            </div>
          </div>

          {/* Bottom-center clean Door Tap Prompt (when close < 4.5m) + Subtle Thumb Walk Rail */}
          <div
            className="pointer-events-none fixed inset-x-0 flex flex-col items-center gap-2 px-4"
            style={{ bottom: 'max(0.85rem, calc(var(--safe-bottom) + 0.65rem))' }}
          >
            {approachProgress >= 0.88 && (
              <button
                type="button"
                data-gate-door-trigger="true"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  handleTapOpenGate();
                }}
                className="pointer-events-auto qasr-romantic-pill-bright flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full px-5 py-1.5 text-[#f5d684] transition-transform active:scale-95"
              >
                <NastaleeqText as="span" goldGlow className="text-sm font-bold">
                  {gateOpenedByTap ? 'دروازہ بند کریں' : 'دروازہ کھولنے کے لیے ٹیپ کریں'}
                </NastaleeqText>
              </button>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                data-fpp-walk-backward="true"
                aria-label="Walk backward"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  startHoldWalk(-1);
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  stopHoldWalk();
                }}
                onPointerLeave={stopHoldWalk}
                onPointerCancel={stopHoldWalk}
                className="pointer-events-auto qasr-romantic-pill flex h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-full px-4 text-xs text-[#fff4ea] active:scale-95"
              >
                <NastaleeqText as="span">پیچھے</NastaleeqText>
              </button>
              <button
                type="button"
                data-fpp-walk-forward="true"
                aria-label="Walk forward"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  startHoldWalk(1);
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  stopHoldWalk();
                }}
                onPointerLeave={stopHoldWalk}
                onPointerCancel={stopHoldWalk}
                className="pointer-events-auto qasr-romantic-pill-bright flex h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-full px-5 text-xs font-semibold text-[#f5d684] active:scale-95"
              >
                <NastaleeqText as="span" goldGlow>آگے بڑھیں</NastaleeqText>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          data-initial-loading="true"
          className="pointer-events-none h-full w-full"
        />
      )}
    </section>
  );
}
