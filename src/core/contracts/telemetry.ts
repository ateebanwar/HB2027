export type PhaseCertificationStatus = 'idle' | 'running' | 'certified' | 'failed';

export interface StressAssertionResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly actual: string;
  readonly expected: string;
  readonly durationMs: number;
}

export interface StressBenchmarkReport {
  readonly status: Exclude<PhaseCertificationStatus, 'idle' | 'running'>;
  readonly startedAt: number;
  readonly finishedAt: number;
  readonly durationMs: number;
  readonly totalRegisteredChambers: number;
  readonly stressChambersVisited: number;
  readonly sequentialCrawlCount: number;
  readonly teleportStormCount: number;
  readonly peakWarmEntries: number;
  readonly peakRegistryCachedModules: number;
  readonly maxObservedSandboxActive: number;
  readonly finalSandboxActiveAfterExit: number;
  readonly totalAbortedPrefetches: number;
  readonly totalEvictedEntries: number;
  readonly unhandledRejections: number;
  readonly staleCommitErrors: number;
  readonly registryLookup10kMs: number;
  readonly assertions: readonly StressAssertionResult[];
}

export interface StressProgressUpdate {
  readonly phase: string;
  readonly completedSteps: number;
  readonly totalSteps: number;
  readonly currentChamberId?: string;
}
