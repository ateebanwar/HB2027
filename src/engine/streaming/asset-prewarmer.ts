import type { ChamberId } from '@core/contracts/chamber';
import type { AssetPrewarmHint } from '@core/contracts/streaming';

export interface AssetPrewarmer {
  prewarm(
    chamberId: ChamberId,
    hints: readonly AssetPrewarmHint[],
    options?: { readonly signal?: AbortSignal }
  ): Promise<number>;
  evictChamberAssets(chamberId: ChamberId): number;
  getWarmedCount(chamberId?: ChamberId): number;
  clear(): void;
}

export function createAssetPrewarmer(): AssetPrewarmer {
  const warmedByChamber = new Map<ChamberId, Set<string>>();
  const inFlightKeys = new Map<string, Promise<boolean>>();

  async function warmSingleHint(
    chamberId: ChamberId,
    hint: AssetPrewarmHint,
    signal?: AbortSignal
  ): Promise<boolean> {
    if (signal?.aborted) return false;

    const chamberSet = warmedByChamber.get(chamberId);
    if (chamberSet?.has(hint.key)) {
      return false;
    }

    const compositeKey = `${chamberId}:${hint.key}`;
    const existing = inFlightKeys.get(compositeKey);
    if (existing) {
      return existing;
    }

    const task = (async () => {
      try {
        if (signal?.aborted) return false;

        if (hint.url && typeof fetch === 'function') {
          await fetch(hint.url, { signal });
        }

        if (signal?.aborted) return false;

        let targetSet = warmedByChamber.get(chamberId);
        if (!targetSet) {
          targetSet = new Set<string>();
          warmedByChamber.set(chamberId, targetSet);
        }
        targetSet.add(hint.key);
        return true;
      } catch {
        return false;
      } finally {
        inFlightKeys.delete(compositeKey);
      }
    })();

    inFlightKeys.set(compositeKey, task);
    return task;
  }

  async function prewarm(
    chamberId: ChamberId,
    hints: readonly AssetPrewarmHint[],
    options?: { readonly signal?: AbortSignal }
  ): Promise<number> {
    if (hints.length === 0 || options?.signal?.aborted) {
      return 0;
    }

    let newlyWarmed = 0;
    for (const hint of hints) {
      if (options?.signal?.aborted) break;
      const didWarm = await warmSingleHint(chamberId, hint, options?.signal);
      if (didWarm) {
        newlyWarmed += 1;
      }
    }
    return newlyWarmed;
  }

  function evictChamberAssets(chamberId: ChamberId): number {
    const existing = warmedByChamber.get(chamberId);
    if (!existing) return 0;
    const count = existing.size;
    warmedByChamber.delete(chamberId);
    return count;
  }

  function getWarmedCount(chamberId?: ChamberId): number {
    if (chamberId !== undefined) {
      return warmedByChamber.get(chamberId)?.size ?? 0;
    }
    let total = 0;
    for (const set of warmedByChamber.values()) {
      total += set.size;
    }
    return total;
  }

  function clear(): void {
    warmedByChamber.clear();
    inFlightKeys.clear();
  }

  return {
    prewarm,
    evictChamberAssets,
    getWarmedCount,
    clear,
  };
}
