'use client';

import { useEffect, useRef, useState } from 'react';
import type {
  ChamberLifecycleHooks,
  ChamberMetadata,
  ChamberMountProps,
  SandboxMetrics,
} from '@core/contracts/chamber';

export const meta: Partial<ChamberMetadata> = {
  id: '_probe-alpha',
  actId: 'act-1',
  slug: 'probe-alpha',
  order: 1,
  titleKey: 'chamber.probeAlpha.title',
};

export const lifecycle: ChamberLifecycleHooks = {
  onMount: () => {
    // Diagnostic mount hook for Act 1 exit chamber.
  },
  onDispose: () => {
    // Diagnostic dispose hook for Act 1 exit chamber.
  },
};

export default function ProbeAlphaChamber({
  chamberId,
  actId,
  capabilities,
  bus,
  sandbox,
  qualityBudget,
  onReady,
  onComplete,
}: ChamberMountProps) {
  const [completed, setCompleted] = useState(false);
  const [heartbeatCount, setHeartbeatCount] = useState(0);
  const [rafFrameCount, setRafFrameCount] = useState(0);
  const [lastClampedDt, setLastClampedDt] = useState(0);
  const [resizeHits, setResizeHits] = useState(0);
  const [metricsSnapshot, setMetricsSnapshot] = useState<SandboxMetrics>(() => sandbox.getMetrics());

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let customDisposed = false;

    const cleanups: Array<() => void> = [];

    const canvas = canvasRef.current;
    if (canvas) {
      cleanups.push(sandbox.registerCanvas(canvas));
    }

    cleanups.push(
      sandbox.registerDisposable(
        {
          dispose: () => {
            customDisposed = true;
          },
        },
        'probe-alpha-synthetic-gpu-buffer'
      )
    );

    cleanups.push(
      sandbox.registerListener(window, 'resize', () => {
        setResizeHits((n) => n + 1);
      })
    );

    cleanups.push(
      sandbox.registerInterval(() => {
        if (customDisposed) return;
        setHeartbeatCount((n) => n + 1);
        setMetricsSnapshot(sandbox.getMetrics());
      }, 500)
    );

    let frameCounter = 0;
    cleanups.push(
      sandbox.registerRaf((dtMs, elapsedMs) => {
        frameCounter += 1;
        if (canvasRef.current) {
          const ctx = canvasRef.current.getContext('2d');
          if (ctx) {
            const w = canvasRef.current.width;
            const h = canvasRef.current.height;
            ctx.clearRect(0, 0, w, h);
            const x = Math.round((elapsedMs * 0.06) % Math.max(1, w - 12));
            ctx.fillStyle = '#000000';
            ctx.fillRect(x, Math.floor(h / 2) - 4, 12, 8);
          }
        }
        if (frameCounter % 15 === 0) {
          setRafFrameCount(frameCounter);
          setLastClampedDt(Math.round(dtMs * 100) / 100);
        }
      }, 'probe-alpha-raf')
    );

    const initFrame = window.requestAnimationFrame(() => {
      setMetricsSnapshot(sandbox.getMetrics());
    });

    onReady?.();

    return () => {
      window.cancelAnimationFrame(initFrame);
      for (let i = cleanups.length - 1; i >= 0; i -= 1) {
        cleanups[i]?.();
      }
    };
  }, [onReady, sandbox]);

  const handleComplete = () => {
    setCompleted(true);
    bus.emit('chamber:completed', { chamberId, actId });
    bus.emit('diagnostic:ping', {
      source: `chamber:${chamberId}:complete`,
      timestamp: Date.now(),
    });
    onComplete?.();
  };

  return (
    <section
      data-chamber-id={chamberId}
      data-act-id={actId}
      className="border border-current/25 p-[var(--fluid-space-sm)] font-mono text-[length:var(--fluid-text-xs)]"
    >
      <div>
        <strong>Probe Alpha Mounted:</strong> {chamberId} in {actId} (Sandbox Resource Probe)
      </div>
      <div>
        <strong>Viewport:</strong> {capabilities.viewportWidth}x{capabilities.viewportHeight} (
        {capabilities.viewportClass}) | <strong>Quality Budget:</strong>{' '}
        {qualityBudget
          ? `${qualityBudget.tier} (scale=${qualityBudget.resolutionScale}, particles=${qualityBudget.particleMultiplier})`
          : 'none'}
      </div>
      <div>
        <strong>Sandbox Allocations:</strong> active={metricsSnapshot.activeCount}, allocated=
        {metricsSnapshot.totalAllocated}, disposed={metricsSnapshot.totalDisposed} |{' '}
        <strong>Kinds:</strong> raf={metricsSnapshot.byKind.raf}, interval=
        {metricsSnapshot.byKind.interval}, listener={metricsSnapshot.byKind.listener}, canvas=
        {metricsSnapshot.byKind.canvas}, disposable={metricsSnapshot.byKind.disposable}
      </div>
      <div>
        <strong>Live Loop Stats:</strong> rafSamples={rafFrameCount}, lastDt={lastClampedDt}ms (max
        50ms), intervalTicks={heartbeatCount}, resizeHits={resizeHits}
      </div>
      <div className="mt-2">
        <canvas
          ref={canvasRef}
          width={180}
          height={24}
          className="border border-current/40"
          aria-label="Probe Alpha Sandbox Canvas"
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span>
          <strong>Completion:</strong> {completed ? 'completed' : 'in-progress'}
        </span>
        <button
          type="button"
          onClick={handleComplete}
          className="cursor-pointer border border-current px-2 py-1"
        >
          Mark Probe Alpha Complete
        </button>
      </div>
    </section>
  );
}
