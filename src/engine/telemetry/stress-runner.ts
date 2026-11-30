import type { ActId, ChamberId, SandboxMetrics } from '@core/contracts/chamber';
import type { TeleportTarget } from '@core/contracts/navigation';
import type { SlidingWindowSnapshot } from '@core/contracts/streaming';
import type {
  StressAssertionResult,
  StressBenchmarkReport,
  StressProgressUpdate,
} from '@core/contracts/telemetry';
import { coreEventBus } from '@core/events/bus';
import type { ExtendedChamberRegistry } from '@registry/resolver';

export interface CertificationController {
  teleportTo(target: TeleportTarget): void;
  getCurrentSlidingWindow(): SlidingWindowSnapshot;
}

export interface RunCertificationOptions {
  readonly controller: CertificationController;
  readonly registry: ExtendedChamberRegistry;
  readonly onProgress?: (update: StressProgressUpdate) => void;
  readonly signal?: AbortSignal;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForChamberMount(
  expectedChamberId: ChamberId,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }

    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      unsub();
      signal?.removeEventListener('abort', onAbort);
      resolve(false);
    }, timeoutMs);

    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unsub();
      resolve(false);
    };

    const unsub = coreEventBus.on('chamber:mounted', (payload) => {
      if (payload.chamberId !== expectedChamberId || settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      unsub();
      resolve(true);
    });

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function collectStressTargets(
  registry: ExtendedChamberRegistry
): Array<{ readonly actId: ActId; readonly chamberId: ChamberId }> {
  const targets: Array<{ readonly actId: ActId; readonly chamberId: ChamberId }> = [];
  for (const act of registry.listActs()) {
    for (const entry of registry.listChambersByAct(act.id)) {
      if (entry.meta.id.startsWith('stress-')) {
        targets.push({ actId: entry.meta.actId, chamberId: entry.meta.id });
      }
    }
  }
  return targets;
}

function measureResponsiveStage(): {
  readonly ok: boolean;
  readonly detail: string;
} {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { ok: false, detail: 'DOM unavailable' };
  }
  const el = document.querySelector('[data-stage-root="true"]');
  if (!el) {
    return { ok: false, detail: 'Missing [data-stage-root="true"] element' };
  }
  const styles = window.getComputedStyle(el);
  const stageWidth = styles.getPropertyValue('--stage-width').trim();
  const stageHeight = styles.getPropertyValue('--stage-height').trim();
  const stageScale = Number(styles.getPropertyValue('--stage-scale').trim());
  const scrollWidth = document.documentElement.scrollWidth;
  const innerWidth = window.innerWidth;
  const noHorizontalOverflow = scrollWidth <= innerWidth;

  const validProps =
    stageWidth.endsWith('px') &&
    stageHeight.endsWith('px') &&
    Number.isFinite(stageScale) &&
    stageScale > 0;

  return {
    ok: validProps && noHorizontalOverflow,
    detail: `width=${stageWidth}, height=${stageHeight}, scale=${stageScale}, scrollWidth=${scrollWidth}/${innerWidth}`,
  };
}

export async function runArchitectureCertification({
  controller,
  registry,
  onProgress,
  signal,
}: RunCertificationOptions): Promise<StressBenchmarkReport> {
  const startedAt = Date.now();
  const perfStart = performance.now();
  const assertions: StressAssertionResult[] = [];

  const stressTargets = collectStressTargets(registry);
  const stormJumps = 25;
  const totalSteps = stressTargets.length + stormJumps + 2;

  let peakWarmEntries = controller.getCurrentSlidingWindow().warmEntries.length;
  let peakRegistryCachedModules = registry.getCachedModuleCount();
  let maxObservedSandboxActive = 0;
  let lastDisposedMetrics: SandboxMetrics | null = null;
  let sandboxLeakEvents = 0;
  let unhandledRejections = 0;
  let staleCommitErrors = 0;
  let totalAbortedPrefetches = 0;
  let totalEvictedEntries = 0;
  let baselineAborted = controller.getCurrentSlidingWindow().totalAborted;
  let baselineEvicted = controller.getCurrentSlidingWindow().totalEvicted;

  const scope = coreEventBus.createScope();
  scope.on('streaming:window-updated', (snap) => {
    peakWarmEntries = Math.max(peakWarmEntries, snap.warmEntries.length);
    peakRegistryCachedModules = Math.max(
      peakRegistryCachedModules,
      registry.getCachedModuleCount()
    );
    totalAbortedPrefetches = Math.max(0, snap.totalAborted - baselineAborted);
    totalEvictedEntries = Math.max(0, snap.totalEvicted - baselineEvicted);
  });
  scope.on('sandbox:metrics', (metrics) => {
    if (!metrics.isDisposed) {
      maxObservedSandboxActive = Math.max(maxObservedSandboxActive, metrics.activeCount);
    }
  });
  scope.on('sandbox:disposed', (metrics) => {
    lastDisposedMetrics = metrics;
    if (metrics.activeCount !== 0 || metrics.leakDetected) {
      sandboxLeakEvents += 1;
    }
  });
  scope.on('chamber:error', () => {
    staleCommitErrors += 1;
  });

  const onUnhandledRejection = () => {
    unhandledRejections += 1;
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('unhandledrejection', onUnhandledRejection);
  }

  try {
    // 1. Manifest, O(1) 10k Lookup & Stage Integrity
    const validationStart = performance.now();
    const validation = registry.getValidationResult();
    assertions.push({
      id: 'manifest-50-chambers',
      name: 'Manifest integrity & 50+ registered chambers',
      passed: validation.valid && stressTargets.length === 50,
      actual: `valid=${validation.valid}, stressCount=${stressTargets.length}, total=${registry.count}`,
      expected: 'valid=true, stressCount=50',
      durationMs: Math.round((performance.now() - validationStart) * 100) / 100,
    });

    const lookupStart = performance.now();
    let lookupHits = 0;
    for (let k = 0; k < 10_000; k += 1) {
      const target = stressTargets[k % stressTargets.length];
      if (target && registry.getChamber(target.chamberId) && registry.getAdjacency(target.chamberId)) {
        lookupHits += 1;
      }
    }
    const registryLookup10kMs = Math.round((performance.now() - lookupStart) * 100) / 100;
    assertions.push({
      id: 'o1-registry-10k',
      name: '10,000 O(1) Map registry & adjacency lookups (< 15ms)',
      passed: lookupHits === 10_000 && registryLookup10kMs < 15,
      actual: `${registryLookup10kMs}ms (${lookupHits}/10000 hits)`,
      expected: '< 15ms (10000/10000 hits)',
      durationMs: registryLookup10kMs,
    });

    const stageStart = performance.now();
    const stageProbe = measureResponsiveStage();
    assertions.push({
      id: 'responsive-stage-bounds',
      name: 'ResponsiveStage CSS tokens & zero horizontal overflow',
      passed: stageProbe.ok,
      actual: stageProbe.detail,
      expected: '--stage-width/height/scale valid & scrollWidth <= innerWidth',
      durationMs: Math.round((performance.now() - stageStart) * 100) / 100,
    });

    // 2. Full 50-chamber sequential crawl
    const crawlStart = performance.now();
    let sequentialCrawlCount = 0;

    for (let i = 0; i < stressTargets.length; i += 1) {
      if (signal?.aborted) break;
      const target = stressTargets[i];
      if (!target) continue;

      onProgress?.({
        phase: 'Sequential 50-Chamber Crawl',
        completedSteps: i + 1,
        totalSteps,
        currentChamberId: target.chamberId,
      });

      const mountPromise = waitForChamberMount(target.chamberId, 1500, signal);
      controller.teleportTo({
        level: 'chamber',
        actId: target.actId,
        chamberId: target.chamberId,
      });

      const mounted = await mountPromise;
      if (mounted) {
        sequentialCrawlCount += 1;
      }
      // Allow React + stub effect a brief frame to register resources
      await waitMs(18);
      peakRegistryCachedModules = Math.max(
        peakRegistryCachedModules,
        registry.getCachedModuleCount()
      );
    }

    assertions.push({
      id: 'sequential-50-crawl',
      name: 'Sequential 50-chamber mount & teardown crawl',
      passed: sequentialCrawlCount === stressTargets.length,
      actual: `${sequentialCrawlCount}/${stressTargets.length} mounted`,
      expected: `${stressTargets.length}/${stressTargets.length} mounted`,
      durationMs: Math.round((performance.now() - crawlStart) * 100) / 100,
    });

    // 3. Chaotic rapid teleportation storm (35ms-75ms intervals)
    const stormStart = performance.now();
    baselineAborted = controller.getCurrentSlidingWindow().totalAborted;
    baselineEvicted = controller.getCurrentSlidingWindow().totalEvicted;
    totalAbortedPrefetches = 0;
    totalEvictedEntries = 0;

    const stormIndices = [0, 49, 12, 37, 5, 28, 41, 19, 3, 45, 22, 9, 33, 14, 48, 7, 26, 39, 1, 44, 17, 31, 6, 24, 49];
    for (let s = 0; s < stormJumps; s += 1) {
      if (signal?.aborted) break;
      const idx = stormIndices[s % stormIndices.length] ?? 0;
      const target = stressTargets[idx];
      if (!target) continue;

      onProgress?.({
        phase: 'Teleportation Storm (35-70ms)',
        completedSteps: stressTargets.length + s + 1,
        totalSteps,
        currentChamberId: target.chamberId,
      });

      controller.teleportTo({
        level: 'chamber',
        actId: target.actId,
        chamberId: target.chamberId,
      });

      const jitterDelay = 35 + ((s * 17) % 36);
      await waitMs(jitterDelay);
    }

    assertions.push({
      id: 'teleport-storm-races',
      name: 'Rapid teleportation storm (zero unhandled rejections / stale errors)',
      passed: unhandledRejections === 0 && staleCommitErrors === 0,
      actual: `rejections=${unhandledRejections}, errors=${staleCommitErrors}, aborted=${totalAbortedPrefetches}`,
      expected: 'rejections=0, errors=0',
      durationMs: Math.round((performance.now() - stormStart) * 100) / 100,
    });

    // 4. Exit to courtyard & verify O(1) memory & zero sandbox leaks
    const exitStart = performance.now();
    onProgress?.({
      phase: 'Exit Reclamation & Leak Audit',
      completedSteps: totalSteps,
      totalSteps,
    });

    controller.teleportTo({ level: 'courtyard' });
    await waitMs(120);

    const finalSnap = controller.getCurrentSlidingWindow();
    peakWarmEntries = Math.max(peakWarmEntries, finalSnap.warmEntries.length);
    const finalSandboxActiveAfterExit = lastDisposedMetrics
      ? (lastDisposedMetrics as SandboxMetrics).activeCount
      : 0;

    assertions.push({
      id: 'bounded-sliding-window',
      name: 'Bounded O(1) sliding window (<= 4 warm entries)',
      passed: peakWarmEntries <= 4,
      actual: `peakWarm=${peakWarmEntries}, peakRegCached=${peakRegistryCachedModules}, evicted=${totalEvictedEntries}`,
      expected: 'peakWarm <= 4',
      durationMs: Math.round((performance.now() - exitStart) * 100) / 100,
    });

    assertions.push({
      id: 'zero-sandbox-leaks',
      name: 'Deterministic LIFO ChamberSandbox disposal (active === 0)',
      passed:
        maxObservedSandboxActive > 0 &&
        finalSandboxActiveAfterExit === 0 &&
        sandboxLeakEvents === 0,
      actual: `maxActive=${maxObservedSandboxActive}, finalActive=${finalSandboxActiveAfterExit}, leakEvents=${sandboxLeakEvents}`,
      expected: 'maxActive > 0, finalActive=0, leakEvents=0',
      durationMs: Math.round((performance.now() - exitStart) * 100) / 100,
    });

    const finishedAt = Date.now();
    const allPassed = assertions.every((a) => a.passed);

    return {
      status: allPassed ? 'certified' : 'failed',
      startedAt,
      finishedAt,
      durationMs: Math.round((performance.now() - perfStart) * 100) / 100,
      totalRegisteredChambers: registry.count,
      stressChambersVisited: sequentialCrawlCount,
      sequentialCrawlCount,
      teleportStormCount: stormJumps,
      peakWarmEntries,
      peakRegistryCachedModules,
      maxObservedSandboxActive,
      finalSandboxActiveAfterExit,
      totalAbortedPrefetches,
      totalEvictedEntries,
      unhandledRejections,
      staleCommitErrors,
      registryLookup10kMs,
      assertions,
    };
  } finally {
    scope.dispose();
    if (typeof window !== 'undefined') {
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    }
  }
}
