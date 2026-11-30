import type { HapticPattern } from '@core/contracts/input';

const HAPTIC_PATTERNS: Record<HapticPattern, number | number[]> = {
  tick: 8,
  'seal-charge': [6, 20, 10],
  'seal-ignition': [12],
  'seal-milestone-1': [10, 28, 14],
  'seal-milestone-2': [14, 22, 20],
  'seal-milestone-3': [18, 16, 26],
  'seal-milestone-4': [22, 12, 34],
  'seal-release': [8],
  'door-unlock': [35, 28, 55, 24, 85],
  'chamber-complete': [20, 40, 20, 40, 35],
};

const PATTERN_MIN_INTERVAL_MS: Record<HapticPattern, number> = {
  tick: 40,
  'seal-charge': 70,
  'seal-ignition': 60,
  'seal-milestone-1': 70,
  'seal-milestone-2': 70,
  'seal-milestone-3': 70,
  'seal-milestone-4': 70,
  'seal-release': 60,
  'door-unlock': 150,
  'chamber-complete': 250,
};

const lastFiredByPattern = new Map<HapticPattern, number>();

export interface TriggerHapticOptions {
  readonly reducedMotion?: boolean;
  readonly nowMs?: number;
}

function isReducedMotionPreferred(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function isHapticsSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

export function triggerHaptic(
  pattern: HapticPattern,
  options?: TriggerHapticOptions
): boolean {
  if (options?.reducedMotion || isReducedMotionPreferred()) {
    return false;
  }

  if (!isHapticsSupported()) {
    return false;
  }

  const now = options?.nowMs ?? Date.now();
  const minInterval = PATTERN_MIN_INTERVAL_MS[pattern];
  const lastFired = lastFiredByPattern.get(pattern) ?? 0;

  if (now - lastFired < minInterval) {
    return false;
  }

  lastFiredByPattern.set(pattern, now);

  try {
    return Boolean(navigator.vibrate(HAPTIC_PATTERNS[pattern]));
  } catch {
    return false;
  }
}

export function resetHapticThrottle(): void {
  lastFiredByPattern.clear();
}
