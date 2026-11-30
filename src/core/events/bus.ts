import type { CoreEventMap, EventUnsubscribe, ScopedEventBus } from '../contracts/chamber';

export type EventHandler<TPayload> = (payload: TPayload) => void;

export interface EventBusOptions {
  readonly onHandlerError?: (error: unknown, event: PropertyKey) => void;
}

export interface EventBus<TEventMap extends object = CoreEventMap> {
  on<K extends keyof TEventMap>(event: K, handler: EventHandler<TEventMap[K]>): EventUnsubscribe;
  once<K extends keyof TEventMap>(event: K, handler: EventHandler<TEventMap[K]>): EventUnsubscribe;
  emit<K extends keyof TEventMap>(event: K, payload: TEventMap[K]): void;
  createScope(): ScopedEventBus<TEventMap>;
  listenerCount<K extends keyof TEventMap>(event?: K): number;
  clear(): void;
}

export function createEventBus<TEventMap extends object = CoreEventMap>(
  options?: EventBusOptions
): EventBus<TEventMap> {
  const listeners = new Map<keyof TEventMap, Set<EventHandler<never>>>();

  function getOrCreateSet<K extends keyof TEventMap>(event: K): Set<EventHandler<TEventMap[K]>> {
    let set = listeners.get(event);
    if (!set) {
      set = new Set();
      listeners.set(event, set);
    }
    return set as Set<EventHandler<TEventMap[K]>>;
  }

  function on<K extends keyof TEventMap>(
    event: K,
    handler: EventHandler<TEventMap[K]>
  ): EventUnsubscribe {
    const set = getOrCreateSet(event);
    set.add(handler);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      const current = listeners.get(event);
      if (!current) return;
      current.delete(handler as EventHandler<never>);
      if (current.size === 0) {
        listeners.delete(event);
      }
    };
  }

  function once<K extends keyof TEventMap>(
    event: K,
    handler: EventHandler<TEventMap[K]>
  ): EventUnsubscribe {
    const unsubscribe = on(event, (payload) => {
      unsubscribe();
      handler(payload);
    });
    return unsubscribe;
  }

  function emit<K extends keyof TEventMap>(event: K, payload: TEventMap[K]): void {
    const set = listeners.get(event);
    if (!set || set.size === 0) return;

    const snapshot = Array.from(set) as EventHandler<TEventMap[K]>[];
    for (const handler of snapshot) {
      try {
        handler(payload);
      } catch (error) {
        if (options?.onHandlerError) {
          options.onHandlerError(error, event);
        }
      }
    }
  }

  function createScope(): ScopedEventBus<TEventMap> {
    const scopeUnsubscribers = new Set<EventUnsubscribe>();
    let disposed = false;

    const track = (unsub: EventUnsubscribe): EventUnsubscribe => {
      if (disposed) {
        unsub();
        return () => {};
      }
      scopeUnsubscribers.add(unsub);
      return () => {
        if (scopeUnsubscribers.delete(unsub)) {
          unsub();
        }
      };
    };

    return {
      get isDisposed(): boolean {
        return disposed;
      },
      on<K extends keyof TEventMap>(
        event: K,
        handler: EventHandler<TEventMap[K]>
      ): EventUnsubscribe {
        if (disposed) return () => {};
        return track(on(event, handler));
      },
      once<K extends keyof TEventMap>(
        event: K,
        handler: EventHandler<TEventMap[K]>
      ): EventUnsubscribe {
        if (disposed) return () => {};
        let wrappedUnsub: EventUnsubscribe = () => {};
        wrappedUnsub = track(
          on(event, (payload) => {
            wrappedUnsub();
            handler(payload);
          })
        );
        return wrappedUnsub;
      },
      emit<K extends keyof TEventMap>(event: K, payload: TEventMap[K]): void {
        if (disposed) return;
        emit(event, payload);
      },
      dispose(): void {
        if (disposed) return;
        disposed = true;
        for (const unsub of scopeUnsubscribers) {
          unsub();
        }
        scopeUnsubscribers.clear();
      },
    };
  }

  function listenerCount<K extends keyof TEventMap>(event?: K): number {
    if (event !== undefined) {
      return listeners.get(event)?.size ?? 0;
    }
    let total = 0;
    for (const set of listeners.values()) {
      total += set.size;
    }
    return total;
  }

  function clear(): void {
    listeners.clear();
  }

  return {
    on,
    once,
    emit,
    createScope,
    listenerCount,
    clear,
  };
}

export const coreEventBus = createEventBus<CoreEventMap>();
