import type {
  ActDefinition,
  ActId,
  ChamberAdjacency,
  ChamberId,
  ChamberManifestEntry,
  ChamberModule,
  ChamberRegistry,
  ResolveOptions,
} from '@core/contracts/chamber';
import type { NavigationTopologyPort, PalaceLocation } from '@core/contracts/navigation';
import { ACTS, CHAMBER_MANIFEST } from './manifest';
import { validateManifest, type ManifestValidationResult } from './validator';

export class ChamberResolutionError extends Error {
  public readonly chamberId: ChamberId;
  public readonly code: 'NOT_FOUND' | 'INVALID_MODULE' | 'TIMEOUT' | 'ABORTED' | 'LOAD_FAILED';

  constructor(
    code: ChamberResolutionError['code'],
    chamberId: ChamberId,
    message: string,
    cause?: unknown
  ) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = 'ChamberResolutionError';
    this.code = code;
    this.chamberId = chamberId;
  }
}

const DEFAULT_RESOLVE_TIMEOUT_MS = 12_000;

interface RegistryIndex {
  readonly validation: ManifestValidationResult;
  readonly sortedActs: readonly ActDefinition[];
  readonly actById: Map<ActId, ActDefinition>;
  readonly actBySlug: Map<string, ActDefinition>;
  readonly actIndexById: Map<ActId, number>;
  readonly chamberById: Map<ChamberId, ChamberManifestEntry>;
  readonly chamberBySlug: Map<string, ChamberManifestEntry>;
  readonly chambersByAct: Map<ActId, readonly ChamberManifestEntry[]>;
  readonly adjacencyByChamberId: Map<ChamberId, ChamberAdjacency>;
}

function buildIndex(
  actsSource: readonly ActDefinition[],
  chambersSource: readonly ChamberManifestEntry[]
): RegistryIndex {
  const validation = validateManifest(actsSource, chambersSource);

  const actById = new Map<ActId, ActDefinition>();
  const actBySlug = new Map<string, ActDefinition>();
  const actIndexById = new Map<ActId, number>();
  const chamberById = new Map<ChamberId, ChamberManifestEntry>();
  const chamberBySlug = new Map<string, ChamberManifestEntry>();
  const mutableChambersByAct = new Map<ActId, ChamberManifestEntry[]>();

  const sortedActs = [...actsSource].sort((a, b) => a.order - b.order);
  for (let i = 0; i < sortedActs.length; i += 1) {
    const act = sortedActs[i];
    if (!act) continue;
    actById.set(act.id, act);
    actBySlug.set(act.slug, act);
    actIndexById.set(act.id, i);
    mutableChambersByAct.set(act.id, []);
  }

  for (const entry of chambersSource) {
    chamberById.set(entry.meta.id, entry);
    chamberBySlug.set(entry.meta.slug, entry);
    const list = mutableChambersByAct.get(entry.meta.actId);
    if (list) {
      list.push(entry);
    } else {
      mutableChambersByAct.set(entry.meta.actId, [entry]);
    }
  }

  const chambersByAct = new Map<ActId, readonly ChamberManifestEntry[]>();
  const adjacencyByChamberId = new Map<ChamberId, ChamberAdjacency>();

  for (const [actId, list] of mutableChambersByAct.entries()) {
    list.sort((a, b) => a.meta.order - b.meta.order);
    chambersByAct.set(actId, list);
  }

  for (let actIndex = 0; actIndex < sortedActs.length; actIndex += 1) {
    const act = sortedActs[actIndex];
    if (!act) continue;
    const prevAct = actIndex > 0 ? sortedActs[actIndex - 1] ?? null : null;
    const nextAct = actIndex < sortedActs.length - 1 ? sortedActs[actIndex + 1] ?? null : null;
    const list = chambersByAct.get(act.id) ?? [];

    for (let i = 0; i < list.length; i += 1) {
      const current = list[i];
      if (!current) continue;
      const prev = i > 0 ? list[i - 1] ?? null : null;
      const next = i < list.length - 1 ? list[i + 1] ?? null : null;

      adjacencyByChamberId.set(current.meta.id, {
        prev,
        next,
        prevActId: prevAct?.id ?? null,
        nextActId: nextAct?.id ?? null,
        isFirstInAct: i === 0,
        isLastInAct: i === list.length - 1,
      });
    }
  }

  return {
    validation,
    sortedActs,
    actById,
    actBySlug,
    actIndexById,
    chamberById,
    chamberBySlug,
    chambersByAct,
    adjacencyByChamberId,
  };
}

export interface ExtendedChamberRegistry extends ChamberRegistry {
  evictModule(chamberId: ChamberId): boolean;
  clearModuleCache(): void;
  getCachedModuleCount(): number;
  preload(chamberId: ChamberId): void;
  getValidationResult(): ManifestValidationResult;
  createTopologyPort(): NavigationTopologyPort;
}

export interface CreateChamberRegistryOptions {
  readonly acts?: readonly ActDefinition[];
  readonly chambers?: readonly ChamberManifestEntry[];
}

export function createChamberRegistry(
  registryOptions?: CreateChamberRegistryOptions
): ExtendedChamberRegistry {
  const index = buildIndex(
    registryOptions?.acts ?? ACTS,
    registryOptions?.chambers ?? CHAMBER_MANIFEST
  );
  const moduleCache = new Map<ChamberId, ChamberModule>();
  const inFlightCache = new Map<ChamberId, Promise<ChamberModule>>();

  function getAct(actId: ActId): ActDefinition | undefined {
    return index.actById.get(actId);
  }

  function getActBySlug(slug: string): ActDefinition | undefined {
    return index.actBySlug.get(slug);
  }

  function listActs(): readonly ActDefinition[] {
    return index.sortedActs;
  }

  function getChamber(chamberId: ChamberId): ChamberManifestEntry | undefined {
    return index.chamberById.get(chamberId);
  }

  function getChamberBySlug(slug: string): ChamberManifestEntry | undefined {
    return index.chamberBySlug.get(slug);
  }

  function listChambersByAct(actId: ActId): readonly ChamberManifestEntry[] {
    return index.chambersByAct.get(actId) ?? [];
  }

  function getAdjacency(chamberId: ChamberId): ChamberAdjacency | undefined {
    return index.adjacencyByChamberId.get(chamberId);
  }

  function hasAct(actId: ActId): boolean {
    return index.actById.has(actId);
  }

  function hasChamber(chamberId: ChamberId): boolean {
    return index.chamberById.has(chamberId);
  }

  function raceResolveWithAbort(
    promise: Promise<ChamberModule>,
    chamberId: ChamberId,
    signal?: AbortSignal
  ): Promise<ChamberModule> {
    if (!signal) return promise;
    if (signal.aborted) {
      return Promise.reject(
        new ChamberResolutionError(
          'ABORTED',
          chamberId,
          `Chamber resolution aborted for "${chamberId}".`,
          signal.reason
        )
      );
    }

    return new Promise<ChamberModule>((resolvePromise, rejectPromise) => {
      const onAbort = () => {
        rejectPromise(
          new ChamberResolutionError(
            'ABORTED',
            chamberId,
            `Aborted loading chamber "${chamberId}".`,
            signal.reason
          )
        );
      };

      signal.addEventListener('abort', onAbort, { once: true });

      promise.then(
        (mod) => {
          signal.removeEventListener('abort', onAbort);
          resolvePromise(mod);
        },
        (error) => {
          signal.removeEventListener('abort', onAbort);
          rejectPromise(error);
        }
      );
    });
  }

  async function resolve(
    chamberId: ChamberId,
    options?: ResolveOptions
  ): Promise<ChamberModule> {
    if (options?.signal?.aborted) {
      throw new ChamberResolutionError(
        'ABORTED',
        chamberId,
        `Chamber resolution aborted for "${chamberId}".`,
        options.signal.reason
      );
    }

    const entry = index.chamberById.get(chamberId);
    if (!entry) {
      throw new ChamberResolutionError(
        'NOT_FOUND',
        chamberId,
        `Chamber "${chamberId}" is not registered in the manifest.`
      );
    }

    if (!options?.forceReload) {
      const cached = moduleCache.get(chamberId);
      if (cached) return cached;

      const inFlight = inFlightCache.get(chamberId);
      if (inFlight) return raceResolveWithAbort(inFlight, chamberId, options?.signal);
    }

    const timeoutMs = Math.max(100, options?.timeoutMs ?? DEFAULT_RESOLVE_TIMEOUT_MS);

    const loadPromise = new Promise<ChamberModule>((resolvePromise, rejectPromise) => {
      let settled = false;
      const timerId = setTimeout(() => {
        if (settled) return;
        settled = true;
        inFlightCache.delete(chamberId);
        rejectPromise(
          new ChamberResolutionError(
            'TIMEOUT',
            chamberId,
            `Timed out loading chamber "${chamberId}" after ${timeoutMs}ms.`
          )
        );
      }, timeoutMs);

      entry
        .load()
        .then((mod) => {
          if (settled) return;
          settled = true;
          clearTimeout(timerId);
          inFlightCache.delete(chamberId);

          if (!mod || typeof mod.default !== 'function') {
            rejectPromise(
              new ChamberResolutionError(
                'INVALID_MODULE',
                chamberId,
                `Chamber "${chamberId}" does not export a default component function.`
              )
            );
            return;
          }

          moduleCache.set(chamberId, mod);
          resolvePromise(mod);
        })
        .catch((error) => {
          if (settled) return;
          settled = true;
          clearTimeout(timerId);
          inFlightCache.delete(chamberId);
          rejectPromise(
            new ChamberResolutionError(
              'LOAD_FAILED',
              chamberId,
              `Failed to load chamber "${chamberId}".`,
              error
            )
          );
        });
    });

    inFlightCache.set(chamberId, loadPromise);
    return raceResolveWithAbort(loadPromise, chamberId, options?.signal);
  }

  function preload(chamberId: ChamberId): void {
    if (
      !index.chamberById.has(chamberId) ||
      moduleCache.has(chamberId) ||
      inFlightCache.has(chamberId)
    ) {
      return;
    }
    void resolve(chamberId).catch(() => {
      // Speculative preloads swallow errors silently; explicit resolve() surfaces errors.
    });
  }

  function evictModule(chamberId: ChamberId): boolean {
    return moduleCache.delete(chamberId);
  }

  function clearModuleCache(): void {
    moduleCache.clear();
  }

  function getCachedModuleCount(): number {
    return moduleCache.size;
  }

  function getValidationResult(): ManifestValidationResult {
    return index.validation;
  }

  function createTopologyPort(): NavigationTopologyPort {
    return {
      hasAct,
      hasChamber,
      getChamberActId(chamberId: ChamberId): ActId | undefined {
        return index.chamberById.get(chamberId)?.meta.actId;
      },
      getFirstActId(): ActId | undefined {
        return index.sortedActs[0]?.id;
      },
      getFirstChamberInAct(actId: ActId): ChamberId | undefined {
        return index.chambersByAct.get(actId)?.[0]?.meta.id;
      },
      getLastChamberInAct(actId: ActId): ChamberId | undefined {
        const list = index.chambersByAct.get(actId);
        return list && list.length > 0 ? list[list.length - 1]?.meta.id : undefined;
      },
      getNextActId(actId: ActId): ActId | undefined {
        const idx = index.actIndexById.get(actId);
        if (idx === undefined) return undefined;
        return index.sortedActs[idx + 1]?.id;
      },
      getPrevActId(actId: ActId): ActId | undefined {
        const idx = index.actIndexById.get(actId);
        if (idx === undefined || idx <= 0) return undefined;
        return index.sortedActs[idx - 1]?.id;
      },
      getNextStep(chamberId: ChamberId): PalaceLocation | undefined {
        const adj = index.adjacencyByChamberId.get(chamberId);
        if (!adj) return undefined;
        if (adj.next) {
          return {
            level: 'chamber',
            actId: adj.next.meta.actId,
            chamberId: adj.next.meta.id,
          };
        }
        if (adj.nextActId) {
          return { level: 'corridor', actId: adj.nextActId };
        }
        return { level: 'courtyard' };
      },
      getPrevStep(chamberId: ChamberId): PalaceLocation | undefined {
        const entry = index.chamberById.get(chamberId);
        const adj = index.adjacencyByChamberId.get(chamberId);
        if (!entry || !adj) return undefined;
        if (adj.prev) {
          return {
            level: 'chamber',
            actId: adj.prev.meta.actId,
            chamberId: adj.prev.meta.id,
          };
        }
        return { level: 'corridor', actId: entry.meta.actId };
      },
    };
  }

  return {
    get count(): number {
      return index.chamberById.size;
    },
    getAct,
    getActBySlug,
    listActs,
    getChamber,
    getChamberBySlug,
    listChambersByAct,
    getAdjacency,
    hasAct,
    hasChamber,
    resolve,
    preload,
    evictModule,
    clearModuleCache,
    getCachedModuleCount,
    getValidationResult,
    createTopologyPort,
  };
}

export const chamberRegistry = createChamberRegistry();
