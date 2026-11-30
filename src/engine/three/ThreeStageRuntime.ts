import type * as THREE from 'three';
import type {
  ThreeCompileMode,
  ThreeLifecycleStatus,
  ThreeQualityTier,
  ThreeRenderBackend,
  ThreeSceneTelemetry,
  ThreeStageSyncInput,
  VramSnapshot,
} from '@core/contracts/three-stage';
import {
  resolveThreePixelRatio,
  THREE_QUALITY_SPECS,
  THREE_TARGET_DRAW_CALL_LIMIT,
} from '@core/contracts/three-stage';
import { loadThreeCore, type ThreeNamespace } from './loader';
import {
  acquireSharedRenderer,
  getRendererPoolStats,
  releaseSharedRenderer,
  type SharedRendererLease,
} from './renderer-pool';
import { captureVramSnapshot, disposeThreeScene } from './vram-disposer';

export interface ThreeStageRuntimeOptions {
  readonly initialQualityTier?: ThreeQualityTier;
  readonly deviceDpr?: number;
  readonly fov?: number;
  readonly near?: number;
  readonly far?: number;
  readonly drawCallLimit?: number;
}

export interface ThreeStagePreparedHandles {
  readonly three: ThreeNamespace;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
}

export type ThreeSceneBuilder = (
  handles: ThreeStagePreparedHandles
) => void | Promise<void>;

export interface ThreeStageRuntime {
  readonly status: ThreeLifecycleStatus;
  init(builder?: ThreeSceneBuilder, signal?: AbortSignal): Promise<ThreeSceneTelemetry>;
  syncViewportAndCamera(input: ThreeStageSyncInput): void;
  renderFrame(): void;
  getHandles(): ThreeStagePreparedHandles | null;
  getTelemetry(): ThreeSceneTelemetry;
  dispose(): VramSnapshot;
}

const DEFAULT_FOV = 54;
const DEFAULT_NEAR = 0.1;
const DEFAULT_FAR = 160;

/** Creates a lifecycle-managed Three.js runtime backed by the shared persistent WebGLRenderer pool. */
export function createThreeStageRuntime(
  container: HTMLElement,
  options: ThreeStageRuntimeOptions = {}
): ThreeStageRuntime {
  const drawCallLimit = options.drawCallLimit ?? THREE_TARGET_DRAW_CALL_LIMIT;
  let status: ThreeLifecycleStatus = 'idle';
  let qualityTier: ThreeQualityTier = options.initialQualityTier ?? 'balanced';
  let appliedDpr = resolveThreePixelRatio(options.deviceDpr ?? 1, qualityTier);
  let backend: ThreeRenderBackend = 'unavailable';
  let compileMode: ThreeCompileMode = 'skipped';
  let compileDurationMs = 0;
  let loadDurationMs = 0;

  let lastDisposedVram: VramSnapshot = {
    geometries: 0,
    textures: 0,
    programs: 0,
    triangles: 0,
    calls: 0,
    canvasWidth: container.clientWidth || 0,
    canvasHeight: container.clientHeight || 0,
    disposedObjectCount: 0,
    disposedResourceCount: 0,
    contextLost: false,
  };

  let lease: SharedRendererLease | null = null;
  let handles: ThreeStagePreparedHandles | null = null;

  function readStatus(): ThreeLifecycleStatus {
    return status;
  }

  function buildTelemetry(): ThreeSceneTelemetry {
    const vram = handles ? captureVramSnapshot(handles.renderer) : lastDisposedVram;
    const poolStats = getRendererPoolStats();
    const drawCalls = vram.calls;
    return {
      backend,
      compileMode,
      compileDurationMs,
      loadDurationMs,
      appliedDpr,
      qualityTier,
      drawCalls,
      triangles: vram.triangles,
      vram,
      contextLostCount: lease?.getContextLostCount() ?? poolStats.contextLostCount,
      contextRestoredCount: lease?.getContextRestoredCount() ?? poolStats.contextRestoredCount,
      activeDrawLimit: drawCallLimit,
      withinDrawCallBudget: drawCalls <= drawCallLimit,
    };
  }

  function syncViewportAndCamera(input: ThreeStageSyncInput): void {
    qualityTier = input.qualityTier;
    appliedDpr = resolveThreePixelRatio(input.deviceDpr, input.qualityTier);
    if (!handles || readStatus() === 'disposed') {
      return;
    }

    const width = Math.max(1, Math.floor(input.viewportWidth));
    const height = Math.max(1, Math.floor(input.viewportHeight));
    handles.renderer.setPixelRatio(appliedDpr);
    handles.renderer.setSize(width, height, false);

    handles.camera.aspect = width / height;
    if (input.cameraPose) {
      handles.camera.position.set(
        input.cameraPose.x * 2.4,
        -input.cameraPose.y * 1.6,
        6.2 + input.cameraPose.z * 0.025
      );
      handles.camera.zoom = Math.max(0.75, Math.min(1.8, input.cameraPose.scale));
      handles.camera.lookAt(input.cameraPose.x * 0.6, 0, -18);
    }
    handles.camera.updateProjectionMatrix();
  }

  return {
    get status(): ThreeLifecycleStatus {
      return status;
    },

    async init(builder?: ThreeSceneBuilder, signal?: AbortSignal): Promise<ThreeSceneTelemetry> {
      if (readStatus() === 'disposed') {
        throw new Error('Cannot initialize a disposed ThreeStageRuntime.');
      }

      status = 'loading';
      const loadStart = performance.now();
      const three = await loadThreeCore({ signal });
      loadDurationMs = Number((performance.now() - loadStart).toFixed(2));

      if (readStatus() === 'disposed' || signal?.aborted) {
        throw new Error('ThreeStageRuntime aborted during library load.');
      }

      const spec = THREE_QUALITY_SPECS[qualityTier];
      lease = acquireSharedRenderer(three, container, {
        antialias: spec.antialias,
        pixelRatio: appliedDpr,
      });

      const { renderer } = lease;
      backend = lease.backend;

      const initialW = Math.max(1, container.clientWidth || 320);
      const initialH = Math.max(1, container.clientHeight || 240);
      const scene = new three.Scene();
      const camera = new three.PerspectiveCamera(
        options.fov ?? DEFAULT_FOV,
        initialW / initialH,
        options.near ?? DEFAULT_NEAR,
        options.far ?? DEFAULT_FAR
      );
      camera.position.set(0, 0, 6.2);
      camera.lookAt(0, 0, -18);

      handles = { three, scene, camera, renderer };

      if (builder) {
        await builder(handles);
      }

      if (readStatus() === 'disposed' || signal?.aborted) {
        disposeThreeScene(scene, renderer, { preserveContext: true });
        releaseSharedRenderer(lease);
        lease = null;
        handles = null;
        throw new Error('ThreeStageRuntime disposed during scene build.');
      }

      status = 'compiling';
      const compileStart = performance.now();
      const maybeCompileAsync = renderer as THREE.WebGLRenderer & {
        compileAsync?: (
          s: THREE.Object3D,
          c: THREE.Camera,
          targetScene?: THREE.Scene | null
        ) => Promise<THREE.Object3D>;
      };

      if (typeof maybeCompileAsync.compileAsync === 'function') {
        await maybeCompileAsync.compileAsync(scene, camera);
        compileMode = 'compileAsync';
      } else {
        renderer.compile(scene, camera);
        compileMode = 'compileSync';
      }
      compileDurationMs = Number((performance.now() - compileStart).toFixed(2));

      if (readStatus() !== 'disposed' && !lease.isReleased()) {
        status = 'ready';
        renderer.render(scene, camera);
      }

      return buildTelemetry();
    },

    syncViewportAndCamera,

    renderFrame(): void {
      if (!handles || !lease || readStatus() !== 'ready' || lease.isReleased()) {
        return;
      }
      if (lease.getContextLostCount() > lease.getContextRestoredCount()) {
        return;
      }
      handles.renderer.render(handles.scene, handles.camera);
    },

    getHandles(): ThreeStagePreparedHandles | null {
      return handles;
    },

    getTelemetry(): ThreeSceneTelemetry {
      return buildTelemetry();
    },

    dispose(): VramSnapshot {
      if (readStatus() === 'disposed') {
        return lastDisposedVram;
      }
      status = 'disposed';

      if (handles && lease) {
        lastDisposedVram = disposeThreeScene(handles.scene, handles.renderer, {
          preserveContext: true,
        });
        releaseSharedRenderer(lease);
      }
      handles = null;
      lease = null;
      return lastDisposedVram;
    },
  };
}
