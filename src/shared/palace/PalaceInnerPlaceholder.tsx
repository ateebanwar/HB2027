'use client';

import { useEffect, useRef } from 'react';
import type { ActDefinition, ActId, ChamberId } from '@core/contracts/chamber';
import type { UrduCouplet } from '@core/contracts/blueprint';
import type { PalaceLocation } from '@core/contracts/navigation';
import { chamberRegistry } from '@registry/resolver';
import { NastaleeqText } from '@shared/typography/NastaleeqText';

export interface PalaceInnerPlaceholderProps {
  readonly location: PalaceLocation;
  readonly acts: readonly ActDefinition[];
  readonly focusedDoor: { readonly actId: string; readonly titleUrdu: string } | null;
  readonly onDroneScrollDelta: (deltaNormalized: number) => void;
  readonly onDroneHorizontalDelta: (deltaNormalized: number) => void;
  readonly onCanvasTap: (normalizedX: number, normalizedY: number) => void;
  readonly onUnfocusDoor: () => void;
  readonly onOpenCorridor: (actId: ActId) => void;
  readonly onEnterChamber: (actId: ActId, chamberId: ChamberId) => void;
  readonly onStepBack: () => void;
  readonly onUnlockSampleCouplet: (couplet: UrduCouplet) => void;
}

/**
 * Cinema courtyard interaction shell over the live persistent 3D WebGL stage:
 * captures non-blocking thumb-swipe & desktop wheel scroll into DroneCameraRig +
 * raycast tap-to-focus on the 5 Grand Wing Doors while keeping > 92% of screen open.
 */
export function PalaceInnerPlaceholder({
  location,
  focusedDoor,
  onDroneScrollDelta,
  onDroneHorizontalDelta,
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

  useEffect(() => {
    const el = gestureSurfaceRef.current;
    if (!el || location.level !== 'courtyard') return;

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      // Vertical scroll glides FPP camera down the hall; horizontal deltaX / Shift+wheel pans left & right.
      const horizDelta =
        Math.abs(event.deltaX) > 0.1 ? event.deltaX : event.shiftKey ? event.deltaY : 0;
      const vertDelta = event.shiftKey && Math.abs(event.deltaX) <= 0.1 ? 0 : event.deltaY;

      if (Math.abs(vertDelta) > 0.1) {
        onDroneScrollDelta(vertDelta * 0.00085);
      }
      if (Math.abs(horizDelta) > 0.1) {
        onDroneHorizontalDelta(horizDelta * 0.00095);
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, [location.level, onDroneHorizontalDelta, onDroneScrollDelta]);

  if (location.level === 'courtyard') {
    return (
      <div
        ref={gestureSurfaceRef}
        data-palace-courtyard="true"
        data-palace-inner="courtyard"
        data-focused-door={focusedDoor?.actId ?? 'none'}
        className="fixed inset-0 z-10 touch-none select-none"
        onPointerDown={(e) => {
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
          const active = pointerDownRef.current;
          if (!active || active.pointerId !== e.pointerId) return;
          const totalMove = Math.hypot(e.clientX - active.startX, e.clientY - active.startY);
          active.movedPx = Math.max(active.movedPx, totalMove);

          const dx = active.lastX - e.clientX;
          const dy = active.lastY - e.clientY;
          active.lastX = e.clientX;
          active.lastY = e.clientY;

          if (active.movedPx >= 6) {
            if (Math.abs(dx) > 0.25) {
              const vw = Math.max(320, window.innerWidth || 390);
              onDroneHorizontalDelta((dx / vw) * 1.65);
            }
            if (Math.abs(dy) > 0.25) {
              const vh = Math.max(360, window.innerHeight || 800);
              onDroneScrollDelta((dy / vh) * 1.6);
            }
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
        {/* Minimal translucent top-center Urdu whisper pill (< 7% height) */}
        <div
          className="pointer-events-none fixed inset-x-0 flex justify-center px-16"
          style={{ top: 'max(0.75rem, calc(var(--safe-top) + 0.5rem))' }}
        >
          <div className="qasr-neumorph inline-flex max-h-[50px] max-w-full items-center gap-2 rounded-full border border-[#d4af37]/30 bg-[#040809]/70 px-3 py-0.5 backdrop-blur-md">
            <NastaleeqText
              as="p"
              goldGlow
              className="truncate text-center text-[#f5d684]"
              style={{ fontSize: 'clamp(0.72rem, 1.8vmin, 0.98rem)' }}
            >
              {focusedDoor
                ? `${focusedDoor.titleUrdu} — اندر جانے کو اوپر سوائپ کریں`
                : 'آگے بڑھنے کو اوپر سوائپ کریں • دائیں بائیں دیکھنے کو افقی سوائپ کریں'}
            </NastaleeqText>
            {focusedDoor && (
              <button
                type="button"
                data-unfocus-door="true"
                aria-label="Exit door focus"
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

        {/* Subtle 3px golden scroll-progress hairline indicator along right edge */}
        <div
          aria-hidden="true"
          data-scroll-hairline="true"
          className="pointer-events-none fixed right-2 top-1/2 z-10 h-24 w-[3px] -translate-y-1/2 overflow-hidden rounded-full bg-[#d4af37]/18"
        >
          <div className="h-1/3 w-full rounded-full bg-[#f5d684]/75" />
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
