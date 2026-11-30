'use client';

import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { GestureEvent, HapticPattern, PressHoldState } from '@core/contracts/input';
import { createGestureRecognizer } from '@engine/input/gesture-recognizer';
import { triggerHaptic } from '@engine/input/haptics';
import { NastaleeqText } from '@shared/typography/NastaleeqText';

export interface HolographicSealTriggerProps {
  readonly reducedMotion: boolean;
  readonly is3DReady?: boolean;
  readonly trackRef?: MutableRefObject<HTMLDivElement | null>;
  readonly onUnlockStart?: () => void;
  readonly onChargeStep?: (progress: number) => void;
  readonly onChargeSync?: (progress: number, engaged: boolean) => void;
  readonly onChargeAudioSync?: (progress: number) => void;
  readonly onMilestonePulse?: (milestoneIndex: number) => void;
  readonly onSurge?: () => void;
  readonly onUnlockSequenceStart?: () => boolean;
  readonly onUnlockComplete: () => void;
}

const HOLD_DURATION_MS = 850;
const ROLLBACK_DURATION_MS = 420;
const RING_RADIUS = 104;
const RING_CIRCUMFERENCE = Number((2 * Math.PI * RING_RADIUS).toFixed(3));
const UNLOCK_TRANSITION_MS = 420;

const MILESTONE_HAPTICS: readonly HapticPattern[] = [
  'seal-milestone-1',
  'seal-milestone-2',
  'seal-milestone-3',
  'seal-milestone-4',
];

const DEGREE_TICKS = Array.from({ length: 36 }, (_, index) => {
  const angleRad = ((index * 10) * Math.PI) / 180;
  const isMajor = index % 3 === 0;
  const rInner = isMajor ? 88 : 93;
  const rOuter = 99;
  return {
    x1: Number((120 + Math.cos(angleRad) * rInner).toFixed(2)),
    y1: Number((120 + Math.sin(angleRad) * rInner).toFixed(2)),
    x2: Number((120 + Math.cos(angleRad) * rOuter).toFixed(2)),
    y2: Number((120 + Math.sin(angleRad) * rOuter).toFixed(2)),
    major: isMajor,
  };
});

/**
 * Interactive astrolabe gold seal reading "رُخسار" with zero-rerender 60fps charge/rollback
 * physics, 20%/40%/60%/80% haptic+harmonic milestones, and pointer/touch/keyboard hold parity.
 */
export function HolographicSealTrigger({
  reducedMotion,
  is3DReady = false,
  trackRef,
  onUnlockStart,
  onChargeStep,
  onChargeSync,
  onChargeAudioSync,
  onMilestonePulse,
  onSurge,
  onUnlockSequenceStart,
  onUnlockComplete,
}: HolographicSealTriggerProps) {
  const sealRef = useRef<HTMLDivElement | null>(null);
  const progressArcRef = useRef<SVGCircleElement | null>(null);
  const haloRef = useRef<HTMLDivElement | null>(null);

  const visualChargeRef = useRef<number>(0);
  const lastMilestoneRef = useRef<number>(0);
  const completedRef = useRef<boolean>(false);
  const unlockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const decayRafRef = useRef<number>(0);
  const keyHoldRafRef = useRef<number>(0);
  const keyHoldingRef = useRef<boolean>(false);

  const onUnlockStartRef = useRef(onUnlockStart);
  const onChargeStepRef = useRef(onChargeStep);
  const onChargeSyncRef = useRef(onChargeSync);
  const onChargeAudioSyncRef = useRef(onChargeAudioSync);
  const onMilestonePulseRef = useRef(onMilestonePulse);
  const onSurgeRef = useRef(onSurge);
  const onUnlockSequenceStartRef = useRef(onUnlockSequenceStart);
  const onUnlockCompleteRef = useRef(onUnlockComplete);
  const reducedMotionRef = useRef(reducedMotion);
  const is3DReadyRef = useRef(is3DReady);

  const [holdPhase, setHoldPhase] = useState<PressHoldState['phase']>('idle');
  const [isExpandingUnlock, setIsExpandingUnlock] = useState<boolean>(false);

  useEffect(() => {
    onUnlockStartRef.current = onUnlockStart;
    onChargeStepRef.current = onChargeStep;
    onChargeSyncRef.current = onChargeSync;
    onChargeAudioSyncRef.current = onChargeAudioSync;
    onMilestonePulseRef.current = onMilestonePulse;
    onSurgeRef.current = onSurge;
    onUnlockSequenceStartRef.current = onUnlockSequenceStart;
    onUnlockCompleteRef.current = onUnlockComplete;
    reducedMotionRef.current = reducedMotion;
    is3DReadyRef.current = is3DReady;
  }, [
    onUnlockStart,
    onChargeStep,
    onChargeSync,
    onChargeAudioSync,
    onMilestonePulse,
    onSurge,
    onUnlockSequenceStart,
    onUnlockComplete,
    reducedMotion,
    is3DReady,
  ]);

  const stopDecayRaf = () => {
    if (decayRafRef.current !== 0 && typeof window !== 'undefined') {
      window.cancelAnimationFrame(decayRafRef.current);
      decayRafRef.current = 0;
    }
  };

  const stopKeyHoldRaf = () => {
    if (keyHoldRafRef.current !== 0 && typeof window !== 'undefined') {
      window.cancelAnimationFrame(keyHoldRafRef.current);
      keyHoldRafRef.current = 0;
    }
  };

  const applyVisualCharge = (value: number, engaged: boolean) => {
    const clamped = Math.max(0, Math.min(1, value));
    visualChargeRef.current = clamped;
    onChargeSyncRef.current?.(clamped, engaged);
    onChargeAudioSyncRef.current?.(completedRef.current ? 0 : clamped);

    if (sealRef.current) {
      sealRef.current.setAttribute('data-seal-progress', clamped.toFixed(3));
      sealRef.current.style.transform = completedRef.current
        ? 'scale(1.14)'
        : engaged
          ? `scale(${(1 + clamped * 0.04).toFixed(4)})`
          : 'scale(1)';
    }

    if (progressArcRef.current) {
      const dashOffset = RING_CIRCUMFERENCE * (1 - clamped);
      progressArcRef.current.style.strokeDashoffset = dashOffset.toFixed(3);
    }

    if (haloRef.current && !is3DReadyRef.current) {
      haloRef.current.style.opacity = String(Math.min(0.95, 0.28 + clamped * 0.62));
      haloRef.current.style.transform = `scale(${(1 + clamped * 0.08).toFixed(4)})`;
    }
  };

  const processChargeMilestones = (progress: number) => {
    const milestone = Math.min(4, Math.floor(progress * 5));
    if (milestone > lastMilestoneRef.current && milestone >= 1) {
      lastMilestoneRef.current = milestone;
      const hapticPattern = MILESTONE_HAPTICS[milestone - 1] ?? 'seal-charge';
      triggerHaptic(hapticPattern, { reducedMotion: reducedMotionRef.current });
      onChargeStepRef.current?.(progress);
      onMilestonePulseRef.current?.(milestone);
    }
  };

  const finalizeUnlock = () => {
    if (completedRef.current) {
      return;
    }
    stopDecayRaf();
    stopKeyHoldRaf();
    keyHoldingRef.current = false;
    completedRef.current = true;
    applyVisualCharge(1, true);
    setHoldPhase('completed');
    setIsExpandingUnlock(true);
    onChargeAudioSyncRef.current?.(0);
    triggerHaptic('door-unlock', { reducedMotion: reducedMotionRef.current });

    const handledBy3DFlyThrough =
      is3DReadyRef.current && (onUnlockSequenceStartRef.current?.() ?? false);
    if (!handledBy3DFlyThrough) {
      onSurgeRef.current?.();
    }

    // Safety completion timer ensures courtyard entry even if WebGL pauses mid-flight or fallback 2D is active.
    const fallbackDelayMs = handledBy3DFlyThrough
      ? reducedMotionRef.current
        ? 1200
        : 3200
      : UNLOCK_TRANSITION_MS;
    unlockTimerRef.current = setTimeout(() => {
      onUnlockCompleteRef.current();
    }, fallbackDelayMs);
  };

  const startDischargeRollback = () => {
    if (completedRef.current) {
      return;
    }
    stopDecayRaf();
    const startVal = visualChargeRef.current;
    lastMilestoneRef.current = 0;

    if (startVal <= 0.001 || typeof window === 'undefined') {
      applyVisualCharge(0, false);
      setHoldPhase('idle');
      return;
    }

    triggerHaptic('seal-release', { reducedMotion: reducedMotionRef.current });
    const startedAt = performance.now();

    const stepDecay = (now: number) => {
      decayRafRef.current = 0;
      if (completedRef.current) {
        return;
      }
      const t = Math.min(1, (now - startedAt) / ROLLBACK_DURATION_MS);
      // easeOutCubic smooth deceleration back to zero
      const easedRemaining = Math.pow(1 - t, 3);
      const nextVal = startVal * easedRemaining;
      applyVisualCharge(nextVal, false);

      if (t < 1 && nextVal > 0.002) {
        decayRafRef.current = window.requestAnimationFrame(stepDecay);
      } else {
        applyVisualCharge(0, false);
        setHoldPhase('idle');
      }
    };

    decayRafRef.current = window.requestAnimationFrame(stepDecay);
  };

  useEffect(() => {
    const el = sealRef.current;
    if (!el) {
      return;
    }

    const recognizer = createGestureRecognizer(el, {
      holdDurationMs: HOLD_DURATION_MS,
      holdSlopPx: 22,
      moveTolerancePx: 22,
    });

    const unsubscribe = recognizer.subscribe((event: GestureEvent) => {
      if (completedRef.current || event.type !== 'press-hold') {
        return;
      }

      const { phase, progress: nextProgress } = event.state;

      if (phase === 'charging' && nextProgress === 0) {
        stopDecayRaf();
        lastMilestoneRef.current = 0;
        setHoldPhase('charging');
        applyVisualCharge(0, true);
        onUnlockStartRef.current?.();
        triggerHaptic('seal-ignition', { reducedMotion: reducedMotionRef.current });
        return;
      }

      if (phase === 'charging') {
        applyVisualCharge(nextProgress, true);
        processChargeMilestones(nextProgress);
        return;
      }

      if (phase === 'completed') {
        finalizeUnlock();
        return;
      }

      if (phase === 'cancelled' || phase === 'idle') {
        setHoldPhase('cancelled');
        startDischargeRollback();
      }
    });

    return () => {
      if (unlockTimerRef.current !== null) {
        clearTimeout(unlockTimerRef.current);
      }
      stopDecayRaf();
      stopKeyHoldRaf();
      unsubscribe();
      recognizer.dispose();
    };
    // Handler hooks use stable refs cleanly without recreating recognizer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.key !== 'Enter' && e.key !== ' ') || e.repeat || completedRef.current) {
      return;
    }
    e.preventDefault();
    if (keyHoldingRef.current) {
      return;
    }
    keyHoldingRef.current = true;
    stopDecayRaf();
    stopKeyHoldRaf();
    lastMilestoneRef.current = 0;
    setHoldPhase('charging');
    applyVisualCharge(0, true);
    onUnlockStartRef.current?.();
    triggerHaptic('seal-ignition', { reducedMotion: reducedMotionRef.current });

    const startedAt = performance.now();
    const tickKeyHold = (now: number) => {
      keyHoldRafRef.current = 0;
      if (!keyHoldingRef.current || completedRef.current) {
        return;
      }
      const nextProgress = Math.min(1, (now - startedAt) / HOLD_DURATION_MS);
      if (nextProgress >= 1) {
        finalizeUnlock();
        return;
      }
      applyVisualCharge(nextProgress, true);
      processChargeMilestones(nextProgress);
      keyHoldRafRef.current = window.requestAnimationFrame(tickKeyHold);
    };
    keyHoldRafRef.current = window.requestAnimationFrame(tickKeyHold);
  };

  const handleKeyUp = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.key !== 'Enter' && e.key !== ' ') || !keyHoldingRef.current) {
      return;
    }
    keyHoldingRef.current = false;
    stopKeyHoldRaf();
    if (!completedRef.current) {
      setHoldPhase('cancelled');
      startDischargeRollback();
    }
  };

  return (
    <div
      ref={trackRef}
      data-seal-track="true"
      className="flex flex-col items-center justify-center gap-2 select-none"
      style={{
        willChange: 'transform, opacity',
        opacity: isExpandingUnlock ? 0 : 1,
        pointerEvents: isExpandingUnlock ? 'none' : 'auto',
        transition: 'opacity 280ms ease-out',
      }}
    >
      <div
        ref={sealRef}
        role="button"
        tabIndex={0}
        aria-label="Hold to unlock Rukhsar palace gate"
        data-seal-trigger="true"
        data-seal-phase={holdPhase}
        data-seal-progress="0.000"
        onPointerEnter={() => {
          if (!completedRef.current && holdPhase === 'idle') {
            onChargeSyncRef.current?.(visualChargeRef.current, true);
          }
        }}
        onPointerLeave={() => {
          if (!completedRef.current && holdPhase === 'idle') {
            onChargeSyncRef.current?.(visualChargeRef.current, false);
          }
        }}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        onBlur={() => {
          if (keyHoldingRef.current && !completedRef.current) {
            keyHoldingRef.current = false;
            stopKeyHoldRaf();
            setHoldPhase('cancelled');
            startDischargeRollback();
          }
        }}
        className="relative flex cursor-pointer touch-none select-none items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#f5d684]"
        style={{
          width: 'clamp(156px, 38vmin, 290px)',
          height: 'clamp(156px, 38vmin, 290px)',
          transform: isExpandingUnlock ? 'scale(1.14)' : 'scale(1)',
          opacity: isExpandingUnlock ? 0.15 : 1,
          transition: 'opacity 420ms ease-out',
        }}
      >
        {/* Ambient golden volumetric halo (crossfades out when 3D shader aura is active) */}
        <div
          ref={haloRef}
          aria-hidden="true"
          className="pointer-events-none absolute -inset-4 rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(245, 214, 132, 0.42) 0%, rgba(14, 42, 49, 0.28) 46%, rgba(4, 8, 9, 0) 74%)',
            opacity: is3DReady ? 0 : 0.28,
            transform: isExpandingUnlock ? 'scale(1.24)' : 'scale(1)',
            transition: 'opacity 450ms ease-out',
          }}
        />

        {/* Astrolabe rings + live press-and-hold arc (crossfades out once 3D astrolabe takes over) */}
        <svg
          aria-hidden="true"
          viewBox="0 0 240 240"
          className="pointer-events-none absolute inset-0 h-full w-full"
          style={{
            opacity: is3DReady ? 0 : 1,
            transition: 'opacity 450ms ease',
          }}
        >
          <defs>
            <linearGradient id="qasr-seal-gold-grad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#f5d684" />
              <stop offset="50%" stopColor="#d4af37" />
              <stop offset="100%" stopColor="#8c6a1c" />
            </linearGradient>
          </defs>

          {/* Outer degree dial */}
          <g
            className="origin-center qasr-seal-ring-cw"
            style={{
              transformBox: 'fill-box',
              animationDuration: holdPhase === 'charging' ? '9s' : '46s',
            }}
          >
            <circle
              cx="120"
              cy="120"
              r="112"
              fill="none"
              stroke="url(#qasr-seal-gold-grad)"
              strokeOpacity="0.34"
              strokeWidth="0.9"
            />
            {DEGREE_TICKS.map((tick, idx) => (
              <line
                key={idx}
                x1={tick.x1}
                y1={tick.y1}
                x2={tick.x2}
                y2={tick.y2}
                stroke="url(#qasr-seal-gold-grad)"
                strokeOpacity={tick.major ? '0.72' : '0.32'}
                strokeWidth={tick.major ? '1.35' : '0.75'}
              />
            ))}
          </g>

          {/* Middle Rub-el-Hizb 8-pointed star geometry */}
          <g
            className="origin-center qasr-seal-ring-ccw"
            style={{
              transformBox: 'fill-box',
              animationDuration: holdPhase === 'charging' ? '7s' : '34s',
            }}
          >
            <rect
              x="56"
              y="56"
              width="128"
              height="128"
              fill="none"
              stroke="url(#qasr-seal-gold-grad)"
              strokeOpacity="0.44"
              strokeWidth="1"
            />
            <rect
              x="56"
              y="56"
              width="128"
              height="128"
              transform="rotate(45 120 120)"
              fill="none"
              stroke="#5fa8a3"
              strokeOpacity="0.45"
              strokeWidth="1"
            />
            <circle
              cx="120"
              cy="120"
              r="76"
              fill="none"
              stroke="url(#qasr-seal-gold-grad)"
              strokeOpacity="0.52"
              strokeWidth="1.1"
              strokeDasharray="4 6"
            />
          </g>

          {/* Dynamic radial press-and-hold unlock ring */}
          <circle
            cx="120"
            cy="120"
            r={RING_RADIUS}
            fill="none"
            stroke="rgba(212, 175, 55, 0.16)"
            strokeWidth="3.5"
          />
          <circle
            ref={progressArcRef}
            cx="120"
            cy="120"
            r={RING_RADIUS}
            fill="none"
            stroke="#f5d684"
            strokeWidth="3.8"
            strokeLinecap="round"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={RING_CIRCUMFERENCE}
            transform="rotate(-90 120 120)"
            style={{
              filter: 'drop-shadow(0 0 6px rgba(245, 214, 132, 0.65))',
            }}
          />
        </svg>

        {/* Recessed obsidian-emerald center medallion (semantic a11y + 0ms instant paint before 3D) */}
        <div
          className="relative flex h-[60%] w-[60%] items-center justify-center rounded-full px-2"
          style={{
            background: is3DReady
              ? 'transparent'
              : 'radial-gradient(circle at 50% 34%, rgba(22, 62, 71, 0.94), rgba(8, 24, 28, 0.96) 58%, rgba(4, 8, 9, 0.99) 100%)',
            border: is3DReady ? 'none' : '1px solid rgba(212, 175, 55, 0.28)',
            boxShadow: is3DReady
              ? 'none'
              : holdPhase === 'charging'
                ? 'inset 0 0 26px rgba(245, 214, 132, 0.28), 0 0 28px rgba(245, 214, 132, 0.28)'
                : 'inset 0 1px 0 rgba(245, 214, 132, 0.14), 0 16px 36px rgba(2, 6, 8, 0.72)',
            transition: 'opacity 450ms ease, background 450ms ease',
          }}
        >
          <NastaleeqText
            as="span"
            goldGlow
            className="text-center font-bold tracking-normal text-[#f5d684]"
            style={{
              fontSize: 'clamp(1.75rem, 5.8vmin, 3.6rem)',
              opacity: is3DReady ? 0.01 : 1,
              transition: 'opacity 450ms ease',
            }}
          >
            رُخسار
          </NastaleeqText>
        </div>
      </div>

      {/* Whisper prompt beneath seal */}
      <div
        className={
          holdPhase === 'charging' || isExpandingUnlock
            ? 'pointer-events-none opacity-20 transition-opacity duration-200'
            : 'qasr-whisper-pulse pointer-events-none transition-opacity duration-300'
        }
      >
        <NastaleeqText
          as="p"
          className="text-center text-[#d4af37]/90"
          style={{ fontSize: 'clamp(0.85rem, 1.85vmin, 1.2rem)' }}
        >
          داخلے کے لیے مہر کو تھامے رکھیں
        </NastaleeqText>
      </div>
    </div>
  );
}
