'use client';

import { useCallback, useMemo, useRef, type MutableRefObject } from 'react';
import type { CameraPose, DepthLayerSpec, StageMetrics } from '@core/contracts/spatial';
import type { SealProjectedOffset } from '@core/contracts/three-stage';
import { projectDepthLayers } from '@core/spatial/camera-math';
import { NastaleeqText } from '@shared/typography/NastaleeqText';
import { HolographicSealTrigger } from './HolographicSealTrigger';
import type { SealChargeBridge } from './SadarDarwaza3DHost';

export interface SadarDarwazaShellProps {
  readonly is3DReady: boolean;
  readonly isExitingToGate?: boolean;
  readonly cameraPose: CameraPose;
  readonly stageMetrics: StageMetrics;
  readonly reducedMotion: boolean;
  readonly sealBridgeRef: MutableRefObject<SealChargeBridge | null>;
  readonly sealTrackRef: MutableRefObject<HTMLDivElement | null>;
  readonly onUnlockStart: () => void;
  readonly onChargeStep: (progress: number) => void;
  readonly onChargeAudioSync?: (progress: number) => void;
  readonly onUnlockSequenceStart?: () => void;
  readonly onUnlockComplete: () => void;
}

const SADAR_DEPTH_LAYERS: readonly DepthLayerSpec[] = [
  { id: 'sky-backdrop', depthFactor: 0.14, maxParallaxPx: 14, focalPlaneZ: 0 },
  { id: 'palace-arch', depthFactor: 0.48, maxParallaxPx: 20, focalPlaneZ: 0.5 },
  { id: 'foreground-portal', depthFactor: 0.9, maxParallaxPx: 26, focalPlaneZ: 1 },
];

const STARFIELD = Array.from({ length: 42 }, (_, idx) => {
  const x = Number(((idx * 37.618 + 13) % 100).toFixed(2));
  const y = Number(((idx * 23.417 + 7) % 56).toFixed(2));
  const r = idx % 7 === 0 ? 1.4 : idx % 3 === 0 ? 0.95 : 0.55;
  const opacity = idx % 5 === 0 ? 0.78 : 0.36;
  return { x, y, r, opacity };
});

/**
 * Exterior Sadar Darwaza gatehouse architectural overlay (0ms instant 2D SVG silhouette
 * that crossfades cleanly out when the persistent 3D UnifiedPalaceStage is ready) plus the
 * centered interactive "رُخسار" HolographicSealTrigger. Zero whiteout flashes on entry.
 */
export function SadarDarwazaShell({
  is3DReady,
  isExitingToGate = false,
  cameraPose,
  stageMetrics,
  reducedMotion,
  sealBridgeRef,
  sealTrackRef,
  onUnlockStart,
  onChargeStep,
  onChargeAudioSync,
  onUnlockSequenceStart,
  onUnlockComplete,
}: SadarDarwazaShellProps) {
  const headerRef = useRef<HTMLElement | null>(null);
  const unlockDispatchedRef = useRef<boolean>(false);

  const handleSealChargeSync = useCallback(
    (progress: number, engaged: boolean) => {
      sealBridgeRef.current?.setCharge(progress, engaged);
    },
    [sealBridgeRef]
  );

  const handleSealMilestonePulse = useCallback(
    (milestoneIndex: number) => {
      sealBridgeRef.current?.triggerMilestonePulse(milestoneIndex);
    },
    [sealBridgeRef]
  );

  const handleSealSurge = useCallback(() => {
    sealBridgeRef.current?.triggerSurge();
  }, [sealBridgeRef]);

  const handleSafeUnlockComplete = useCallback(() => {
    if (unlockDispatchedRef.current) {
      return;
    }
    unlockDispatchedRef.current = true;
    onUnlockComplete();
  }, [onUnlockComplete]);

  const handleUnlockSequenceStart = useCallback((): boolean => {
    onUnlockSequenceStart?.();
    unlockDispatchedRef.current = false;
    if (headerRef.current) {
      headerRef.current.style.opacity = '0';
      headerRef.current.style.transition = 'opacity 380ms ease-out';
    }
    const bridge = sealBridgeRef.current;
    if (!bridge) {
      return false;
    }
    return bridge.startFlyThrough({
      reducedMotion,
      onThresholdCrossed: handleSafeUnlockComplete,
    });
  }, [handleSafeUnlockComplete, onUnlockSequenceStart, reducedMotion, sealBridgeRef]);

  const layers = useMemo(
    () => projectDepthLayers(cameraPose, SADAR_DEPTH_LAYERS, stageMetrics),
    [cameraPose, stageMetrics]
  );

  const skyTransform = layers[0]?.cssTransform ?? 'translate3d(0px, 0px, 0)';
  const archTransform = layers[1]?.cssTransform ?? 'translate3d(0px, 0px, 0)';
  const portalTransform = layers[2]?.cssTransform ?? 'translate3d(0px, 0px, 0)';

  return (
    <section
      data-sadar-darwaza="true"
      data-three-crossfaded={String(is3DReady)}
      className="relative z-10 h-full w-full overflow-hidden select-none"
      style={{
        background: is3DReady
          ? 'transparent'
          : 'radial-gradient(ellipse 120% 85% at 50% 24%, var(--atmo-bg-surface) 0%, var(--qasr-emerald-deep) 44%, var(--atmo-bg-void) 100%)',
      }}
    >
      {/* Layer 1: Instant-paint nocturnal sky & starfield silhouette (hides once 3D is ready) */}
      <div
        aria-hidden="true"
        data-depth-layer="sky-backdrop"
        className="pointer-events-none absolute -inset-4"
        style={{
          transform: skyTransform,
          opacity: is3DReady ? 0 : 1,
          transition: 'opacity 550ms ease-out',
        }}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full">
          <defs>
            <radialGradient id="qasr-milkyway-sheen" cx="50%" cy="28%" r="54%">
              <stop offset="0%" stopColor="#5fa8a3" stopOpacity="0.16" />
              <stop offset="55%" stopColor="#0e2a31" stopOpacity="0.08" />
              <stop offset="100%" stopColor="#040809" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect x="0" y="0" width="100" height="100" fill="url(#qasr-milkyway-sheen)" />
          {STARFIELD.map((star, idx) => (
            <circle
              key={idx}
              cx={star.x}
              cy={star.y}
              r={star.r * 0.16}
              fill={idx % 6 === 0 ? '#f5d684' : '#f4efe4'}
              fillOpacity={star.opacity}
            />
          ))}
        </svg>
      </div>

      {/* Layer 2: Architectural Pointed Mihrab Silhouette Fallback (0ms initial paint only) */}
      <div
        aria-hidden="true"
        data-depth-layer="palace-arch"
        className="pointer-events-none absolute -inset-5 flex items-center justify-center"
        style={{
          transform: archTransform,
          opacity: is3DReady ? 0 : 1,
          transition: 'opacity 550ms ease-out',
        }}
      >
        <svg viewBox="0 0 1200 900" preserveAspectRatio="xMidYMid slice" className="h-full w-full">
          <defs>
            <linearGradient id="qasr-stone-marble" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#163e47" stopOpacity="0.92" />
              <stop offset="45%" stopColor="#0e2a31" stopOpacity="0.96" />
              <stop offset="100%" stopColor="#040809" stopOpacity="1" />
            </linearGradient>
            <linearGradient id="qasr-door-obsidian" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#0b1f24" />
              <stop offset="50%" stopColor="#061215" />
              <stop offset="100%" stopColor="#030708" />
            </linearGradient>
            <linearGradient id="qasr-gold-trim" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#8c6a1c" stopOpacity="0.2" />
              <stop offset="50%" stopColor="#f5d684" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#8c6a1c" stopOpacity="0.2" />
            </linearGradient>
            <linearGradient id="qasr-floor-mirror" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#0e2a31" stopOpacity="0.72" />
              <stop offset="100%" stopColor="#040809" stopOpacity="0.98" />
            </linearGradient>
          </defs>

          <rect x="276" y="185" width="48" height="555" rx="6" fill="url(#qasr-stone-marble)" />
          <polygon points="300,120 272,185 328,185" fill="#163e47" stroke="#d4af37" strokeOpacity="0.5" strokeWidth="1.5" />
          <line x1="300" y1="92" x2="300" y2="120" stroke="#f5d684" strokeWidth="2" />
          <circle cx="300" cy="90" r="4" fill="#f5d684" />

          <rect x="876" y="185" width="48" height="555" rx="6" fill="url(#qasr-stone-marble)" />
          <polygon points="900,120 872,185 928,185" fill="#163e47" stroke="#d4af37" strokeOpacity="0.5" strokeWidth="1.5" />
          <line x1="900" y1="92" x2="900" y2="120" stroke="#f5d684" strokeWidth="2" />
          <circle cx="900" cy="90" r="4" fill="#f5d684" />

          <path
            d="M324,740 L324,350 Q324,180 600,115 Q876,180 876,350 L876,740 Z"
            fill="url(#qasr-stone-marble)"
            stroke="url(#qasr-gold-trim)"
            strokeWidth="2.5"
          />

          <path
            d="M388,740 L388,370 Q388,236 600,178 Q812,236 812,370 L812,740 Z"
            fill="url(#qasr-door-obsidian)"
            stroke="#d4af37"
            strokeOpacity="0.52"
            strokeWidth="2"
          />

          <line x1="600" y1="184" x2="600" y2="736" stroke="#d4af37" strokeOpacity="0.4" strokeWidth="1.5" />
          <rect x="0" y="738" width="1200" height="162" fill="url(#qasr-floor-mirror)" />
        </svg>
      </div>

      {/* Layer 3: Foreground Header & Centered Holographic Gold Seal Trigger */}
      <div
        data-depth-layer="foreground-portal"
        className="relative z-10 flex h-full w-full flex-col items-center justify-between px-4"
        style={{
          transform: portalTransform,
          paddingTop: 'max(1.25rem, calc(var(--safe-top) + 1rem))',
          paddingBottom: 'max(1.25rem, calc(var(--safe-bottom) + 1rem))',
          opacity: isExitingToGate ? 0 : 1,
          pointerEvents: isExitingToGate ? 'none' : 'auto',
          transition: 'opacity 300ms ease-out',
        }}
      >
        <header ref={headerRef} className="pointer-events-none flex flex-col items-center text-center">
          <NastaleeqText
            as="h1"
            goldGlow
            className="font-bold text-[#f4efe4]/95"
            style={{ fontSize: 'clamp(1.25rem, 2.8vmin, 2.1rem)' }}
          >
            قصرِ کائنات
          </NastaleeqText>
          <span
            className="text-[11px] uppercase tracking-[0.28em] text-[#95aeb2]/85 sm:text-xs"
            style={{ marginTop: '-0.2rem' }}
          >
            Sadar Darwaza
          </span>
        </header>

        <div className="my-auto flex items-center justify-center pb-3">
          <HolographicSealTrigger
            reducedMotion={reducedMotion}
            is3DReady={is3DReady}
            trackRef={sealTrackRef}
            onUnlockStart={onUnlockStart}
            onChargeStep={onChargeStep}
            onChargeSync={handleSealChargeSync}
            onChargeAudioSync={onChargeAudioSync}
            onMilestonePulse={handleSealMilestonePulse}
            onSurge={handleSealSurge}
            onUnlockSequenceStart={handleUnlockSequenceStart}
            onUnlockComplete={handleSafeUnlockComplete}
          />
        </div>

        <div aria-hidden="true" className="h-2" />
      </div>
    </section>
  );
}

export function applySealScreenOffsetToTrack(
  trackEl: HTMLDivElement | null,
  offset: SealProjectedOffset
): void {
  if (!trackEl) return;
  trackEl.style.transform = `translate3d(${offset.offsetX.toFixed(2)}px, ${offset.offsetY.toFixed(2)}px, 0)`;
  trackEl.setAttribute('data-seal-offset-x', String(offset.offsetX));
  trackEl.setAttribute('data-seal-offset-y', String(offset.offsetY));
}
