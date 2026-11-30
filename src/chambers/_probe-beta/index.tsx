'use client';

import { useEffect, useState } from 'react';
import type {
  ChamberLifecycleHooks,
  ChamberMetadata,
  ChamberMountProps,
} from '@core/contracts/chamber';

export const meta: Partial<ChamberMetadata> = {
  id: '_probe-beta',
  actId: 'act-2',
  slug: 'probe-beta',
  order: 0,
  titleKey: 'chamber.probeBeta.title',
};

export const lifecycle: ChamberLifecycleHooks = {
  onMount: () => {
    // Diagnostic mount hook for Act 2 entry chamber.
  },
  onDispose: () => {
    // Diagnostic dispose hook for Act 2 entry chamber.
  },
};

export default function ProbeBetaChamber({
  chamberId,
  actId,
  capabilities,
  bus,
  onReady,
  onComplete,
  onError,
}: ChamberMountProps) {
  const [shouldCrash, setShouldCrash] = useState(false);
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    onReady?.();
  }, [onReady]);

  if (shouldCrash) {
    throw new Error(`Simulated render crash inside chamber "${chamberId}"`);
  }

  const handleComplete = () => {
    setCompleted(true);
    bus.emit('chamber:completed', { chamberId, actId });
    onComplete?.();
  };

  const handleAsyncError = () => {
    const err = new Error(`Simulated runtime error reported by "${chamberId}"`);
    onError?.(err);
  };

  return (
    <section
      data-chamber-id={chamberId}
      data-act-id={actId}
      className="border border-current/25 p-[var(--fluid-space-sm)] font-mono text-[length:var(--fluid-text-xs)]"
    >
      <div>
        <strong>Probe Beta Mounted:</strong> {chamberId} in {actId} (cross-Act jump &amp; fault test)
      </div>
      <div>
        <strong>Viewport:</strong> {capabilities.viewportWidth}x{capabilities.viewportHeight} (
        {capabilities.viewportClass})
      </div>
      <div>
        <strong>Status:</strong> {completed ? 'completed' : 'active'}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleComplete}
          className="cursor-pointer border border-current px-2 py-1"
        >
          Mark Probe Beta Complete
        </button>
        <button
          type="button"
          onClick={() => setShouldCrash(true)}
          className="cursor-pointer border border-current px-2 py-1"
        >
          Trigger Render Crash (ErrorBoundary Test)
        </button>
        <button
          type="button"
          onClick={handleAsyncError}
          className="cursor-pointer border border-current px-2 py-1"
        >
          Trigger Reported Runtime Error
        </button>
      </div>
    </section>
  );
}
