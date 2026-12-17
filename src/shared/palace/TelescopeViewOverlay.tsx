'use client';

import { useRef } from 'react';
import {
  STARGAZING_GAZE_LOCK_DURATION_SEC,
  type StargazingHudSnapshot,
} from '@core/contracts/stargazing-room';
import { NastaleeqText } from '@shared/typography/NastaleeqText';

export interface TelescopeViewOverlayProps {
  readonly stargazingState: StargazingHudSnapshot | null;
  readonly onPanView: (deltaYawRad: number, deltaPitchRad: number) => void;
  readonly onSetZoom: (zoom: number) => void;
  readonly onExit: () => void;
}

/**
 * Interactive 3D Telescope Eyepiece View Mode overlay:
 * - Circular antique brass & velvet optical aperture vignette
 * - Precision crosshair reticle + 4.5s continuous gaze-lock golden resonance arc
 * - Touch/mouse fine sky panning & magnification control (`1.5x -> 6.0x`) + exit button
 */
export function TelescopeViewOverlay({
  stargazingState,
  onPanView,
  onSetZoom,
  onExit,
}: TelescopeViewOverlayProps) {
  const dragRef = useRef<{ pointerId: number; lastX: number; lastY: number } | null>(null);

  if (!stargazingState?.active || !stargazingState.telescopeActive) {
    return null;
  }

  const zoom = stargazingState.telescopeZoom;
  const progress01 = stargazingState.starDescended ? 1 : stargazingState.gazeProgress01;
  const ringRadius = 48;
  const ringCirc = 2 * Math.PI * ringRadius;
  const strokeDashoffset = ringCirc * (1 - Math.max(0, Math.min(1, progress01)));

  return (
    <div
      data-telescope-view="true"
      data-telescope-zoom={zoom.toFixed(2)}
      data-star-in-frame={String(stargazingState.isStarInFrame)}
      data-gaze-progress={progress01.toFixed(3)}
      data-star-descended={String(stargazingState.starDescended)}
      className="pointer-events-auto fixed inset-0 z-30 select-none touch-none overflow-hidden"
      onPointerDown={(e) => {
        e.stopPropagation();
        dragRef.current = {
          pointerId: e.pointerId,
          lastX: e.clientX,
          lastY: e.clientY,
        };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {}
      }}
      onPointerMove={(e) => {
        if (!dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
        e.stopPropagation();
        const dx = e.clientX - dragRef.current.lastX;
        const dy = e.clientY - dragRef.current.lastY;
        dragRef.current.lastX = e.clientX;
        dragRef.current.lastY = e.clientY;
        const sens = 0.0024 / Math.max(1, zoom * 0.55);
        // Dragging RIGHT (+dx) -> look right (-yaw); Dragging UP (-dy) -> tilt up (+pitch)
        onPanView(-dx * sens, -dy * sens);
      }}
      onPointerUp={(e) => {
        if (dragRef.current?.pointerId === e.pointerId) {
          dragRef.current = null;
        }
      }}
      onPointerCancel={(e) => {
        if (dragRef.current?.pointerId === e.pointerId) {
          dragRef.current = null;
        }
      }}
    >
      {/* Circular Velvet & Brass Eyepiece Aperture Mask */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at center, rgba(0,0,0,0) 40%, rgba(16,12,7,0.72) 56%, rgba(4,4,8,0.97) 68%)',
        }}
      />

      {/* Brass Optical Aperture Bezel Ring & Precision Crosshairs */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="relative h-[min(78vw,72vh)] w-[min(78vw,72vh)] rounded-full border-2 border-[#cfa24a]/65 shadow-[0_0_40px_rgba(212,175,55,0.22),inset_0_0_32px_rgba(0,0,0,0.65)]">
          {/* Fine vertical & horizontal crosshair hairlines */}
          <div className="absolute inset-x-0 top-1/2 h-[1px] -translate-y-1/2 bg-gradient-to-r from-transparent via-[#f3cf78]/35 to-transparent" />
          <div className="absolute inset-y-0 left-1/2 w-[1px] -translate-x-1/2 bg-gradient-to-b from-transparent via-[#f3cf78]/35 to-transparent" />

          {/* Central Golden Resonance Reticle Ring (0% -> 100% over 4.5s) */}
          <svg
            viewBox="0 0 120 120"
            className="absolute left-1/2 top-1/2 h-28 w-28 -translate-x-1/2 -translate-y-1/2"
          >
            <circle
              cx="60"
              cy="60"
              r={ringRadius}
              fill="none"
              stroke={stargazingState.isStarInFrame ? 'rgba(255, 224, 140, 0.28)' : 'rgba(255, 255, 255, 0.14)'}
              strokeWidth="1.5"
            />
            <circle
              cx="60"
              cy="60"
              r={ringRadius}
              fill="none"
              stroke={stargazingState.starDescended ? '#ffe599' : '#f4bf4f'}
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeDasharray={ringCirc}
              strokeDashoffset={strokeDashoffset}
              transform="rotate(-90 60 60)"
              style={{
                filter: progress01 > 0.01 ? 'drop-shadow(0 0 8px rgba(255,214,110,0.85))' : undefined,
              }}
            />
          </svg>
        </div>
      </div>

      {/* Top-Center Guided Urdu Cue inside Telescope (hides automatically once star descent completes) */}
      {!stargazingState.starDescended && (
        <div
          data-stargazing-cue="telescope"
          className="pointer-events-none fixed inset-x-0 flex justify-center px-16"
          style={{ top: 'max(0.75rem, calc(var(--safe-top) + 0.5rem))' }}
        >
          <div className="qasr-romantic-pill inline-flex max-h-[46px] items-center rounded-full border border-[#d4af37]/45 bg-[#0a0f1c]/82 px-4 py-1.5 backdrop-blur-md">
            <NastaleeqText as="span" goldGlow className="text-xs text-[#fce49c]">
              سب سے روشن ستارے کو فریم میں رکھیں
            </NastaleeqText>
          </div>
        </div>
      )}

      {/* Top Exit Eyepiece Button */}
      <button
        type="button"
        data-telescope-exit="true"
        aria-label="Exit telescope view"
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onExit();
        }}
        className="absolute right-4 top-4 flex h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-full border border-[#d4af37]/60 bg-[#0d101c]/88 px-3.5 text-sm font-semibold text-[#f8dd8c] shadow-lg backdrop-blur-md active:scale-95"
      >
        ✕
      </button>

      {/* Bottom Eyepiece Telemetry & Zoom Controls */}
      <div
        className="absolute inset-x-0 flex flex-col items-center gap-2.5 px-4"
        style={{ bottom: 'max(1rem, calc(var(--safe-bottom) + 0.65rem))' }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="qasr-romantic-pill flex items-center gap-2.5 rounded-full border border-[#d4af37]/45 bg-[#0a0f1c]/82 px-4 py-1.5 backdrop-blur-md">
          <NastaleeqText as="span" goldGlow className="text-xs text-[#fce49c]">
            {stargazingState.starDescended
              ? '۲۳ جنوری ۲۰۰۶ کا ستارہ زمین پر اُتر آیا'
              : stargazingState.isStarInFrame
                ? `ستارہ مرکز میں ہے — ${stargazingState.gazeElapsedSec.toFixed(1)} / ${STARGAZING_GAZE_LOCK_DURATION_SEC.toFixed(1)}s`
                : 'چمکتے ستارے کو ہدف دائرے میں لائیے'}
          </NastaleeqText>
        </div>

        <div className="flex items-center gap-3 rounded-full border border-[#d4af37]/45 bg-[#0a0f1c]/85 px-4 py-1.5 backdrop-blur-md">
          <button
            type="button"
            data-telescope-zoom-out="true"
            aria-label="Zoom out telescope"
            onClick={(e) => {
              e.stopPropagation();
              onSetZoom(Math.max(1.5, Number((zoom - 0.5).toFixed(2))));
            }}
            className="flex h-[34px] w-[34px] cursor-pointer items-center justify-center rounded-full border border-[#d4af37]/45 text-base font-bold text-[#f8dd8c] active:scale-95"
          >
            −
          </button>
          <span className="min-w-[46px] text-center text-xs font-semibold text-[#f7e7b4]">
            {zoom.toFixed(1)}×
          </span>
          <button
            type="button"
            data-telescope-zoom-in="true"
            aria-label="Zoom in telescope"
            onClick={(e) => {
              e.stopPropagation();
              onSetZoom(Math.min(6.0, Number((zoom + 0.5).toFixed(2))));
            }}
            className="flex h-[34px] w-[34px] cursor-pointer items-center justify-center rounded-full border border-[#d4af37]/45 text-base font-bold text-[#f8dd8c] active:scale-95"
          >
            +
          </button>
        </div>
      </div>
    </div>
  );
}
