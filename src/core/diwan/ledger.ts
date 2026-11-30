import type { ChamberId } from '../contracts/chamber';
import type { DiwanEntry, DiwanSnapshot, UrduCouplet } from '../contracts/blueprint';

export const DIWAN_SCHEMA_VERSION = 1 as const;
export const DIWAN_STORAGE_KEY = 'qasr_e_kainaat_diwan_v1';
export const DIWAN_TARGET_TOTAL = 45;

export type DiwanBackendMode = 'localStorage' | 'memory';

export interface DiwanLedger {
  getSnapshot(): DiwanSnapshot;
  unlockCouplet(couplet: UrduCouplet, unlockedAt?: number): DiwanSnapshot;
  hasUnlocked(chamberId: ChamberId): boolean;
  serializeCanonicalText(): string;
  reset(): DiwanSnapshot;
  getBackendMode(): DiwanBackendMode;
}

export function createEmptyDiwanSnapshot(updatedAt: number = 0): DiwanSnapshot {
  return {
    version: DIWAN_SCHEMA_VERSION,
    targetTotalCouplets: DIWAN_TARGET_TOTAL,
    unlockedCount: 0,
    entries: [],
    updatedAt,
  };
}

function compareEntriesCanonically(a: DiwanEntry, b: DiwanEntry): number {
  if (a.couplet.actOrder !== b.couplet.actOrder) {
    return a.couplet.actOrder - b.couplet.actOrder;
  }
  if (a.couplet.chamberOrder !== b.couplet.chamberOrder) {
    return a.couplet.chamberOrder - b.couplet.chamberOrder;
  }
  return a.couplet.id.localeCompare(b.couplet.id);
}

function isValidCouplet(raw: unknown): raw is UrduCouplet {
  if (typeof raw !== 'object' || raw === null) return false;
  const c = raw as Record<string, unknown>;
  return (
    typeof c.id === 'string' &&
    c.id.length > 0 &&
    typeof c.chamberId === 'string' &&
    c.chamberId.length > 0 &&
    typeof c.actId === 'string' &&
    c.actId.length > 0 &&
    typeof c.actOrder === 'number' &&
    typeof c.chamberOrder === 'number' &&
    typeof c.misraFirst === 'string' &&
    typeof c.misraSecond === 'string'
  );
}

export function migrateDiwanSnapshot(raw: unknown): DiwanSnapshot {
  if (typeof raw !== 'object' || raw === null) {
    return createEmptyDiwanSnapshot();
  }
  const rec = raw as Record<string, unknown>;
  if (rec.version !== DIWAN_SCHEMA_VERSION || !Array.isArray(rec.entries)) {
    return createEmptyDiwanSnapshot();
  }

  const deduped = new Map<ChamberId, DiwanEntry>();
  for (const item of rec.entries) {
    if (typeof item !== 'object' || item === null) continue;
    const entryRec = item as Record<string, unknown>;
    if (!isValidCouplet(entryRec.couplet)) continue;
    const unlockedAt = typeof entryRec.unlockedAt === 'number' ? entryRec.unlockedAt : 0;
    if (!deduped.has(entryRec.couplet.chamberId)) {
      deduped.set(entryRec.couplet.chamberId, {
        couplet: entryRec.couplet,
        unlockedAt,
      });
    }
  }

  const entries = Array.from(deduped.values()).sort(compareEntriesCanonically);
  return {
    version: DIWAN_SCHEMA_VERSION,
    targetTotalCouplets: DIWAN_TARGET_TOTAL,
    unlockedCount: entries.length,
    entries,
    updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : 0,
  };
}

function canUseLocalStorage(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const probeKey = '__qasr_diwan_probe__';
    window.localStorage.setItem(probeKey, '1');
    window.localStorage.removeItem(probeKey);
    return true;
  } catch {
    return false;
  }
}

export function createDiwanLedger(storageKey: string = DIWAN_STORAGE_KEY): DiwanLedger {
  let memorySnapshot: DiwanSnapshot = createEmptyDiwanSnapshot();
  let detectedMode: DiwanBackendMode | null = null;

  function resolveMode(): DiwanBackendMode {
    if (typeof window === 'undefined') return 'memory';
    if (detectedMode === null) {
      detectedMode = canUseLocalStorage() ? 'localStorage' : 'memory';
    }
    return detectedMode;
  }

  function loadSnapshot(): DiwanSnapshot {
    if (resolveMode() !== 'localStorage') {
      return memorySnapshot;
    }
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return memorySnapshot;
      const parsed: unknown = JSON.parse(raw);
      const migrated = migrateDiwanSnapshot(parsed);
      memorySnapshot = migrated;
      return migrated;
    } catch {
      return memorySnapshot;
    }
  }

  function saveSnapshot(snapshot: DiwanSnapshot): void {
    memorySnapshot = snapshot;
    if (resolveMode() !== 'localStorage') return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(snapshot));
    } catch {
      detectedMode = 'memory';
    }
  }

  function unlockCouplet(
    couplet: UrduCouplet,
    unlockedAt: number = Date.now()
  ): DiwanSnapshot {
    const current = loadSnapshot();
    const existing = current.entries.find(
      (e) => e.couplet.chamberId === couplet.chamberId || e.couplet.id === couplet.id
    );
    if (existing) {
      return current;
    }

    const nextEntries = [...current.entries, { couplet, unlockedAt }].sort(
      compareEntriesCanonically
    );
    const next: DiwanSnapshot = {
      version: DIWAN_SCHEMA_VERSION,
      targetTotalCouplets: DIWAN_TARGET_TOTAL,
      unlockedCount: nextEntries.length,
      entries: nextEntries,
      updatedAt: unlockedAt,
    };
    saveSnapshot(next);
    return next;
  }

  function hasUnlocked(chamberId: ChamberId): boolean {
    const current = loadSnapshot();
    return current.entries.some((e) => e.couplet.chamberId === chamberId);
  }

  function serializeCanonicalText(): string {
    const current = loadSnapshot();
    return current.entries
      .map(
        (e, index) =>
          `${index + 1}. [${e.couplet.actId}/${e.couplet.chamberId}] ${e.couplet.misraFirst} / ${e.couplet.misraSecond}`
      )
      .join('\n');
  }

  function reset(): DiwanSnapshot {
    const empty = createEmptyDiwanSnapshot(Date.now());
    memorySnapshot = empty;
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
    getSnapshot: loadSnapshot,
    unlockCouplet,
    hasUnlocked,
    serializeCanonicalText,
    reset,
    getBackendMode: resolveMode,
  };
}
