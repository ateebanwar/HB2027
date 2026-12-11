'use client';

import { useEffect, useRef } from 'react';
import { BIRTHDAY_LETTER_CONTENT } from '@core/contracts/birthday-letter';
import type { ActDefinition, ActId, ChamberId } from '@core/contracts/chamber';
import type { UrduCouplet } from '@core/contracts/blueprint';
import type { PalaceLocation } from '@core/contracts/navigation';
import type { BirthdayMomentStage } from '@core/contracts/three-stage';
import { chamberRegistry } from '@registry/resolver';
import { NastaleeqText } from '@shared/typography/NastaleeqText';

export interface PalaceInnerPlaceholderProps {
  readonly location: PalaceLocation;
  readonly acts: readonly ActDefinition[];
  readonly focusedDoor: { readonly actId: string; readonly titleUrdu: string } | null;
  readonly birthdayStage?: BirthdayMomentStage;
  readonly onCloseBirthdayLetter?: () => void;
  readonly onDroneScrollDelta: (deltaNormalized: number) => void;
  readonly onDroneHorizontalDelta: (deltaNormalized: number) => void;
  readonly onFppLookDelta: (deltaYawRad: number, deltaPitchRad: number) => void;
  readonly onCanvasTap: (normalizedX: number, normalizedY: number) => void;
  readonly onUnfocusDoor: () => void;
  readonly onOpenCorridor: (actId: ActId) => void;
  readonly onEnterChamber: (actId: ActId, chamberId: ChamberId) => void;
  readonly onStepBack: () => void;
  readonly onUnlockSampleCouplet: (couplet: UrduCouplet) => void;
}

/**
 * Interior FPP mansion gesture surface:
 * - Unrestricted 360-deg horizontal yaw + -75..+80 deg vertical pitch drag look
 * - Wheel walk + compact mobile forward/back walk buttons (climbing stairs onto upper balcony)
 * - Tap raycasting onto all 9 flush ground & balcony recessed doors
 */
export function PalaceInnerPlaceholder({
  location,
  focusedDoor,
  birthdayStage = 'idle',
  onCloseBirthdayLetter,
  onDroneScrollDelta,
  onFppLookDelta,
  onCanvasTap,
  onUnfocusDoor,
  onEnterChamber,
  onStepBack,
}: PalaceInnerPlaceholderProps) {
  const gestureSurfaceRef = useRef<HTMLDivElement | null>(null);
  const pointerDownRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    movedPx: number;
  } | null>(null);
  const twoFingerRef = useRef<number | null>(null);
  const walkHoldRafRef = useRef<number>(0);

  const stopHoldWalk = () => {
    if (walkHoldRafRef.current !== 0 && typeof window !== 'undefined') {
      window.cancelAnimationFrame(walkHoldRafRef.current);
      walkHoldRafRef.current = 0;
    }
  };

  const startHoldWalk = (sign: 1 | -1) => {
    stopHoldWalk();
    let lastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) * 0.001);
      lastTs = now;
      onDroneScrollDelta(sign * dt * 0.45);
      walkHoldRafRef.current = window.requestAnimationFrame(tick);
    };
    onDroneScrollDelta(sign * 0.08);
    walkHoldRafRef.current = window.requestAnimationFrame(tick);
  };

  useEffect(() => {
    return () => {
      stopHoldWalk();
    };
  }, []);

  useEffect(() => {
    const el = gestureSurfaceRef.current;
    if (!el || location.level !== 'courtyard') return;

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (Math.abs(event.deltaY) > 0.1) {
        onDroneScrollDelta(event.deltaY * 0.00085);
      }
      if (Math.abs(event.deltaX) > 0.1) {
        onFppLookDelta(-event.deltaX * 0.0022, 0);
      }
    };

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length === 2) {
        pointerDownRef.current = null;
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
          onDroneScrollDelta((dy / vh) * 1.45);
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
  }, [location.level, onDroneScrollDelta, onFppLookDelta]);

  if (location.level === 'courtyard') {
    return (
      <div
        ref={gestureSurfaceRef}
        data-palace-courtyard="true"
        data-palace-inner="courtyard"
        data-focused-door={focusedDoor?.actId ?? 'none'}
        data-birthday-stage={birthdayStage}
        className="fixed inset-0 z-10 touch-none select-none"
        onPointerDown={(e) => {
          if (twoFingerRef.current !== null) return;
          pointerDownRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            lastX: e.clientX,
            lastY: e.clientY,
            movedPx: 0,
          };
        }}
        onPointerMove={(e) => {
          if (twoFingerRef.current !== null) return;
          const active = pointerDownRef.current;
          if (!active || active.pointerId !== e.pointerId) return;
          const totalMove = Math.hypot(e.clientX - active.startX, e.clientY - active.startY);
          active.movedPx = Math.max(active.movedPx, totalMove);

          const dx = e.clientX - active.lastX;
          const dy = e.clientY - active.lastY;
          active.lastX = e.clientX;
          active.lastY = e.clientY;

          if (active.movedPx >= 5) {
            const vw = Math.max(320, window.innerWidth || 390);
            const vh = Math.max(360, window.innerHeight || 800);
            // Unrestricted 360-deg horizontal yaw + deep vertical pitch (-75 deg down .. +80 deg up)
            const dYaw = (-dx / vw) * 3.15;
            const dPitch = (-dy / vh) * 2.35;
            onFppLookDelta(dYaw, dPitch);
          }
        }}
        onPointerUp={(e) => {
          const active = pointerDownRef.current;
          pointerDownRef.current = null;
          if (!active || active.pointerId !== e.pointerId) return;
          if (active.movedPx < 10) {
            const w = Math.max(1, window.innerWidth);
            const h = Math.max(1, window.innerHeight);
            const nx = (e.clientX / w) * 2 - 1;
            const ny = -(e.clientY / h) * 2 + 1;
            onCanvasTap(nx, ny);
          }
        }}
        onPointerCancel={() => {
          pointerDownRef.current = null;
        }}
      >
        {/* Minimal top-center Urdu whisper pill (< 7% viewport height, clear of Back + Gyro + Audio HUD) */}
        <div
          className="pointer-events-none fixed flex justify-center"
          style={{
            top: 'max(0.75rem, calc(var(--safe-top) + 0.5rem))',
            left: 'max(3.75rem, calc(var(--safe-left) + 3.5rem))',
            right: 'max(7.25rem, calc(var(--safe-right) + 7.0rem))',
          }}
        >
          <div className="qasr-neumorph inline-flex max-h-[54px] max-w-full min-w-0 items-center gap-2 overflow-hidden rounded-full border border-[#d4af37]/35 bg-[#06131a]/75 px-3 py-1.5 backdrop-blur-md">
            <NastaleeqText
              as="p"
              goldGlow
              className="min-w-0 truncate text-center text-[#f5d684]"
              style={{ fontSize: 'clamp(0.64rem, 1.45vmin, 0.86rem)', lineHeight: 1.85 }}
            >
              {focusedDoor
                ? `${focusedDoor.titleUrdu} — اندر بڑھیں`
                : birthdayStage === 'balloon_ready'
                  ? 'رُخسار کے غبارے پر ٹیپ کریں'
                  : birthdayStage === 'letter_floating'
                    ? 'خَط کھولنے کے لیے ٹیپ کریں'
                    : birthdayStage === 'letter_unfolded'
                      ? BIRTHDAY_LETTER_CONTENT.letterTitleUrdu
                      : '۳۶۰° دیکھنے کو ڈریگ کریں • چلنے کو سکرول کریں'}
            </NastaleeqText>
            {focusedDoor && (
              <button
                type="button"
                data-unfocus-door="true"
                aria-label="Close door focus"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  onUnfocusDoor();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onUnfocusDoor();
                }}
                className="pointer-events-auto flex h-[44px] w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#d4af37]/40 text-sm text-[#f5d684] hover:bg-[#0e2a31]"
              >
                ×
              </button>
            )}
          </div>
        </div>

        {/* Bottom-Center Compact Walk Stepper or Close Letter Action */}
        <div
          className="pointer-events-none fixed inset-x-0 flex justify-center gap-2 px-16"
          style={{ bottom: 'max(0.75rem, calc(var(--safe-bottom) + 0.5rem))' }}
        >
          {birthdayStage === 'letter_unfolded' ? (
            <button
              type="button"
              data-close-birthday-letter="true"
              aria-label="Close birthday letter"
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => {
                e.stopPropagation();
                onCloseBirthdayLetter?.();
              }}
              onClick={(e) => {
                e.stopPropagation();
                onCloseBirthdayLetter?.();
              }}
              className="pointer-events-auto qasr-neumorph flex h-[44px] cursor-pointer items-center justify-center rounded-full border border-[#f5d684]/65 bg-[#081b22]/92 px-6 text-sm font-semibold text-[#f5d684] shadow-[0_8px_24px_rgba(0,0,0,0.55)] backdrop-blur-md active:scale-95"
            >
              <NastaleeqText as="span" goldGlow>
                {BIRTHDAY_LETTER_CONTENT.closeButtonLabelUrdu}
              </NastaleeqText>
            </button>
          ) : (
            <>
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
                className="pointer-events-auto qasr-neumorph flex h-[44px] cursor-pointer items-center justify-center rounded-full border border-[#d4af37]/35 bg-[#06131a]/75 px-3.5 text-xs text-[#f4efe4] active:scale-95"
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
                className="pointer-events-auto qasr-neumorph flex h-[44px] cursor-pointer items-center justify-center rounded-full border border-[#f5d684]/50 bg-[#0a212a]/85 px-5 text-xs font-semibold text-[#f5d684] active:scale-95"
              >
                <NastaleeqText as="span" goldGlow>آگے بڑھیں</NastaleeqText>
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  const userChambersInAct =
    location.level === 'corridor' || location.level === 'chamber'
      ? chamberRegistry
          .listChambersByAct(location.actId)
          .filter((entry) => !entry.meta.id.startsWith('_') && !entry.meta.id.startsWith('stress-'))
      : [];

  return (
    <div
      data-palace-inner={location.level}
      className="pointer-events-none fixed inset-x-0 z-10 flex flex-col items-center gap-3 px-16"
      style={{
        top: 'max(0.75rem, calc(var(--safe-top) + 0.5rem))',
      }}
    >
      <div className="pointer-events-auto qasr-neumorph inline-flex items-center gap-3 rounded-full border border-[#d4af37]/30 bg-[#040809]/70 px-4 py-1.5 backdrop-blur-md">
        <NastaleeqText as="span" goldGlow className="text-sm text-[#f5d684]">
          {location.level === 'corridor'
            ? `غلام گردش — ${location.actId}`
            : location.level === 'chamber'
              ? location.chamberId
              : 'صدر دروازہ'}
        </NastaleeqText>
        <button
          type="button"
          onClick={onStepBack}
          className="cursor-pointer rounded-full border border-[#d4af37]/35 px-2.5 py-0.5 text-xs text-[#f4efe4]"
        >
          Back
        </button>
      </div>

      {location.level === 'corridor' && userChambersInAct.length > 0 && (
        <div className="pointer-events-auto flex flex-wrap justify-center gap-2">
          {userChambersInAct.map((entry) => (
            <button
              key={entry.meta.id}
              type="button"
              onClick={() => onEnterChamber(entry.meta.actId, entry.meta.id)}
              className="qasr-neumorph-inset min-h-[44px] cursor-pointer rounded-full px-4 text-xs text-[#f5d684]"
            >
              {entry.meta.slug}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
