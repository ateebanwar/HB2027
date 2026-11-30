import type { HeavyLibraryId } from '@core/contracts/chamber';

export type LibraryGuardErrorCode = 'TIMEOUT' | 'LOAD_FAILED' | 'ABORTED';

export class LibraryGuardError extends Error {
  public readonly code: LibraryGuardErrorCode;
  public readonly libraryId: HeavyLibraryId;

  constructor(
    code: LibraryGuardErrorCode,
    libraryId: HeavyLibraryId,
    message: string,
    cause?: unknown
  ) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = 'LibraryGuardError';
    this.code = code;
    this.libraryId = libraryId;
  }
}

export interface LibraryLoadOptions {
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
  readonly forceReload?: boolean;
}

export type LibraryStatus = 'unloaded' | 'loading' | 'loaded' | 'error';

interface CacheEntry<T = unknown> {
  status: LibraryStatus;
  module?: T;
  inFlight?: Promise<T>;
  loadedAt?: number;
  lastError?: LibraryGuardError;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const libraryCache = new Map<HeavyLibraryId, CacheEntry>();

function raceWithAbort<T>(promise: Promise<T>, id: HeavyLibraryId, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(
      new LibraryGuardError('ABORTED', id, `Aborted loading isolated library "${id}".`, signal.reason)
    );
  }

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(
        new LibraryGuardError(
          'ABORTED',
          id,
          `Aborted loading isolated library "${id}".`,
          signal.reason
        )
      );
    };

    signal.addEventListener('abort', onAbort, { once: true });

    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      }
    );
  });
}

export async function loadIsolatedLibrary<TModule>(
  id: HeavyLibraryId,
  loader: () => Promise<TModule>,
  options?: LibraryLoadOptions
): Promise<TModule> {
  const signal = options?.signal;
  if (signal?.aborted) {
    throw new LibraryGuardError(
      'ABORTED',
      id,
      `Aborted before loading isolated library "${id}".`,
      signal.reason
    );
  }

  const existing = libraryCache.get(id) as CacheEntry<TModule> | undefined;

  if (!options?.forceReload && existing) {
    if (existing.status === 'loaded' && existing.module !== undefined) {
      return existing.module;
    }
    if (existing.status === 'loading' && existing.inFlight) {
      return raceWithAbort(existing.inFlight, id, signal);
    }
  }

  const timeoutMs = Math.max(100, options?.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  const inFlight = new Promise<TModule>((resolve, reject) => {
    let settled = false;
    const timerId = setTimeout(() => {
      if (settled) return;
      settled = true;
      const timeoutError = new LibraryGuardError(
        'TIMEOUT',
        id,
        `Timed out after ${timeoutMs}ms while loading isolated library "${id}".`
      );
      libraryCache.set(id, { status: 'error', lastError: timeoutError });
      reject(timeoutError);
    }, timeoutMs);

    Promise.resolve()
      .then(() => loader())
      .then(
        (mod) => {
          if (settled) return;
          settled = true;
          clearTimeout(timerId);
          libraryCache.set(id, {
            status: 'loaded',
            module: mod,
            loadedAt: Date.now(),
          });
          resolve(mod);
        },
        (error) => {
          if (settled) return;
          settled = true;
          clearTimeout(timerId);
          const loadError =
            error instanceof LibraryGuardError
              ? error
              : new LibraryGuardError(
                  'LOAD_FAILED',
                  id,
                  `Failed to load isolated library "${id}".`,
                  error
                );
          libraryCache.set(id, { status: 'error', lastError: loadError });
          reject(loadError);
        }
      );
  });

  libraryCache.set(id, { status: 'loading', inFlight });

  return raceWithAbort(inFlight, id, signal);
}

export function getLibraryStatus(id: HeavyLibraryId): LibraryStatus {
  return libraryCache.get(id)?.status ?? 'unloaded';
}

export function listLoadedLibraries(): readonly HeavyLibraryId[] {
  const loaded: HeavyLibraryId[] = [];
  for (const [id, entry] of libraryCache.entries()) {
    if (entry.status === 'loaded') {
      loaded.push(id);
    }
  }
  return loaded;
}

export function evictLibrary(id: HeavyLibraryId): boolean {
  return libraryCache.delete(id);
}

export function clearLibraryCache(): void {
  libraryCache.clear();
}
