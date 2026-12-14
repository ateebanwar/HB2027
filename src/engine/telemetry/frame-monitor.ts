import type {
  PerformanceTier,
  QualityBudget,
  QualityBudgetTier,
} from '@core/contracts/chamber';
import { coreEventBus } from '@core/events/bus';

const SAMPLE_WINDOW = 60;
const NOTIFY_INTERVAL_MS = 1000;
const MAX_CLAMPED_SAMPLE_DT_MS = 200;

export interface FrameMonitorOptions {
  readonly initialPerformanceTier?: PerformanceTier;
  readonly emitBusEvents?: boolean;
}

export interface FrameMonitor {
  start(): void;
  stop(): void;
  recordFrameDelta(dtMs: number): QualityBudget;
  getBudget(): QualityBudget;
  subscribe(listener: (budget: QualityBudget) => void): () => void;
  readonly isRunning: boolean;
}

function tierToParams(tier: QualityBudgetTier): Pick<
  QualityBudget,
  'tier' | 'resolutionScale' | 'particleMultiplier'
> {
  switch (tier) {
    case 'ultra':
      return { tier: 'ultra', resolutionScale: 1, particleMultiplier: 1 };
    case 'balanced':
      return { tier: 'balanced', resolutionScale: 0.85, particleMultiplier: 0.65 };
    case 'performance':
      return { tier: 'performance', resolutionScale: 0.7, particleMultiplier: 0.35 };
  }
}

function initialTierFromDevice(tier?: PerformanceTier): QualityBudgetTier {
  if (tier === 'minimal') return 'balanced';
  return 'ultra';
}

export function createFrameMonitor(options?: FrameMonitorOptions): FrameMonitor {
  const deltas = new Float64Array(SAMPLE_WINDOW);
  const listeners = new Set<(budget: QualityBudget) => void>();

  let writeIndex = 0;
  let sampleCount = 0;
  let deltaSum = 0;
  let currentTier: QualityBudgetTier = initialTierFromDevice(options?.initialPerformanceTier);
  let lowStreak = 0;
  let highStreak = 0;
  let pausedByVisibility = false;
  let running = false;
  let lastNotifyTimestamp = 0;
  let lastNotifiedFps = 60;
  let lastNotifiedPaused = false;

  let currentBudget: QualityBudget = {
    ...tierToParams(currentTier),
    averageFps: 60,
    jitterMs: 0,
    isPausedByVisibility: false,
  };

  function emitBudget(next: QualityBudget): void {
    currentBudget = next;
    for (const listener of listeners) {
      listener(next);
    }
    if (options?.emitBusEvents !== false) {
      coreEventBus.emit('telemetry:frame-budget', next);
    }
  }

  function evaluateTier(avgFps: number, jitterMs: number): QualityBudgetTier {
    if (sampleCount < 30) {
      return currentTier;
    }

    if (avgFps < 30 || jitterMs > 18) {
      lowStreak += 1;
      highStreak = 0;
      if (lowStreak >= 45) {
        return 'performance';
      }
    } else if (avgFps < 46 || jitterMs > 10) {
      lowStreak += 1;
      highStreak = 0;
      if (lowStreak >= 45 && currentTier === 'ultra') {
        return 'balanced';
      }
    } else if (avgFps >= 54 && jitterMs <= 6) {
      highStreak += 1;
      lowStreak = 0;
      if (highStreak >= 60) {
        if (currentTier === 'performance') return 'balanced';
        if (currentTier === 'balanced' && options?.initialPerformanceTier !== 'minimal') {
          return 'ultra';
        }
      }
    } else {
      lowStreak = Math.max(0, lowStreak - 1);
      highStreak = Math.max(0, highStreak - 1);
    }

    return currentTier;
  }

  function recordFrameDelta(rawDtMs: number): QualityBudget {
    if (pausedByVisibility) {
      return currentBudget;
    }
    const dt = Math.min(MAX_CLAMPED_SAMPLE_DT_MS, Math.max(1, rawDtMs));

    if (sampleCount === SAMPLE_WINDOW) {
      deltaSum -= deltas[writeIndex] ?? 0;
    } else {
      sampleCount += 1;
    }

    deltas[writeIndex] = dt;
    deltaSum += dt;
    writeIndex = (writeIndex + 1) % SAMPLE_WINDOW;

    const avgDt = deltaSum / sampleCount;
    const averageFps = Math.min(240, Math.max(1, Math.round(1000 / avgDt)));

    let madSum = 0;
    for (let i = 0; i < sampleCount; i += 1) {
      const sample = deltas[i] ?? avgDt;
      madSum += Math.abs(sample - avgDt);
    }
    const jitterMs = Math.round((madSum / sampleCount) * 100) / 100;

    const nextTier = evaluateTier(averageFps, jitterMs);
    const tierChanged = nextTier !== currentTier;
    currentTier = nextTier;

    const nextBudget: QualityBudget = {
      ...tierToParams(currentTier),
      averageFps,
      jitterMs,
      isPausedByVisibility: pausedByVisibility,
    };
    currentBudget = nextBudget;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const intervalElapsed = now - lastNotifyTimestamp >= NOTIFY_INTERVAL_MS;
    const discreteChanged =
      tierChanged ||
      pausedByVisibility !== lastNotifiedPaused ||
      (intervalElapsed && Math.abs(averageFps - lastNotifiedFps) >= 2);

    if (discreteChanged) {
      lastNotifyTimestamp = now;
      lastNotifiedFps = averageFps;
      lastNotifiedPaused = pausedByVisibility;
      emitBudget(nextBudget);
    }

    return nextBudget;
  }

  const onVisibilityChange = () => {
    if (!running || typeof document === 'undefined') return;
    const nowHidden = document.visibilityState === 'hidden';
    if (nowHidden === pausedByVisibility) return;
    pausedByVisibility = nowHidden;

    if (pausedByVisibility) {
      lastNotifiedPaused = true;
      emitBudget({
        ...currentBudget,
        isPausedByVisibility: true,
      });
    } else {
      lastNotifyTimestamp = typeof performance !== 'undefined' ? performance.now() : Date.now();
      lastNotifiedPaused = false;
      emitBudget({
        ...currentBudget,
        isPausedByVisibility: false,
      });
    }
  };

  function start(): void {
    if (running || typeof window === 'undefined') return;
    running = true;
    pausedByVisibility =
      typeof document !== 'undefined' && document.visibilityState === 'hidden';
    lastNotifyTimestamp = typeof performance !== 'undefined' ? performance.now() : Date.now();

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
  }

  function stop(): void {
    if (!running) return;
    running = false;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
  }

  function subscribe(listener: (budget: QualityBudget) => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  return {
    start,
    stop,
    recordFrameDelta,
    getBudget: () => currentBudget,
    subscribe,
    get isRunning(): boolean {
      return running;
    },
  };
}
