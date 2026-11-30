import type {
  ChamberId,
  ChamberSandbox,
  DisposableLike,
  SandboxMetrics,
  SandboxRafCallback,
  SandboxResourceKind,
} from '@core/contracts/chamber';
import { coreEventBus } from '@core/events/bus';

const MAX_RAF_DT_MS = 50;

interface LedgerEntry {
  readonly id: number;
  readonly kind: SandboxResourceKind;
  readonly label?: string;
  readonly cleanup: () => void;
}

export interface CreateChamberSandboxOptions {
  readonly emitMetricsEvents?: boolean;
  readonly onMetricsChange?: (metrics: SandboxMetrics) => void;
}

function invokeDisposable(resource: DisposableLike): void {
  if (typeof resource === 'function') {
    resource();
    return;
  }
  if ('dispose' in resource && typeof resource.dispose === 'function') {
    resource.dispose();
    return;
  }
  if ('kill' in resource && typeof resource.kill === 'function') {
    resource.kill();
    return;
  }
  if ('destroy' in resource && typeof resource.destroy === 'function') {
    resource.destroy();
  }
}

export function createChamberSandbox(
  chamberId: ChamberId,
  options?: CreateChamberSandboxOptions
): ChamberSandbox {
  const entries = new Map<number, LedgerEntry>();
  const activeByKind: Record<SandboxResourceKind, number> = {
    raf: 0,
    timeout: 0,
    interval: 0,
    listener: 0,
    canvas: 0,
    disposable: 0,
  };

  let nextEntryId = 1;
  let totalAllocated = 0;
  let totalDisposed = 0;
  let disposed = false;

  function buildMetrics(): SandboxMetrics {
    return {
      chamberId,
      activeCount: entries.size,
      totalAllocated,
      totalDisposed,
      byKind: { ...activeByKind },
      isDisposed: disposed,
      leakDetected: disposed && entries.size > 0,
    };
  }

  function notifyMetrics(): void {
    const snapshot = buildMetrics();
    options?.onMetricsChange?.(snapshot);
    if (options?.emitMetricsEvents !== false) {
      coreEventBus.emit('sandbox:metrics', snapshot);
    }
  }

  function registerEntry(
    kind: SandboxResourceKind,
    cleanup: () => void,
    label?: string
  ): () => void {
    if (disposed) {
      try {
        cleanup();
      } catch {
        // Ignore cleanup failures after disposal.
      }
      return () => {};
    }

    const id = nextEntryId;
    nextEntryId += 1;

    entries.set(id, { id, kind, label, cleanup });
    activeByKind[kind] += 1;
    totalAllocated += 1;
    notifyMetrics();

    let released = false;
    return () => {
      if (released) return;
      released = true;
      const existing = entries.get(id);
      if (!existing) return;
      entries.delete(id);
      activeByKind[kind] = Math.max(0, activeByKind[kind] - 1);
      totalDisposed += 1;
      try {
        existing.cleanup();
      } catch {
        // Isolate disposal error so other resources stay safe.
      }
      notifyMetrics();
    };
  }

  function markCompletedWithoutCleanup(id: number, kind: SandboxResourceKind): void {
    if (!entries.has(id)) return;
    entries.delete(id);
    activeByKind[kind] = Math.max(0, activeByKind[kind] - 1);
    totalDisposed += 1;
    notifyMetrics();
  }

  function registerRaf(callback: SandboxRafCallback, label?: string): () => void {
    if (
      disposed ||
      typeof window === 'undefined' ||
      typeof window.requestAnimationFrame !== 'function'
    ) {
      return () => {};
    }

    let rafId = 0;
    let active = true;
    let elapsedMs = 0;
    let lastTimestamp = performance.now();
    let hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';

    const scheduleNext = () => {
      if (!active || hidden || disposed) return;
      rafId = window.requestAnimationFrame(tick);
    };

    const tick = (now: number) => {
      rafId = 0;
      if (!active || hidden || disposed) return;

      const rawDt = now - lastTimestamp;
      lastTimestamp = now;
      const dtMs = Math.min(MAX_RAF_DT_MS, Math.max(0, rawDt));
      elapsedMs += dtMs;

      callback(dtMs, elapsedMs, now);
      scheduleNext();
    };

    const onVisibilityChange = () => {
      if (!active || disposed || typeof document === 'undefined') return;
      const nowHidden = document.visibilityState === 'hidden';
      if (nowHidden === hidden) return;
      hidden = nowHidden;
      if (hidden) {
        if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        lastTimestamp = performance.now();
        scheduleNext();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    scheduleNext();

    return registerEntry(
      'raf',
      () => {
        active = false;
        if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', onVisibilityChange);
        }
      },
      label
    );
  }

  function registerTimeout(callback: () => void, delayMs: number): () => void {
    if (disposed) return () => {};

    let timerId: ReturnType<typeof setTimeout> | null = null;
    const entryId = nextEntryId;
    let settled = false;

    const release = registerEntry('timeout', () => {
      if (settled) return;
      settled = true;
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    });

    timerId = setTimeout(() => {
      if (settled || disposed) return;
      settled = true;
      timerId = null;
      markCompletedWithoutCleanup(entryId, 'timeout');
      callback();
    }, delayMs);

    return release;
  }

  function registerInterval(callback: () => void, intervalMs: number): () => void {
    if (disposed) return () => {};

    const timerId = setInterval(() => {
      if (disposed) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      callback();
    }, intervalMs);

    return registerEntry('interval', () => {
      clearInterval(timerId);
    });
  }

  function registerListener(
    target: Window | EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject | ((event: never) => void),
    listenerOptions?: AddEventListenerOptions | boolean
  ): () => void {
    if (disposed) return () => {};
    const boundListener = listener as EventListenerOrEventListenerObject;
    target.addEventListener(type, boundListener, listenerOptions);
    return registerEntry(
      'listener',
      () => {
        target.removeEventListener(type, boundListener, listenerOptions);
      },
      type
    );
  }

  function registerCanvas(canvas: HTMLCanvasElement): () => void {
    return registerEntry(
      'canvas',
      () => {
        try {
          canvas.width = 0;
          canvas.height = 0;
        } catch {
          // Ignore detached or synthetic canvas teardown errors.
        }
      },
      canvas.id || 'canvas'
    );
  }

  function registerDisposable(resource: DisposableLike, label?: string): () => void {
    return registerEntry(
      'disposable',
      () => {
        invokeDisposable(resource);
      },
      label
    );
  }

  function dispose(): SandboxMetrics {
    if (disposed) {
      return buildMetrics();
    }
    disposed = true;

    // LIFO teardown: reverse insertion order ensures dependents dispose before foundations.
    const lifoEntries = Array.from(entries.values()).reverse();
    entries.clear();

    for (const entry of lifoEntries) {
      activeByKind[entry.kind] = Math.max(0, activeByKind[entry.kind] - 1);
      totalDisposed += 1;
      try {
        entry.cleanup();
      } catch {
        // Continue disposing remaining resources deterministically.
      }
    }

    const finalMetrics = buildMetrics();
    options?.onMetricsChange?.(finalMetrics);
    if (options?.emitMetricsEvents !== false) {
      coreEventBus.emit('sandbox:disposed', finalMetrics);
      coreEventBus.emit('sandbox:metrics', finalMetrics);
    }
    return finalMetrics;
  }

  return {
    get chamberId(): ChamberId {
      return chamberId;
    },
    get isDisposed(): boolean {
      return disposed;
    },
    registerRaf,
    registerTimeout,
    registerInterval,
    registerListener: registerListener as ChamberSandbox['registerListener'],
    registerCanvas,
    registerDisposable,
    getMetrics: buildMetrics,
    dispose,
  };
}
