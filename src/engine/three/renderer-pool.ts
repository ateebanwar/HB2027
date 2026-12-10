import type * as THREE from 'three';
import type { ThreeRenderBackend } from '@core/contracts/three-stage';
import type { ThreeNamespace } from './loader';

export interface AcquireSharedRendererOptions {
  readonly antialias?: boolean;
  readonly pixelRatio?: number;
  readonly toneMappingExposure?: number;
}

export interface RendererPoolStats {
  readonly hasRenderer: boolean;
  readonly isLeased: boolean;
  readonly activeLeaseId: number | null;
  readonly acquireCount: number;
  readonly releaseCount: number;
  readonly contextLostCount: number;
  readonly contextRestoredCount: number;
}

export interface SharedRendererLease {
  readonly leaseId: number;
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly backend: ThreeRenderBackend;
  readonly isReleased: () => boolean;
  readonly getContextLostCount: () => number;
  readonly getContextRestoredCount: () => number;
  release(): void;
}

interface PoolState {
  three: ThreeNamespace | null;
  canvas: HTMLCanvasElement | null;
  renderer: THREE.WebGLRenderer | null;
  backend: ThreeRenderBackend;
  activeLeaseId: number | null;
  nextLeaseSeq: number;
  acquireCount: number;
  releaseCount: number;
  contextLostCount: number;
  contextRestoredCount: number;
  listenersAttached: boolean;
}

const pool: PoolState = {
  three: null,
  canvas: null,
  renderer: null,
  backend: 'unavailable',
  activeLeaseId: null,
  nextLeaseSeq: 0,
  acquireCount: 0,
  releaseCount: 0,
  contextLostCount: 0,
  contextRestoredCount: 0,
  listenersAttached: false,
};

function onPoolContextLost(event: Event): void {
  event.preventDefault();
  pool.contextLostCount += 1;
}

function onPoolContextRestored(): void {
  pool.contextRestoredCount += 1;
}

function detachPoolListeners(): void {
  if (!pool.canvas || !pool.listenersAttached) {
    return;
  }
  pool.canvas.removeEventListener('webglcontextlost', onPoolContextLost, false);
  pool.canvas.removeEventListener('webglcontextrestored', onPoolContextRestored, false);
  pool.listenersAttached = false;
}

function attachPoolListeners(canvas: HTMLCanvasElement): void {
  if (pool.listenersAttached) {
    return;
  }
  canvas.addEventListener('webglcontextlost', onPoolContextLost, false);
  canvas.addEventListener('webglcontextrestored', onPoolContextRestored, false);
  pool.listenersAttached = true;
}

function ensurePoolRenderer(
  three: ThreeNamespace,
  options: AcquireSharedRendererOptions
): { canvas: HTMLCanvasElement; renderer: THREE.WebGLRenderer; backend: ThreeRenderBackend } {
  const existingGl = pool.renderer?.getContext();
  const isLost = typeof existingGl?.isContextLost === 'function' && existingGl.isContextLost();

  if (pool.renderer && pool.canvas && !isLost) {
    return { canvas: pool.canvas, renderer: pool.renderer, backend: pool.backend };
  }

  // Tear down any defunct context before recreating the singleton instance.
  if (pool.renderer || pool.canvas) {
    destroyRendererPool();
  }

  const canvas = document.createElement('canvas');
  canvas.className = 'block h-full w-full';
  canvas.setAttribute('data-three-pooled-canvas', 'true');
  attachPoolListeners(canvas);

  const renderer = new three.WebGLRenderer({
    canvas,
    antialias: options.antialias ?? true,
    alpha: true,
    stencil: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });

  const backend: ThreeRenderBackend = renderer.capabilities.isWebGL2 ? 'webgl2' : 'webgl1';
  renderer.outputColorSpace = three.SRGBColorSpace;
  renderer.toneMapping = three.ACESFilmicToneMapping;
  renderer.toneMappingExposure = options.toneMappingExposure ?? 1.05;

  pool.three = three;
  pool.canvas = canvas;
  pool.renderer = renderer;
  pool.backend = backend;
  return { canvas, renderer, backend };
}

function resetRendererForReuse(renderer: THREE.WebGLRenderer, three: ThreeNamespace | null): void {
  const canvas = renderer.domElement;
  const width = Math.max(1, canvas.clientWidth || 320);
  const height = Math.max(1, canvas.clientHeight || 180);

  renderer.setRenderTarget(null);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, width, height);
  renderer.clear();
  renderer.renderLists?.dispose();
  renderer.info.reset();

  if (three) {
    renderer.outputColorSpace = three.SRGBColorSpace;
    renderer.toneMapping = three.ACESFilmicToneMapping;
  }
  renderer.toneMappingExposure = 1.05;
}

/** Acquires the singleton shared WebGLRenderer lease and mounts its canvas into `container`. */
export function acquireSharedRenderer(
  three: ThreeNamespace,
  container: HTMLElement,
  options: AcquireSharedRendererOptions = {}
): SharedRendererLease {
  const { canvas, renderer, backend } = ensurePoolRenderer(three, options);

  pool.nextLeaseSeq += 1;
  const leaseId = pool.nextLeaseSeq;
  pool.activeLeaseId = leaseId;
  pool.acquireCount += 1;

  if (canvas.parentElement !== container) {
    container.appendChild(canvas);
  }

  const width = Math.max(1, container.clientWidth || 320);
  const height = Math.max(1, container.clientHeight || 180);
  renderer.setPixelRatio(options.pixelRatio ?? 1);
  renderer.setSize(width, height, false);
  renderer.toneMappingExposure = options.toneMappingExposure ?? 1.05;

  let released = false;

  const lease: SharedRendererLease = {
    leaseId,
    canvas,
    renderer,
    backend,
    isReleased: () => released || pool.activeLeaseId !== leaseId,
    getContextLostCount: () => pool.contextLostCount,
    getContextRestoredCount: () => pool.contextRestoredCount,
    release(): void {
      if (released) {
        return;
      }
      released = true;
      releaseSharedRenderer(lease);
    },
  };

  return lease;
}

/** Releases a renderer lease, resetting viewport/render lists while preserving the warm GL context. */
export function releaseSharedRenderer(lease: SharedRendererLease): void {
  if (pool.activeLeaseId !== lease.leaseId || !pool.renderer || !pool.canvas) {
    return;
  }

  pool.activeLeaseId = null;
  pool.releaseCount += 1;

  resetRendererForReuse(pool.renderer, pool.three);

  if (pool.canvas.parentElement) {
    pool.canvas.parentElement.removeChild(pool.canvas);
  }
}

/** Inspects current singleton pool metrics for diagnostics and memory leak assertions. */
export function getRendererPoolStats(): RendererPoolStats {
  return {
    hasRenderer: pool.renderer !== null,
    isLeased: pool.activeLeaseId !== null,
    activeLeaseId: pool.activeLeaseId,
    acquireCount: pool.acquireCount,
    releaseCount: pool.releaseCount,
    contextLostCount: pool.contextLostCount,
    contextRestoredCount: pool.contextRestoredCount,
  };
}

/** Hard shutdown tearing down the pooled WebGL context and zeroing canvas dimensions. */
export function destroyRendererPool(): void {
  detachPoolListeners();
  pool.activeLeaseId = null;

  if (pool.renderer) {
    pool.renderer.renderLists?.dispose();
    pool.renderer.dispose();
    pool.renderer.forceContextLoss();
    pool.renderer = null;
  }

  if (pool.canvas) {
    pool.canvas.parentElement?.removeChild(pool.canvas);
    pool.canvas.width = 0;
    pool.canvas.height = 0;
    pool.canvas = null;
  }

  pool.three = null;
  pool.backend = 'unavailable';
}
