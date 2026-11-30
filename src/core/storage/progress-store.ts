import type { ChamberId } from '../contracts/chamber';
import type { PalaceLocation } from '../contracts/navigation';
import { INITIAL_PALACE_LOCATION, isValidPalaceLocation } from '../navigation/machine';

export const PROGRESS_STORE_SCHEMA_VERSION = 1 as const;
export const PROGRESS_STORE_STORAGE_KEY = 'qasr_e_kainaat_progress_v1';

export type StorageBackendMode = 'localStorage' | 'memory';

export interface ProgressSnapshot {
  readonly version: typeof PROGRESS_STORE_SCHEMA_VERSION;
  readonly lastLocation: PalaceLocation;
  readonly visitedChambers: readonly ChamberId[];
  readonly completedChambers: readonly ChamberId[];
  readonly erroredChambers: readonly ChamberId[];
  readonly updatedAt: number;
}

export interface ProgressStore {
  load(): ProgressSnapshot;
  save(snapshot: ProgressSnapshot): void;
  recordLocation(location: PalaceLocation): ProgressSnapshot;
  markVisited(chamberId: ChamberId): ProgressSnapshot;
  markCompleted(chamberId: ChamberId): ProgressSnapshot;
  markErrored(chamberId: ChamberId): ProgressSnapshot;
  reset(): ProgressSnapshot;
  getBackendMode(): StorageBackendMode;
}

export function createEmptyProgressSnapshot(updatedAt: number = 0): ProgressSnapshot {
  return {
    version: PROGRESS_STORE_SCHEMA_VERSION,
    lastLocation: INITIAL_PALACE_LOCATION,
    visitedChambers: [],
    completedChambers: [],
    erroredChambers: [],
    updatedAt,
  };
}

function normalizeIdList(input: unknown): readonly ChamberId[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of input) {
    if (typeof item === 'string' && item.length > 0 && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function appendUniqueId(list: readonly ChamberId[], id: ChamberId): readonly ChamberId[] {
  if (!id || list.includes(id)) return list;
  return [...list, id];
}

export function migrateProgressSnapshot(raw: unknown): ProgressSnapshot {
  if (typeof raw !== 'object' || raw === null) {
    return createEmptyProgressSnapshot();
  }
  const record = raw as Record<string, unknown>;
  if (record.version !== PROGRESS_STORE_SCHEMA_VERSION) {
    return createEmptyProgressSnapshot();
  }

  const lastLocation = isValidPalaceLocation(record.lastLocation)
    ? record.lastLocation
    : INITIAL_PALACE_LOCATION;

  return {
    version: PROGRESS_STORE_SCHEMA_VERSION,
    lastLocation,
    visitedChambers: normalizeIdList(record.visitedChambers),
    completedChambers: normalizeIdList(record.completedChambers),
    erroredChambers: normalizeIdList(record.erroredChambers),
    updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : 0,
  };
}

function canUseLocalStorage(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const testKey = '__qasr_storage_probe__';
    window.localStorage.setItem(testKey, '1');
    window.localStorage.removeItem(testKey);
    return true;
  } catch {
    return false;
  }
}

export function createProgressStore(storageKey: string = PROGRESS_STORE_STORAGE_KEY): ProgressStore {
  let memoryFallback: ProgressSnapshot = createEmptyProgressSnapshot();
  let detectedMode: StorageBackendMode | null = null;

  function resolveMode(): StorageBackendMode {
    if (typeof window === 'undefined') {
      return 'memory';
    }
    if (detectedMode === null) {
      detectedMode = canUseLocalStorage() ? 'localStorage' : 'memory';
    }
    return detectedMode;
  }

  function load(): ProgressSnapshot {
    if (resolveMode() !== 'localStorage') {
      return memoryFallback;
    }
    try {
      const serialized = window.localStorage.getItem(storageKey);
      if (!serialized) {
        return memoryFallback;
      }
      const parsed: unknown = JSON.parse(serialized);
      const snapshot = migrateProgressSnapshot(parsed);
      memoryFallback = snapshot;
      return snapshot;
    } catch {
      return memoryFallback;
    }
  }

  function save(snapshot: ProgressSnapshot): void {
    const normalized = migrateProgressSnapshot(snapshot);
    memoryFallback = normalized;
    if (resolveMode() !== 'localStorage') {
      return;
    }
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(normalized));
    } catch {
      detectedMode = 'memory';
    }
  }

  function recordLocation(location: PalaceLocation): ProgressSnapshot {
    const current = load();
    const visitedChambers =
      location.level === 'chamber'
        ? appendUniqueId(current.visitedChambers, location.chamberId)
        : current.visitedChambers;

    const next: ProgressSnapshot = {
      ...current,
      lastLocation: location,
      visitedChambers,
      updatedAt: Date.now(),
    };
    save(next);
    return next;
  }

  function markVisited(chamberId: ChamberId): ProgressSnapshot {
    const current = load();
    const visitedChambers = appendUniqueId(current.visitedChambers, chamberId);
    if (visitedChambers === current.visitedChambers) return current;

    const next: ProgressSnapshot = {
      ...current,
      visitedChambers,
      updatedAt: Date.now(),
    };
    save(next);
    return next;
  }

  function markCompleted(chamberId: ChamberId): ProgressSnapshot {
    const current = load();
    const visitedChambers = appendUniqueId(current.visitedChambers, chamberId);
    const completedChambers = appendUniqueId(current.completedChambers, chamberId);
    const erroredChambers = current.erroredChambers.filter((id) => id !== chamberId);

    const next: ProgressSnapshot = {
      ...current,
      visitedChambers,
      completedChambers,
      erroredChambers,
      updatedAt: Date.now(),
    };
    save(next);
    return next;
  }

  function markErrored(chamberId: ChamberId): ProgressSnapshot {
    const current = load();
    const erroredChambers = appendUniqueId(current.erroredChambers, chamberId);
    if (erroredChambers === current.erroredChambers) return current;

    const next: ProgressSnapshot = {
      ...current,
      erroredChambers,
      updatedAt: Date.now(),
    };
    save(next);
    return next;
  }

  function reset(): ProgressSnapshot {
    const empty = createEmptyProgressSnapshot(Date.now());
    memoryFallback = empty;
    if (resolveMode() === 'localStorage') {
      try {
        window.localStorage.removeItem(storageKey);
      } catch {
        detectedMode = 'memory';
      }
    }
    return empty;
  }

  return {
    load,
    save,
    recordLocation,
    markVisited,
    markCompleted,
    markErrored,
    reset,
    getBackendMode: resolveMode,
  };
}
