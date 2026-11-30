import { createElement, type ComponentType } from 'react';
import type { ChamberMountProps } from '@core/contracts/chamber';
import type { ArchetypeId, ChamberBlueprint } from '@core/contracts/blueprint';
import { analyzeUrduText } from '@core/typography/urdu-metrics';

export interface ArchetypeRendererProps<TConfig = Record<string, unknown>> {
  readonly blueprint: ChamberBlueprint<TConfig>;
  readonly mountProps: ChamberMountProps;
}

export type ArchetypeComponent<TConfig = Record<string, unknown>> = ComponentType<
  ArchetypeRendererProps<TConfig>
>;

export interface ArchetypeModule<TConfig = Record<string, unknown>> {
  readonly default: ArchetypeComponent<TConfig>;
  readonly isFallback?: boolean;
}

export type ArchetypeLoader<TConfig = Record<string, unknown>> = () => Promise<
  ArchetypeModule<TConfig>
>;

function FallbackDiagnosticArchetype({ blueprint, mountProps }: ArchetypeRendererProps) {
  const combinedUrdu = `${blueprint.couplet.misraFirst} ${blueprint.couplet.misraSecond}`;
  const metrics = analyzeUrduText(combinedUrdu);

  return createElement(
    'div',
    {
      'data-archetype-fallback': blueprint.archetypeId,
      'data-chamber-id': blueprint.chamberId,
      className: 'border border-current/25 p-2 font-mono text-xs',
    },
    createElement(
      'div',
      null,
      `Fallback Archetype Renderer: ${blueprint.archetypeId} for ${blueprint.chamberId} (${mountProps.actId})`
    ),
    createElement(
      'div',
      null,
      `Urdu Metrics: dir=${metrics.dir}, lineHeight=${metrics.recommendedLineHeight}, codepoints=${metrics.uniqueCodepoints.length}`
    ),
    createElement('div', null, `Config: ${JSON.stringify(blueprint.config)}`)
  );
}

const FALLBACK_MODULE: ArchetypeModule = {
  default: FallbackDiagnosticArchetype,
  isFallback: true,
};

export interface ArchetypeRegistry {
  registerArchetype<TConfig = Record<string, unknown>>(
    id: ArchetypeId,
    loader: ArchetypeLoader<TConfig>
  ): void;
  hasArchetype(id: ArchetypeId): boolean;
  listRegisteredArchetypes(): readonly ArchetypeId[];
  resolveArchetype(
    id: ArchetypeId,
    options?: { readonly signal?: AbortSignal }
  ): Promise<ArchetypeModule>;
  evictArchetype(id: ArchetypeId): boolean;
  clearArchetypeCache(): void;
}

export function createArchetypeRegistry(): ArchetypeRegistry {
  const loaders = new Map<ArchetypeId, ArchetypeLoader>();
  const cache = new Map<ArchetypeId, ArchetypeModule>();
  const inFlight = new Map<ArchetypeId, Promise<ArchetypeModule>>();

  function registerArchetype<TConfig = Record<string, unknown>>(
    id: ArchetypeId,
    loader: ArchetypeLoader<TConfig>
  ): void {
    loaders.set(id, loader as ArchetypeLoader);
    cache.delete(id);
  }

  function hasArchetype(id: ArchetypeId): boolean {
    return loaders.has(id);
  }

  function listRegisteredArchetypes(): readonly ArchetypeId[] {
    return Array.from(loaders.keys());
  }

  async function resolveArchetype(
    id: ArchetypeId,
    options?: { readonly signal?: AbortSignal }
  ): Promise<ArchetypeModule> {
    if (options?.signal?.aborted) {
      throw new Error(`Aborted resolving archetype "${id}".`);
    }

    const cached = cache.get(id);
    if (cached) return cached;

    const loader = loaders.get(id);
    if (!loader) {
      return FALLBACK_MODULE;
    }

    const pending = inFlight.get(id);
    if (pending) return pending;

    const promise = loader()
      .then((mod) => {
        inFlight.delete(id);
        if (!mod || typeof mod.default !== 'function') {
          return FALLBACK_MODULE;
        }
        cache.set(id, mod);
        return mod;
      })
      .catch(() => {
        inFlight.delete(id);
        return FALLBACK_MODULE;
      });

    inFlight.set(id, promise);
    return promise;
  }

  function evictArchetype(id: ArchetypeId): boolean {
    return cache.delete(id);
  }

  function clearArchetypeCache(): void {
    cache.clear();
  }

  return {
    registerArchetype,
    hasArchetype,
    listRegisteredArchetypes,
    resolveArchetype,
    evictArchetype,
    clearArchetypeCache,
  };
}

export const archetypeRegistry = createArchetypeRegistry();

export function registerArchetype<TConfig = Record<string, unknown>>(
  id: ArchetypeId,
  loader: ArchetypeLoader<TConfig>
): void {
  archetypeRegistry.registerArchetype(id, loader);
}
