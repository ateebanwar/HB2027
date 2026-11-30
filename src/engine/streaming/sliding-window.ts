import type { ActId, ChamberId, ChamberManifestEntry } from '@core/contracts/chamber';
import type { PalaceLocation } from '@core/contracts/navigation';
import type {
  SlidingWindowEntry,
  SlidingWindowSlotRole,
  SlidingWindowSnapshot,
  StreamingPolicy,
  StreamingTelemetryType,
} from '@core/contracts/streaming';
import { coreEventBus } from '@core/events/bus';
import { formatLocationKey } from '@core/navigation/machine';
import type { ExtendedChamberRegistry } from '@registry/resolver';
import { createAssetPrewarmer, type AssetPrewarmer } from './asset-prewarmer';
import { createIdleScheduler, type IdleScheduler } from './idle-scheduler';

export const SLIDING_WINDOW_MAX_CAPACITY = 4 as const;

interface TargetSpec {
  readonly chamberId: ChamberId;
  readonly actId: ActId;
  readonly role: SlidingWindowSlotRole;
  readonly entry: ChamberManifestEntry;
}

function findNextNonEmptyActEntry(
  startActId: ActId,
  direction: 1 | -1,
  registry: ExtendedChamberRegistry
): ChamberManifestEntry | null {
  const acts = registry.listActs();
  const startIndex = acts.findIndex((a) => a.id === startActId);
  if (startIndex === -1) return null;

  for (let i = startIndex + direction; i >= 0 && i < acts.length; i += direction) {
    const candidateAct = acts[i];
    if (!candidateAct) continue;
    const list = registry.listChambersByAct(candidateAct.id);
    if (list.length === 0) continue;
    return direction === 1 ? list[0] ?? null : list[list.length - 1] ?? null;
  }

  return null;
}

export function computeSlidingWindowTargets(
  location: PalaceLocation,
  policy: StreamingPolicy,
  registry: ExtendedChamberRegistry
): readonly TargetSpec[] {
  const targets: TargetSpec[] = [];
  const seen = new Set<ChamberId>();
  const capacity = Math.min(SLIDING_WINDOW_MAX_CAPACITY, policy.maxWarmEntries);

  const pushUnique = (entry: ChamberManifestEntry | undefined | null, role: SlidingWindowSlotRole) => {
    if (!entry || seen.has(entry.meta.id) || targets.length >= capacity) return;
    seen.add(entry.meta.id);
    targets.push({
      chamberId: entry.meta.id,
      actId: entry.meta.actId,
      role,
      entry,
    });
  };

  if (policy.mode === 'minimal') {
    if (location.level === 'chamber') {
      pushUnique(registry.getChamber(location.chamberId), 'current');
    }
    return targets;
  }

  switch (location.level) {
    case 'gate': {
      for (const act of registry.listActs()) {
        const first = registry.listChambersByAct(act.id)[0];
        if (first) {
          pushUnique(first, 'entry');
          break;
        }
      }
      break;
    }

    case 'courtyard': {
      const maxActsToWarm = policy.mode === 'aggressive' ? 2 : 1;
      let warmedActs = 0;
      for (const act of registry.listActs()) {
        const first = registry.listChambersByAct(act.id)[0];
        if (!first) continue;
        pushUnique(first, 'entry');
        warmedActs += 1;
        if (warmedActs >= maxActsToWarm) break;
      }
      break;
    }

    case 'corridor': {
      const chambers = registry.listChambersByAct(location.actId);
      const count = policy.mode === 'aggressive' ? 2 : 1;
      for (let i = 0; i < Math.min(count, chambers.length); i += 1) {
        pushUnique(chambers[i], 'entry');
      }
      break;
    }

    case 'chamber': {
      const currentEntry = registry.getChamber(location.chamberId);
      pushUnique(currentEntry, 'current');

      const adjacency = registry.getAdjacency(location.chamberId);
      if (policy.prefetchNext && adjacency) {
        const nextEntry =
          adjacency.next ?? findNextNonEmptyActEntry(location.actId, 1, registry);
        pushUnique(nextEntry, 'next');
      }

      if (policy.prefetchPrev && adjacency) {
        const prevEntry =
          adjacency.prev ?? findNextNonEmptyActEntry(location.actId, -1, registry);
        pushUnique(prevEntry, 'prev');
      }
      break;
    }
  }

  return targets;
}

export interface SlidingWindowEngineOptions {
  readonly registry: ExtendedChamberRegistry;
  readonly idleScheduler?: IdleScheduler;
  readonly assetPrewarmer?: AssetPrewarmer;
  readonly emitEvents?: boolean;
}

export interface SlidingWindowEngine {
  update(location: PalaceLocation, policy: StreamingPolicy): SlidingWindowSnapshot;
  evictAll(): SlidingWindowSnapshot;
  getSnapshot(): SlidingWindowSnapshot;
  subscribe(listener: (snapshot: SlidingWindowSnapshot) => void): () => void;
  dispose(): void;
}

export function createSlidingWindowEngine(
  options: SlidingWindowEngineOptions
): SlidingWindowEngine {
  const { registry } = options;
  const scheduler = options.idleScheduler ?? createIdleScheduler();
  const ownsScheduler = !options.idleScheduler;
  const prewarmer = options.assetPrewarmer ?? createAssetPrewarmer();
  const emitEvents = options.emitEvents !== false;

  const warmMap = new Map<ChamberId, SlidingWindowEntry>();
  const listeners = new Set<(snapshot: SlidingWindowSnapshot) => void>();

  let currentAbortController: AbortController | null = null;
  let activePrefetches = 0;
  let totalPrefetched = 0;
  let totalEvicted = 0;
  let totalAborted = 0;
  let lastEvictedIds: ChamberId[] = [];
  let lastLocationKey = 'gate';
  let lastTargetIds: ChamberId[] = [];
  let lastPolicy: StreamingPolicy = {
    mode: 'aggressive',
    maxWarmEntries: 4,
    prefetchNext: true,
    prefetchPrev: true,
    prewarmAssets: true,
    reason: 'initial',
  };
  let disposed = false;

  function emitTelemetry(
    type: StreamingTelemetryType,
    detail: string,
    chamberId?: ChamberId
  ): void {
    if (!emitEvents) return;
    coreEventBus.emit('streaming:telemetry', {
      type,
      chamberId,
      detail,
      timestamp: Date.now(),
    });
  }

  function buildSnapshot(): SlidingWindowSnapshot {
    return {
      maxCapacity: SLIDING_WINDOW_MAX_CAPACITY,
      locationKey: lastLocationKey,
      policy: lastPolicy,
      targetIds: [...lastTargetIds],
      warmEntries: Array.from(warmMap.values()),
      activePrefetchCount: activePrefetches,
      totalPrefetched,
      totalEvicted,
      totalAborted,
      lastEvictedIds: [...lastEvictedIds],
    };
  }

  function notifySnapshot(): void {
    const snap = buildSnapshot();
    for (const listener of listeners) {
      listener(snap);
    }
    if (emitEvents) {
      coreEventBus.emit('streaming:window-updated', snap);
    }
  }

  function evictOutOfWindow(keepIds: Set<ChamberId>, maxAllowed: number): ChamberId[] {
    const evicted: ChamberId[] = [];

    for (const chamberId of Array.from(warmMap.keys())) {
      if (!keepIds.has(chamberId)) {
        warmMap.delete(chamberId);
        registry.evictModule(chamberId);
        prewarmer.evictChamberAssets(chamberId);
        evicted.push(chamberId);
      }
    }

    // Enforce bounded LRU ceiling even if keepIds ever exceeds maxAllowed.
    while (warmMap.size > maxAllowed) {
      const oldestKey = warmMap.keys().next().value;
      if (oldestKey === undefined) break;
      warmMap.delete(oldestKey);
      registry.evictModule(oldestKey);
      prewarmer.evictChamberAssets(oldestKey);
      evicted.push(oldestKey);
    }

    if (evicted.length > 0) {
      totalEvicted += evicted.length;
      lastEvictedIds = evicted;
      emitTelemetry('evict', `evicted [${evicted.join(', ')}]`);
    }

    return evicted;
  }

  function abortInFlight(): void {
    if (currentAbortController) {
      if (activePrefetches > 0) {
        totalAborted += activePrefetches;
        emitTelemetry('prefetch-abort', `aborted ${activePrefetches} obsolete prefetch task(s)`);
      }
      currentAbortController.abort('sliding-window-transition');
      currentAbortController = null;
    }
    activePrefetches = 0;
    scheduler.cancelAll();
  }

  function update(location: PalaceLocation, policy: StreamingPolicy): SlidingWindowSnapshot {
    if (disposed) {
      return buildSnapshot();
    }

    abortInFlight();

    const controller = new AbortController();
    currentAbortController = controller;

    lastLocationKey = formatLocationKey(location);
    lastPolicy = policy;

    const targets = computeSlidingWindowTargets(location, policy, registry);
    lastTargetIds = targets.map((t) => t.chamberId);
    const keepSet = new Set(lastTargetIds);
    const maxAllowed = Math.min(SLIDING_WINDOW_MAX_CAPACITY, policy.maxWarmEntries);

    evictOutOfWindow(keepSet, maxAllowed);

    const now = Date.now();
    for (const target of targets) {
      const existing = warmMap.get(target.chamberId);
      if (existing) {
        // Refresh LRU recency order by deleting and re-inserting.
        warmMap.delete(target.chamberId);
        warmMap.set(target.chamberId, {
          ...existing,
          role: target.role,
          assetsWarmed: prewarmer.getWarmedCount(target.chamberId),
          lastTouchedAt: now,
        });
        continue;
      }

      // In minimal mode, skip background prefetching; ChamberHost loads current on demand.
      if (policy.mode === 'minimal') {
        warmMap.set(target.chamberId, {
          chamberId: target.chamberId,
          actId: target.actId,
          role: target.role,
          state: 'warm',
          assetsWarmed: 0,
          lastTouchedAt: now,
        });
        continue;
      }

      warmMap.set(target.chamberId, {
        chamberId: target.chamberId,
        actId: target.actId,
        role: target.role,
        state: 'prefetching',
        assetsWarmed: 0,
        lastTouchedAt: now,
      });

      activePrefetches += 1;
      const priority =
        target.role === 'current' || target.role === 'next' ? 'high' : 'normal';

      emitTelemetry(
        'prefetch-start',
        `scheduled ${target.role} prefetch (${policy.mode})`,
        target.chamberId
      );

      scheduler.schedule(
        async () => {
          if (controller.signal.aborted || disposed) return;
          try {
            await registry.resolve(target.chamberId, { signal: controller.signal });
            if (controller.signal.aborted || disposed) return;

            activePrefetches = Math.max(0, activePrefetches - 1);
            totalPrefetched += 1;

            let warmedAssetsCount = prewarmer.getWarmedCount(target.chamberId);
            const hints = target.entry.meta.assetHints;

            if (policy.prewarmAssets && hints && hints.length > 0) {
              const newlyWarmed = await prewarmer.prewarm(target.chamberId, hints, {
                signal: controller.signal,
              });
              if (controller.signal.aborted || disposed) return;
              warmedAssetsCount = prewarmer.getWarmedCount(target.chamberId);
              if (newlyWarmed > 0) {
                emitTelemetry(
                  'asset-warm',
                  `prewarmed ${newlyWarmed} hint(s)`,
                  target.chamberId
                );
              }
            }

            const slot = warmMap.get(target.chamberId);
            if (slot) {
              warmMap.set(target.chamberId, {
                ...slot,
                state: 'warm',
                assetsWarmed: warmedAssetsCount,
                lastTouchedAt: Date.now(),
              });
            }

            emitTelemetry('prefetch-done', `warmed ${target.chamberId}`, target.chamberId);
            notifySnapshot();
          } catch {
            if (controller.signal.aborted || disposed) return;
            activePrefetches = Math.max(0, activePrefetches - 1);
            const slot = warmMap.get(target.chamberId);
            if (slot) {
              warmMap.set(target.chamberId, {
                ...slot,
                state: 'error',
                lastTouchedAt: Date.now(),
              });
            }
            notifySnapshot();
          }
        },
        { priority, signal: controller.signal, label: `prefetch:${target.chamberId}` }
      );
    }

    emitTelemetry('window-updated', `${lastLocationKey} -> [${lastTargetIds.join(', ')}]`);
    const snapshot = buildSnapshot();
    notifySnapshot();
    return snapshot;
  }

  function evictAll(): SlidingWindowSnapshot {
    abortInFlight();
    evictOutOfWindow(new Set<ChamberId>(), 0);
    lastTargetIds = [];
    const snap = buildSnapshot();
    notifySnapshot();
    return snap;
  }

  function subscribe(listener: (snapshot: SlidingWindowSnapshot) => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    abortInFlight();
    evictOutOfWindow(new Set<ChamberId>(), 0);
    listeners.clear();
    if (ownsScheduler) {
      scheduler.dispose();
    }
  }

  return {
    update,
    evictAll,
    getSnapshot: buildSnapshot,
    subscribe,
    dispose,
  };
}
