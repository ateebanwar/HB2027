import type * as THREE from 'three';
import type { VramSnapshot } from '@core/contracts/three-stage';

const TEXTURE_MAP_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
  'bumpMap',
  'displacementMap',
  'envMap',
  'lightMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap',
  'iridescenceMap',
  'iridescenceThicknessMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'specularIntensityMap',
  'specularColorMap',
  'thicknessMap',
  'transmissionMap',
  'anisotropyMap',
  'gradientMap',
] as const;

interface DisposableResource {
  dispose(): void;
}

interface UniformValueLike {
  readonly value?: unknown;
}

function isDisposable(candidate: unknown): candidate is DisposableResource {
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    'dispose' in candidate &&
    typeof (candidate as DisposableResource).dispose === 'function'
  );
}

function disposeOnce(resource: unknown, seen: Set<unknown>): number {
  if (!isDisposable(resource) || seen.has(resource)) {
    return 0;
  }
  seen.add(resource);
  resource.dispose();
  return 1;
}

interface RendererWithProperties {
  readonly properties?: {
    get?(object: unknown): unknown;
  };
}

function disposeMaterial(
  material: THREE.Material,
  seen: Set<unknown>,
  renderer?: RendererWithProperties
): number {
  if (seen.has(material)) {
    return 0;
  }
  let disposed = 0;
  const record = material as unknown as Record<string, unknown>;

  for (const key of TEXTURE_MAP_KEYS) {
    disposed += disposeOnce(record[key], seen);
  }

  const uniforms = record.uniforms;
  if (typeof uniforms === 'object' && uniforms !== null) {
    for (const uniform of Object.values(uniforms as Record<string, UniformValueLike>)) {
      disposed += disposeOnce(uniform?.value, seen);
    }
  }

  // Release renderer-allocated PBR LUT textures (e.g. Three r187 DFG_LUT) tracked per material.
  const rendererMaterialProps = renderer?.properties?.get?.(material) as
    | { readonly uniforms?: Record<string, UniformValueLike> }
    | undefined;
  const internalUniforms = rendererMaterialProps?.uniforms;
  if (typeof internalUniforms === 'object' && internalUniforms !== null) {
    for (const uniform of Object.values(internalUniforms)) {
      disposed += disposeOnce(uniform?.value, seen);
    }
  }

  disposed += disposeOnce(material, seen);
  return disposed;
}

export interface ObjectDisposalSummary {
  readonly disposedObjectCount: number;
  readonly disposedResourceCount: number;
}

/** Recursively frees BufferGeometries, Materials, and GPU Texture maps inside an Object3D tree. */
export function disposeThreeObject(
  root: THREE.Object3D,
  seen: Set<unknown> = new Set<unknown>(),
  renderer?: RendererWithProperties
): ObjectDisposalSummary {
  let disposedObjectCount = 0;
  let disposedResourceCount = 0;

  root.traverse((node) => {
    disposedObjectCount += 1;
    const renderable = node as unknown as {
      geometry?: THREE.BufferGeometry;
      material?: THREE.Material | THREE.Material[];
      dispose?: () => void;
    };

    if (renderable.geometry) {
      disposedResourceCount += disposeOnce(renderable.geometry, seen);
    }

    if (Array.isArray(renderable.material)) {
      for (const mat of renderable.material) {
        disposedResourceCount += disposeMaterial(mat, seen, renderer);
      }
    } else if (renderable.material) {
      disposedResourceCount += disposeMaterial(renderable.material, seen, renderer);
    }

    // Covers InstancedMesh instanceColor / bounding helpers exposing dispose().
    if (typeof renderable.dispose === 'function' && !seen.has(node)) {
      seen.add(node);
      renderable.dispose();
      disposedResourceCount += 1;
    }
  });

  return { disposedObjectCount, disposedResourceCount };
}

/** Captures live Three.js GPU memory counters and WebGL canvas metrics. */
export function captureVramSnapshot(
  renderer: THREE.WebGLRenderer,
  summary: ObjectDisposalSummary = { disposedObjectCount: 0, disposedResourceCount: 0 }
): VramSnapshot {
  const gl = renderer.getContext();
  const canvas = renderer.domElement;
  return {
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
    programs: renderer.info.programs?.length ?? 0,
    triangles: renderer.info.render.triangles,
    calls: renderer.info.render.calls,
    canvasWidth: canvas.width,
    canvasHeight: canvas.height,
    disposedObjectCount: summary.disposedObjectCount,
    disposedResourceCount: summary.disposedResourceCount,
    contextLost: typeof gl?.isContextLost === 'function' ? gl.isContextLost() : false,
  };
}

export interface DisposeSceneOptions {
  readonly extraDisposables?: readonly unknown[];
  readonly preserveContext?: boolean;
  readonly forceContextLoss?: boolean;
}

/** Deterministically frees scene GPU allocations, optionally keeping the shared GL context warm. */
export function disposeThreeScene(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  options: DisposeSceneOptions = {}
): VramSnapshot {
  const seen = new Set<unknown>();
  const objectSummary = disposeThreeObject(
    scene,
    seen,
    renderer as unknown as RendererWithProperties
  );
  let disposedResourceCount = objectSummary.disposedResourceCount;

  disposedResourceCount += disposeOnce(scene.environment, seen);
  disposedResourceCount += disposeOnce(scene.background, seen);
  scene.environment = null;
  scene.background = null;

  if (options.extraDisposables) {
    for (const item of options.extraDisposables) {
      disposedResourceCount += disposeOnce(item, seen);
    }
  }

  scene.clear();
  renderer.renderLists?.dispose();

  if (options.preserveContext) {
    renderer.setRenderTarget(null);
    renderer.setScissorTest(false);
    renderer.clear();
    renderer.info.reset();
  } else {
    renderer.dispose();
    if (options.forceContextLoss !== false) {
      renderer.forceContextLoss();
    }
    renderer.domElement.width = 0;
    renderer.domElement.height = 0;
  }

  return captureVramSnapshot(renderer, {
    disposedObjectCount: objectSummary.disposedObjectCount,
    disposedResourceCount,
  });
}
