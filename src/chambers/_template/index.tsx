'use client';

import { useEffect, useState } from 'react';
import type {
  ChamberLifecycleHooks,
  ChamberMetadata,
  ChamberMountProps,
} from '@core/contracts/chamber';

export const meta: Partial<ChamberMetadata> = {
  id: '_template',
  actId: 'act-1',
  slug: 'template',
  order: 0,
  titleKey: 'chamber.template.title',
};

export const lifecycle: ChamberLifecycleHooks = {
  onMount: () => {
    // Lifecycle hook placeholder for future chamber orchestration.
  },
  onDispose: () => {
    // Cleanup hook placeholder for future chamber orchestration.
  },
};

export default function TemplateChamber({
  chamberId,
  actId,
  capabilities,
  bus,
  onReady,
}: ChamberMountProps) {
  const [lastPingTimestamp, setLastPingTimestamp] = useState<number | null>(null);

  useEffect(() => {
    const unsubscribe = bus.on('diagnostic:ping', (payload) => {
      setLastPingTimestamp(payload.timestamp);
    });

    onReady?.();

    return () => {
      unsubscribe();
    };
  }, [bus, onReady]);

  const handleEmitPing = () => {
    bus.emit('diagnostic:ping', {
      source: `chamber:${chamberId}`,
      timestamp: Date.now(),
    });
  };

  return (
    <section
      data-chamber-id={chamberId}
      data-act-id={actId}
      className="border border-current/25 p-[var(--fluid-space-sm)] font-mono text-[length:var(--fluid-text-xs)]"
    >
      <div>
        <strong>Chamber Module Mounted:</strong> {chamberId} ({actId})
      </div>
      <div>
        <strong>Viewport Snapshot:</strong> {capabilities.viewportWidth}x
        {capabilities.viewportHeight} ({capabilities.viewportClass}, DPR {capabilities.dpr})
      </div>
      <div>
        <strong>Last Scoped Bus Ping:</strong>{' '}
        {lastPingTimestamp === null ? 'none' : String(lastPingTimestamp)}
      </div>
      <div className="mt-2">
        <button
          type="button"
          onClick={handleEmitPing}
          className="cursor-pointer border border-current px-2 py-1"
        >
          Emit Scoped Ping from Chamber
        </button>
      </div>
    </section>
  );
}
