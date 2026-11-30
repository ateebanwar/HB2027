import type {
  ActDefinition,
  ActId,
  ChamberManifestEntry,
  ChamberModule,
} from '@core/contracts/chamber';

export const ENABLE_STRESS_CHAMBERS = true;

const STRESS_CHAMBERS_PER_ACT = 10;

const STRESS_LOADERS: Record<ActId, () => Promise<ChamberModule>> = {
  'act-1': () => import('@chambers/_stress/chunk-act-1'),
  'act-2': () => import('@chambers/_stress/chunk-act-2'),
  'act-3': () => import('@chambers/_stress/chunk-act-3'),
  'act-4': () => import('@chambers/_stress/chunk-act-4'),
  'act-5': () => import('@chambers/_stress/chunk-act-5'),
};

function buildStressIdsForAct(actOrder: number): string[] {
  if (!ENABLE_STRESS_CHAMBERS) return [];
  const ids: string[] = [];
  for (let i = 1; i <= STRESS_CHAMBERS_PER_ACT; i += 1) {
    const num = String(i).padStart(2, '0');
    ids.push(`stress-${actOrder}-${num}`);
  }
  return ids;
}

function buildStressManifestEntries(): ChamberManifestEntry[] {
  if (!ENABLE_STRESS_CHAMBERS) return [];
  const entries: ChamberManifestEntry[] = [];

  for (let actOrder = 1; actOrder <= 5; actOrder += 1) {
    const actId: ActId = `act-${actOrder}`;
    const loader = STRESS_LOADERS[actId];
    if (!loader) continue;

    for (let i = 1; i <= STRESS_CHAMBERS_PER_ACT; i += 1) {
      const num = String(i).padStart(2, '0');
      const id = `stress-${actOrder}-${num}`;
      entries.push({
        meta: {
          id,
          actId,
          slug: id,
          order: 100 + i,
          titleKey: `chamber.stress.${actOrder}.${num}`,
          capabilities: {
            requiresWebGL: false,
            supportsReducedMotion: true,
            recommendedTier: 'balanced',
            heavyLibraries: ['three'],
            supportedOrientations: ['portrait', 'landscape'],
          },
          estimatedChunkKb: 4,
          preloadHint: 'adjacent',
          assetHints: [
            {
              key: `stress-lut-${actOrder}-${num}`,
              kind: 'shader',
              priority: 'normal',
            },
          ],
        },
        load: loader,
      });
    }
  }

  return entries;
}

export const ACTS: readonly ActDefinition[] = [
  {
    id: 'act-1',
    order: 1,
    slug: 'threshold',
    titleKey: 'act.1.title',
    subtitleKey: 'act.1.subtitle',
    chamberIds: ['_template', '_probe-alpha', ...buildStressIdsForAct(1)],
  },
  {
    id: 'act-2',
    order: 2,
    slug: 'celestial',
    titleKey: 'act.2.title',
    subtitleKey: 'act.2.subtitle',
    chamberIds: ['_probe-beta', '_probe-gamma', ...buildStressIdsForAct(2)],
  },
  {
    id: 'act-3',
    order: 3,
    slug: 'elemental',
    titleKey: 'act.3.title',
    subtitleKey: 'act.3.subtitle',
    chamberIds: ['_probe-delta', ...buildStressIdsForAct(3)],
  },
  {
    id: 'act-4',
    order: 4,
    slug: 'mirrors',
    titleKey: 'act.4.title',
    subtitleKey: 'act.4.subtitle',
    chamberIds: [...buildStressIdsForAct(4)],
  },
  {
    id: 'act-5',
    order: 5,
    slug: 'sanctum',
    titleKey: 'act.5.title',
    subtitleKey: 'act.5.subtitle',
    chamberIds: [...buildStressIdsForAct(5)],
  },
];

const PROBE_CHAMBERS: readonly ChamberManifestEntry[] = [
  {
    meta: {
      id: '_template',
      actId: 'act-1',
      slug: 'template',
      order: 0,
      titleKey: 'chamber.template.title',
      capabilities: {
        requiresWebGL: false,
        supportsReducedMotion: true,
        recommendedTier: 'minimal',
        heavyLibraries: [],
        supportedOrientations: ['portrait', 'landscape'],
      },
      estimatedChunkKb: 2,
      preloadHint: 'none',
    },
    load: () => import('@chambers/_template'),
  },
  {
    meta: {
      id: '_probe-alpha',
      actId: 'act-1',
      slug: 'probe-alpha',
      order: 1,
      titleKey: 'chamber.probeAlpha.title',
      capabilities: {
        requiresWebGL: false,
        supportsReducedMotion: true,
        recommendedTier: 'minimal',
        heavyLibraries: [],
        supportedOrientations: ['portrait', 'landscape'],
      },
      estimatedChunkKb: 2,
      preloadHint: 'adjacent',
      assetHints: [{ key: 'alpha-pulse-grid', kind: 'data', priority: 'normal' }],
    },
    load: () => import('@chambers/_probe-alpha'),
  },
  {
    meta: {
      id: '_probe-beta',
      actId: 'act-2',
      slug: 'probe-beta',
      order: 0,
      titleKey: 'chamber.probeBeta.title',
      capabilities: {
        requiresWebGL: false,
        supportsReducedMotion: true,
        recommendedTier: 'minimal',
        heavyLibraries: [],
        supportedOrientations: ['portrait', 'landscape'],
      },
      estimatedChunkKb: 2,
      preloadHint: 'adjacent',
      assetHints: [{ key: 'beta-fault-probe', kind: 'data', priority: 'low' }],
    },
    load: () => import('@chambers/_probe-beta'),
  },
  {
    meta: {
      id: '_probe-gamma',
      actId: 'act-2',
      slug: 'probe-gamma',
      order: 1,
      titleKey: 'chamber.probeGamma.title',
      capabilities: {
        requiresWebGL: false,
        supportsReducedMotion: true,
        recommendedTier: 'minimal',
        heavyLibraries: [],
        supportedOrientations: ['portrait', 'landscape'],
      },
      estimatedChunkKb: 2,
      preloadHint: 'adjacent',
      assetHints: [
        { key: 'gamma-shader-lut', kind: 'shader', priority: 'normal' },
        { key: 'gamma-geometry-index', kind: 'data', priority: 'low' },
      ],
    },
    load: () => import('@chambers/_probe-gamma'),
  },
  {
    meta: {
      id: '_probe-delta',
      actId: 'act-3',
      slug: 'probe-delta',
      order: 0,
      titleKey: 'chamber.probeDelta.title',
      capabilities: {
        requiresWebGL: false,
        supportsReducedMotion: true,
        recommendedTier: 'minimal',
        heavyLibraries: [],
        supportedOrientations: ['portrait', 'landscape'],
      },
      estimatedChunkKb: 2,
      preloadHint: 'adjacent',
      assetHints: [{ key: 'delta-ambient-cue', kind: 'audio', priority: 'low' }],
    },
    load: () => import('@chambers/_probe-delta'),
  },
];

export const CHAMBER_MANIFEST: readonly ChamberManifestEntry[] = [
  ...PROBE_CHAMBERS,
  ...buildStressManifestEntries(),
];
