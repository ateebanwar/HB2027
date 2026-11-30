export type IdleTaskPriority = 'high' | 'normal' | 'low';

export interface IdleScheduleOptions {
  readonly priority?: IdleTaskPriority;
  readonly signal?: AbortSignal;
  readonly label?: string;
}

interface QueuedTask {
  readonly id: number;
  readonly priority: IdleTaskPriority;
  readonly run: () => void | Promise<void>;
  readonly signal?: AbortSignal;
  readonly label?: string;
}

interface IdleDeadlineLike {
  readonly didTimeout: boolean;
  timeRemaining(): number;
}

interface NavigatorSchedulingLike {
  readonly scheduling?: {
    isInputPending?: () => boolean;
  };
}

interface WindowWithIdleCallback {
  requestIdleCallback?: (
    callback: (deadline: IdleDeadlineLike) => void,
    options?: { timeout?: number }
  ) => number;
  cancelIdleCallback?: (handle: number) => void;
}

const PRIORITY_WEIGHT: Record<IdleTaskPriority, number> = {
  high: 0,
  normal: 1,
  low: 2,
};

const IDLE_TIMEOUT_MS = 1200;
const FALLBACK_DELAY_MS = 16;

function isUserInputPending(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as NavigatorSchedulingLike;
  try {
    return Boolean(nav.scheduling?.isInputPending?.());
  } catch {
    return false;
  }
}

export interface IdleScheduler {
  schedule(run: () => void | Promise<void>, options?: IdleScheduleOptions): () => void;
  cancelAll(): number;
  getPendingCount(): number;
  dispose(): void;
}

export function createIdleScheduler(): IdleScheduler {
  const queue: QueuedTask[] = [];
  let nextId = 1;
  let idleHandle: number | null = null;
  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  function clearScheduledHandle(): void {
    if (idleHandle !== null && typeof window !== 'undefined') {
      const win = window as unknown as WindowWithIdleCallback;
      win.cancelIdleCallback?.(idleHandle);
      idleHandle = null;
    }
    if (timeoutHandle !== null) {
      clearTimeout(timeoutHandle);
      timeoutHandle = null;
    }
  }

  function scheduleFlush(): void {
    if (disposed || queue.length === 0 || idleHandle !== null || timeoutHandle !== null) {
      return;
    }

    if (typeof window !== 'undefined') {
      const win = window as unknown as WindowWithIdleCallback;
      if (typeof win.requestIdleCallback === 'function') {
        idleHandle = win.requestIdleCallback(
          (deadline) => {
            idleHandle = null;
            flushQueue(deadline);
          },
          { timeout: IDLE_TIMEOUT_MS }
        );
        return;
      }
    }

    timeoutHandle = setTimeout(() => {
      timeoutHandle = null;
      flushQueue({
        didTimeout: false,
        timeRemaining: () => 8,
      });
    }, FALLBACK_DELAY_MS);
  }

  function flushQueue(deadline: IdleDeadlineLike): void {
    if (disposed) return;

    while (queue.length > 0) {
      if (isUserInputPending()) {
        break;
      }
      if (!deadline.didTimeout && deadline.timeRemaining() < 1.5) {
        break;
      }

      const task = queue.shift();
      if (!task) break;
      if (task.signal?.aborted) continue;

      try {
        void Promise.resolve(task.run()).catch(() => {
          // Isolate background idle task failures from scheduler loop.
        });
      } catch {
        // Ignore synchronous task errors during speculative idle work.
      }
    }

    if (queue.length > 0 && !disposed) {
      scheduleFlush();
    }
  }

  function schedule(run: () => void | Promise<void>, options?: IdleScheduleOptions): () => void {
    if (disposed || options?.signal?.aborted) {
      return () => {};
    }

    const id = nextId;
    nextId += 1;
    const priority = options?.priority ?? 'normal';

    const entry: QueuedTask = {
      id,
      priority,
      run,
      signal: options?.signal,
      label: options?.label,
    };

    const insertWeight = PRIORITY_WEIGHT[priority];
    let insertAt = queue.length;
    for (let i = 0; i < queue.length; i += 1) {
      const existing = queue[i];
      if (existing && PRIORITY_WEIGHT[existing.priority] > insertWeight) {
        insertAt = i;
        break;
      }
    }
    queue.splice(insertAt, 0, entry);

    const onAbort = () => {
      const idx = queue.findIndex((t) => t.id === id);
      if (idx !== -1) {
        queue.splice(idx, 1);
      }
    };
    options?.signal?.addEventListener('abort', onAbort, { once: true });

    scheduleFlush();

    return () => {
      options?.signal?.removeEventListener('abort', onAbort);
      const idx = queue.findIndex((t) => t.id === id);
      if (idx !== -1) {
        queue.splice(idx, 1);
      }
    };
  }

  function cancelAll(): number {
    const count = queue.length;
    queue.length = 0;
    clearScheduledHandle();
    return count;
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    cancelAll();
  }

  return {
    schedule,
    cancelAll,
    getPendingCount: () => queue.length,
    dispose,
  };
}
