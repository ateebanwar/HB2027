'use client';

import { useEffect, useState } from 'react';
import type {
  ChamberLifecycleHooks,
  ChamberMetadata,
  ChamberMountProps,
} from '@core/contracts/chamber';

export const meta: Partial<ChamberMetadata> = {
  id: '_probe-delta',
  actId: 'act-3',
  slug: 'probe-delta',
  order: 0,
  titleKey: 'chamber.probeDelta.title',
};

export const lifecycle: ChamberLifecycleHooks = {
  onMount: () => {},
  onDispose: () => {},
};

export default function ProbeDeltaChamber({
  chamberId,
  actId,
  capabilities,
  bus,
  onReady,
  onComplete,
}: ChamberMountProps) {
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    onReady?.();
  }, [onReady]);

  const handleComplete = () => {
    setCompleted(true);
    bus.emit('chamber:completed', { chamberId, actId });
    onComplete?.();
  };

  return (
    <section
      data-chamber-id={chamberId}
      data-act-id={actId}
      className="border border-current/25 p-[var(--fluid-space-sm)] font-mono text-[length:var(--fluid-text-xs)]"
    >
      <div>
        <strong>Probe Delta Mounted:</strong> {chamberId} in {actId} (Act 3 entry chamber)
      </div>
      <div>
        <strong>Viewport:</strong> {capabilities.viewportWidth}x{capabilities.viewportHeight} (
        {capabilities.viewportClass}) | <strong>Status:</strong>{' '}
        {completed ? 'completed' : 'active'}
      </div>
      <div className="mt-2">
        <button
          type="button"
          onClick={handleComplete}
          className="cursor-pointer border border-current px-2 py-1"
        >
          Mark Probe Delta Complete
        </button>
      </div>
    </section>
  );
}
