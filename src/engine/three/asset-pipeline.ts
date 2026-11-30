import type * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ThreeAssetLoadOptions } from '@core/contracts/three-stage';
import { loadThreeLoaders } from './loader';
import { disposeThreeObject } from './vram-disposer';

export interface ThreeAssetPipelineConfig {
  readonly dracoDecoderPath?: string;
  readonly ktx2TranscoderPath?: string;
}

export interface ThreeAssetPipeline {
  attachRenderer(renderer: THREE.WebGLRenderer): Promise<void>;
  loadGltf(options: ThreeAssetLoadOptions): Promise<GLTF>;
  evictAsset(url: string): void;
  getCachedUrls(): readonly string[];
  dispose(): void;
}

const DEFAULT_DRACO_PATH = '/decoders/draco/';
const DEFAULT_KTX2_PATH = '/decoders/basis/';

function createAbortError(url: string): Error {
  const error = new Error(`Three asset load aborted for "${url}".`);
  error.name = 'AbortError';
  return error;
}

/** Creates a lazy, abort-safe GLTF + Draco + KTX2 streaming pipeline with deterministic disposal. */
export function createThreeAssetPipeline(
  config: ThreeAssetPipelineConfig = {}
): ThreeAssetPipeline {
  const cache = new Map<string, GLTF>();
  const inFlight = new Map<string, Promise<GLTF>>();

  let dracoInstance: InstanceType<
    typeof import('three/examples/jsm/loaders/DRACOLoader.js').DRACOLoader
  > | null = null;
  let ktx2Instance: InstanceType<
    typeof import('three/examples/jsm/loaders/KTX2Loader.js').KTX2Loader
  > | null = null;
  let gltfInstance: InstanceType<
    typeof import('three/examples/jsm/loaders/GLTFLoader.js').GLTFLoader
  > | null = null;
  let rendererAttached: THREE.WebGLRenderer | null = null;
  let disposed = false;

  async function ensureLoaders(
    signal?: AbortSignal,
    dracoPath = config.dracoDecoderPath ?? DEFAULT_DRACO_PATH,
    ktx2Path = config.ktx2TranscoderPath ?? DEFAULT_KTX2_PATH
  ) {
    if (gltfInstance) {
      return gltfInstance;
    }
    const { GLTFLoader, DRACOLoader, KTX2Loader } = await loadThreeLoaders({ signal });
    if (disposed) {
      throw new Error('Asset pipeline was disposed before loaders finished initializing.');
    }

    const draco = new DRACOLoader();
    draco.setDecoderPath(dracoPath);

    const ktx2 = new KTX2Loader();
    ktx2.setTranscoderPath(ktx2Path);
    if (rendererAttached) {
      ktx2.detectSupport(rendererAttached);
    }

    const gltf = new GLTFLoader();
    gltf.setDRACOLoader(draco);
    gltf.setKTX2Loader(ktx2);

    dracoInstance = draco;
    ktx2Instance = ktx2;
    gltfInstance = gltf;
    return gltf;
  }

  return {
    async attachRenderer(renderer: THREE.WebGLRenderer): Promise<void> {
      rendererAttached = renderer;
      if (ktx2Instance && !disposed) {
        ktx2Instance.detectSupport(renderer);
      }
    },

    async loadGltf(options: ThreeAssetLoadOptions): Promise<GLTF> {
      if (disposed) {
        throw new Error('Cannot load asset from a disposed ThreeAssetPipeline.');
      }
      if (options.signal?.aborted) {
        throw createAbortError(options.url);
      }

      const cached = cache.get(options.url);
      if (cached) {
        return cached;
      }

      let loadPromise = inFlight.get(options.url);
      if (!loadPromise) {
        loadPromise = (async () => {
          const gltfLoader = await ensureLoaders(
            options.signal,
            options.dracoDecoderPath,
            options.ktx2TranscoderPath
          );
          const result = await gltfLoader.loadAsync(options.url);
          if (disposed) {
            disposeThreeObject(result.scene);
            throw new Error(`Pipeline disposed while loading "${options.url}".`);
          }
          cache.set(options.url, result);
          return result;
        })().finally(() => {
          inFlight.delete(options.url);
        });
        inFlight.set(options.url, loadPromise);
      }

      if (!options.signal) {
        return loadPromise;
      }

      return new Promise<GLTF>((resolve, reject) => {
        const onAbort = () => {
          reject(createAbortError(options.url));
        };
        options.signal?.addEventListener('abort', onAbort, { once: true });
        loadPromise.then(
          (gltf) => {
            options.signal?.removeEventListener('abort', onAbort);
            resolve(gltf);
          },
          (error: unknown) => {
            options.signal?.removeEventListener('abort', onAbort);
            reject(error);
          }
        );
      });
    },

    evictAsset(url: string): void {
      const entry = cache.get(url);
      if (!entry) {
        return;
      }
      disposeThreeObject(entry.scene);
      cache.delete(url);
    },

    getCachedUrls(): readonly string[] {
      return [...cache.keys()];
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const gltf of cache.values()) {
        disposeThreeObject(gltf.scene);
      }
      cache.clear();
      inFlight.clear();
      dracoInstance?.dispose();
      ktx2Instance?.dispose();
      dracoInstance = null;
      ktx2Instance = null;
      gltfInstance = null;
      rendererAttached = null;
    },
  };
}
