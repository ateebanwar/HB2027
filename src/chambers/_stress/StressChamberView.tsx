'use client';

import { useEffect, useRef, useState } from 'react';
import type { ChamberMountProps, QualityBudget } from '@core/contracts/chamber';
import type { GpuParticleFieldInstance } from '@engine/isolation/gpu-stress-workload';
import { loadIsolatedLibrary } from '@engine/isolation/library-guard';

export interface StressChamberViewProps extends ChamberMountProps {
  readonly actLabel: string;
}

export function StressChamberView({
  chamberId,
  actId,
  actLabel,
  capabilities,
  sandbox,
  qualityBudget,
  onReady,
}: StressChamberViewProps) {
  const [gpuState, setGpuState] = useState<'loading' | 'ready' | 'aborted'>('loading');
  const [backendMode, setBackendMode] = useState<string>('pending');
  const [particleCount, setParticleCount] = useState<number>(0);
  const [activeResources, setActiveResources] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const qualityBudgetRef = useRef<QualityBudget | undefined>(qualityBudget);

  useEffect(() => {
    qualityBudgetRef.current = qualityBudget;
  }, [qualityBudget]);

  useEffect(() => {
    const controller = new AbortController();
    let gpuField: GpuParticleFieldInstance | null = null;
    const cleanups: Array<() => void> = [];

    const canvas = canvasRef.current;
    if (canvas) {
      cleanups.push(sandbox.registerCanvas(canvas));
    }

    cleanups.push(sandbox.registerInterval(() => {}, 1_000));
    cleanups.push(sandbox.registerTimeout(() => {}, 15_000));
    cleanups.push(sandbox.registerListener(window, 'resize', () => {}));

    let frameCounter = 0;
    cleanups.push(
      sandbox.registerRaf((dtMs) => {
        if (!gpuField) return;
        const result = gpuField.step(dtMs, qualityBudgetRef.current);
        frameCounter += 1;
        if (frameCounter % 20 === 0) {
          setParticleCount(result.activeParticles);
        }
      }, `stress-gpu-raf:${chamberId}`)
    );

    loadIsolatedLibrary(
      'gpu-stress-workload',
      () => import('@engine/isolation/gpu-stress-workload'),
      { signal: controller.signal, timeoutMs: 10_000 }
    )
      .then((mod) => {
        if (controller.signal.aborted || sandbox.isDisposed) return;
        const targetCanvas = canvasRef.current;
        if (!targetCanvas) return;

        gpuField = mod.createGpuParticleField(targetCanvas, { particleCount: 2_500 });
        cleanups.push(sandbox.registerDisposable(gpuField, `gpu-field:${chamberId}`));
        const initialStep = gpuField.step(16.67, qualityBudgetRef.current);

        setBackendMode(initialStep.backend);
        setParticleCount(initialStep.activeParticles);
        setGpuState('ready');
        setActiveResources(sandbox.getMetrics().activeCount);
        onReady?.();
      })
      .catch(() => {
        if (controller.signal.aborted || sandbox.isDisposed) return;
        setGpuState('aborted');
        onReady?.();
      });

    return () => {
      controller.abort();
      for (let i = cleanups.length - 1; i >= 0; i -= 1) {
        cleanups[i]?.();
      }
    };
  }, [chamberId, onReady, sandbox]);

  return (
    <section
      data-chamber-id={chamberId}
      data-act-id={actId}
      data-stress-act={actLabel}
      data-gpu-backend={backendMode}
      data-gpu-particles={particleCount}
      className="border border-current/25 p-[var(--fluid-space-sm)] font-mono text-[length:var(--fluid-text-xs)]"
    >
      <div>
        <strong>Stress Chamber:</strong> {chamberId} ({actId} / {actLabel})
      </div>
      <div>
        <strong>GPU Workload:</strong> {gpuState} ({backendMode}, {particleCount} particles) |{' '}
        <strong>Active Resources:</strong> {activeResources} | <strong>Viewport:</strong>{' '}
        {capabilities.viewportWidth}x{capabilities.viewportHeight} | <strong>Budget:</strong>{' '}
        {qualityBudget?.tier ?? 'n/a'}
      </div>
      <div className="mt-2">
        <canvas
          ref={canvasRef}
          width={280}
          height={64}
          className="max-w-full border border-current/40"
          aria-label={`Stress GPU Canvas ${chamberId}`}
        />
      </div>
    </section>
  );
}
