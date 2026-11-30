'use client';

import { useEffect, useRef, useState } from 'react';
import type {
  ChamberSandbox,
  DeviceCapabilities,
  QualityBudget,
} from '@core/contracts/chamber';
import type { CameraPose } from '@core/contracts/spatial';
import type {
  ThreeQualityTier,
  ThreeSceneTelemetry,
  VramSnapshot,
} from '@core/contracts/three-stage';
import { coreEventBus } from '@core/events/bus';
import { createChamberSandbox } from '@engine/sandbox/resource-ledger';
import { createThreeAssetPipeline } from '@engine/three/asset-pipeline';
import {
  createHolographicShaderMaterial,
  createInstancedArchBatch,
  createInstancedParticleField,
  createPbrGoldMaterial,
} from '@engine/three/instancing';
import {
  createThreeStageRuntime,
  type ThreeStageRuntime,
} from '@engine/three/ThreeStageRuntime';

export interface ThreeProvingChamberProps {
  readonly chamberId?: string;
  readonly sandbox?: ChamberSandbox;
  readonly capabilities: DeviceCapabilities;
  readonly qualityBudget: QualityBudget;
  readonly qualityTierOverride?: ThreeQualityTier | 'auto';
  readonly cameraPose?: CameraPose;
  readonly onTelemetry?: (telemetry: ThreeSceneTelemetry) => void;
  readonly onVramDisposed?: (snapshot: VramSnapshot) => void;
}

/** Diagnostic proving chamber rendering 100k+ instanced tris using the shared WebGLRenderer pool. */
export function ThreeProvingChamber({
  chamberId = '_three-proving-stage',
  sandbox: externalSandbox,
  capabilities,
  qualityBudget,
  qualityTierOverride = 'auto',
  cameraPose,
  onTelemetry,
  onVramDisposed,
}: ThreeProvingChamberProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const runtimeRef = useRef<ThreeStageRuntime | null>(null);
  const qualityTierRef = useRef<ThreeQualityTier>(
    qualityTierOverride === 'auto' ? qualityBudget.tier : qualityTierOverride
  );
  const particleMultiplierRef = useRef<number>(qualityBudget.particleMultiplier);
  const deviceDprRef = useRef<number>(capabilities.dpr);
  const cameraPoseRef = useRef<CameraPose | undefined>(cameraPose);
  const onTelemetryRef = useRef(onTelemetry);
  const onVramDisposedRef = useRef(onVramDisposed);

  const [telemetry, setTelemetry] = useState<ThreeSceneTelemetry | null>(null);
  const [archTriangleTotal, setArchTriangleTotal] = useState<number>(0);
  const [particleMaxCount, setParticleMaxCount] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const effectiveTier: ThreeQualityTier =
    qualityTierOverride === 'auto' ? qualityBudget.tier : qualityTierOverride;

  useEffect(() => {
    qualityTierRef.current = effectiveTier;
    particleMultiplierRef.current = qualityBudget.particleMultiplier;
    deviceDprRef.current = capabilities.dpr;
    cameraPoseRef.current = cameraPose;
    onTelemetryRef.current = onTelemetry;
    onVramDisposedRef.current = onVramDisposed;

    const runtime = runtimeRef.current;
    const container = containerRef.current;
    if (runtime && container) {
      const rect = container.getBoundingClientRect();
      runtime.syncViewportAndCamera({
        qualityTier: effectiveTier,
        deviceDpr: capabilities.dpr,
        viewportWidth: Math.max(1, rect.width || container.clientWidth || 320),
        viewportHeight: Math.max(1, rect.height || container.clientHeight || 180),
        cameraPose,
      });
      const updated = runtime.getTelemetry();
      setTelemetry(updated);
      onTelemetry?.(updated);
    }
  }, [
    effectiveTier,
    qualityBudget.particleMultiplier,
    capabilities.dpr,
    cameraPose,
    onTelemetry,
    onVramDisposed,
  ]);

  useEffect(() => {
    const canvasHost = canvasHostRef.current;
    const container = containerRef.current;
    if (!canvasHost || !container) {
      return;
    }

    const abortController = new AbortController();
    const ownedSandbox = externalSandbox ? null : createChamberSandbox(chamberId);
    const activeSandbox = externalSandbox ?? ownedSandbox!;
    const assetPipeline = createThreeAssetPipeline();
    const runtime = createThreeStageRuntime(canvasHost, {
      initialQualityTier: qualityTierRef.current,
      deviceDpr: deviceDprRef.current,
    });
    runtimeRef.current = runtime;

    let hologramShaderMat: ReturnType<typeof createHolographicShaderMaterial> | null = null;
    let hologramRing: { rotation: { x: number; y: number } } | null = null;
    let particleField: ReturnType<typeof createInstancedParticleField> | null = null;
    let disposed = false;

    const setup = async () => {
      try {
        const initialTelemetry = await runtime.init(async ({ three, scene, renderer }) => {
          await assetPipeline.attachRenderer(renderer);

          const ambient = new three.AmbientLight(0xfff4d4, 0.75);
          const keyLight = new three.PointLight(0xffd27d, 38, 45, 1.4);
          keyLight.position.set(3.2, 2.8, 3.5);
          const rimLight = new three.PointLight(0x38bdf8, 24, 42, 1.5);
          rimLight.position.set(-3.4, -1.6, -4.5);
          scene.add(ambient, keyLight, rimLight);

          const goldMaterial = createPbrGoldMaterial(three);
          const arches = createInstancedArchBatch(three, goldMaterial, { archCount: 72 });
          scene.add(arches.mesh);
          setArchTriangleTotal(arches.triangleCount);

          hologramShaderMat = createHolographicShaderMaterial(three);
          const coreKnotGeo = new three.TorusKnotGeometry(1.05, 0.2, 96, 16);
          const coreMesh = new three.Mesh(coreKnotGeo, hologramShaderMat);
          coreMesh.position.set(0, 0.05, -2.8);
          scene.add(coreMesh);
          hologramRing = coreMesh;

          particleField = createInstancedParticleField(three, 900, 7.5);
          scene.add(particleField.mesh);
          setParticleMaxCount(particleField.maxCount);
        }, abortController.signal);

        if (disposed || abortController.signal.aborted) {
          return;
        }

        const rect = container.getBoundingClientRect();
        runtime.syncViewportAndCamera({
          qualityTier: qualityTierRef.current,
          deviceDpr: deviceDprRef.current,
          viewportWidth: Math.max(1, rect.width || container.clientWidth || 320),
          viewportHeight: Math.max(1, rect.height || container.clientHeight || 180),
          cameraPose: cameraPoseRef.current,
        });

        runtime.renderFrame();
        const syncedTelemetry = runtime.getTelemetry();
        setTelemetry(syncedTelemetry);
        onTelemetryRef.current?.(syncedTelemetry);
        coreEventBus.emit('three:telemetry', syncedTelemetry);

        if (syncedTelemetry.triangles === 0 && initialTelemetry.triangles > 0) {
          setTelemetry(initialTelemetry);
        }
      } catch (err: unknown) {
        if (disposed || abortController.signal.aborted) {
          return;
        }
        setErrorMessage(err instanceof Error ? err.message : String(err));
      }
    };

    void setup();

    const unregisterRaf = activeSandbox.registerRaf((_dtMs, elapsedMs) => {
      if (disposed || runtime.status !== 'ready') {
        return;
      }
      const elapsedSec = elapsedMs * 0.001;
      if (hologramShaderMat?.uniforms.uTime) {
        hologramShaderMat.uniforms.uTime.value = elapsedSec;
      }
      if (hologramRing) {
        hologramRing.rotation.y = elapsedSec * 0.38;
        hologramRing.rotation.x = Math.sin(elapsedSec * 0.5) * 0.2;
      }
      particleField?.update(elapsedSec, particleMultiplierRef.current);
      runtime.renderFrame();
    }, 'three-proving-render');

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry || disposed) {
          return;
        }
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          runtime.syncViewportAndCamera({
            qualityTier: qualityTierRef.current,
            deviceDpr: deviceDprRef.current,
            viewportWidth: width,
            viewportHeight: height,
            cameraPose: cameraPoseRef.current,
          });
          runtime.renderFrame();
          const updated = runtime.getTelemetry();
          setTelemetry(updated);
          onTelemetryRef.current?.(updated);
        }
      });
      resizeObserver.observe(container);
    }

    return () => {
      disposed = true;
      abortController.abort();
      unregisterRaf();
      resizeObserver?.disconnect();
      assetPipeline.dispose();
      const vramSnapshot = runtime.dispose();
      runtimeRef.current = null;
      ownedSandbox?.dispose();
      onVramDisposedRef.current?.(vramSnapshot);
      coreEventBus.emit('three:vram-disposed', vramSnapshot);
    };
  }, [chamberId, externalSandbox]);

  return (
    <div
      ref={containerRef}
      data-three-proving-stage="true"
      data-three-backend={telemetry?.backend ?? 'loading'}
      data-three-compile-mode={telemetry?.compileMode ?? 'pending'}
      data-three-dpr={telemetry?.appliedDpr ?? 0}
      data-three-draw-calls={telemetry?.drawCalls ?? 0}
      data-three-triangles={telemetry?.triangles ?? 0}
      data-three-geometries={telemetry?.vram.geometries ?? 0}
      data-three-textures={telemetry?.vram.textures ?? 0}
      data-three-context-lost-count={telemetry?.contextLostCount ?? 0}
      className="relative w-full overflow-hidden border border-current/40"
      style={{ height: 'clamp(140px, 28dvh, 240px)' }}
    >
      <div ref={canvasHostRef} className="block h-full w-full" />
      <div className="pointer-events-none absolute top-1 left-2 right-2 flex flex-wrap justify-between gap-2 text-[10px]">
        <span>
          <strong>3D Core:</strong> {telemetry?.backend ?? 'loading'} |{' '}
          <strong>Compile:</strong> {telemetry?.compileMode ?? 'pending'} (
          {telemetry?.compileDurationMs ?? 0}ms) | <strong>Load:</strong>{' '}
          {telemetry?.loadDurationMs ?? 0}ms | <strong>CtxLost:</strong>{' '}
          {telemetry?.contextLostCount ?? 0}
        </span>
        <span>
          <strong>DPR:</strong> {telemetry?.appliedDpr ?? 0} ({effectiveTier}) |{' '}
          <strong>Calls:</strong> {telemetry?.drawCalls ?? 0}/{telemetry?.activeDrawLimit ?? 30} |{' '}
          <strong>Tris:</strong> {telemetry?.triangles ?? 0} (arches={archTriangleTotal}, particles=
          {particleMaxCount}) | <strong>VRAM:</strong> geo={telemetry?.vram.geometries ?? 0}, tex=
          {telemetry?.vram.textures ?? 0}
        </span>
      </div>
      {errorMessage && (
        <div className="absolute right-2 bottom-1 left-2 border border-current bg-black/80 px-2 py-1 text-[10px]">
          ThreeProvingChamber Notice: {errorMessage}
        </div>
      )}
    </div>
  );
}

export default ThreeProvingChamber;
