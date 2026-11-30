import { loadIsolatedLibrary, type LibraryLoadOptions } from '@engine/isolation/library-guard';

export type ThreeNamespace = typeof import('three');
export type GLTFLoaderConstructor = typeof import('three/examples/jsm/loaders/GLTFLoader.js').GLTFLoader;
export type DRACOLoaderConstructor = typeof import('three/examples/jsm/loaders/DRACOLoader.js').DRACOLoader;
export type KTX2LoaderConstructor = typeof import('three/examples/jsm/loaders/KTX2Loader.js').KTX2Loader;

export interface ThreeLoadersBundle {
  readonly GLTFLoader: GLTFLoaderConstructor;
  readonly DRACOLoader: DRACOLoaderConstructor;
  readonly KTX2Loader: KTX2LoaderConstructor;
}

const DEFAULT_THREE_TIMEOUT_MS = 15_000;

/** Lazily loads the core Three.js module solely through library-guard isolation. */
export function loadThreeCore(options?: LibraryLoadOptions): Promise<ThreeNamespace> {
  return loadIsolatedLibrary<ThreeNamespace>(
    'three',
    () => import('three'),
    {
      timeoutMs: options?.timeoutMs ?? DEFAULT_THREE_TIMEOUT_MS,
      signal: options?.signal,
      forceReload: options?.forceReload,
    }
  );
}

/** Lazily loads compressed GLTF, Draco, and KTX2 loaders on demand. */
export function loadThreeLoaders(options?: LibraryLoadOptions): Promise<ThreeLoadersBundle> {
  return loadIsolatedLibrary<ThreeLoadersBundle>(
    'three-loaders',
    async () => {
      const [gltfMod, dracoMod, ktx2Mod] = await Promise.all([
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('three/examples/jsm/loaders/DRACOLoader.js'),
        import('three/examples/jsm/loaders/KTX2Loader.js'),
      ]);
      return {
        GLTFLoader: gltfMod.GLTFLoader,
        DRACOLoader: dracoMod.DRACOLoader,
        KTX2Loader: ktx2Mod.KTX2Loader,
      };
    },
    {
      timeoutMs: options?.timeoutMs ?? DEFAULT_THREE_TIMEOUT_MS,
      signal: options?.signal,
      forceReload: options?.forceReload,
    }
  );
}
