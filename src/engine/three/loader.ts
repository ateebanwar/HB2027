import { loadIsolatedLibrary, type LibraryLoadOptions } from '@engine/isolation/library-guard';

export type ThreeNamespace = typeof import('three');
export type GLTFLoaderConstructor = typeof import('three/examples/jsm/loaders/GLTFLoader.js').GLTFLoader;
export type DRACOLoaderConstructor = typeof import('three/examples/jsm/loaders/DRACOLoader.js').DRACOLoader;
export type KTX2LoaderConstructor = typeof import('three/examples/jsm/loaders/KTX2Loader.js').KTX2Loader;
export type RoomEnvironmentConstructor =
  typeof import('three/examples/jsm/environments/RoomEnvironment.js').RoomEnvironment;
export type EffectComposerConstructor =
  typeof import('three/examples/jsm/postprocessing/EffectComposer.js').EffectComposer;
export type RenderPassConstructor =
  typeof import('three/examples/jsm/postprocessing/RenderPass.js').RenderPass;
export type GTAOPassConstructor =
  typeof import('three/examples/jsm/postprocessing/GTAOPass.js').GTAOPass;
export type UnrealBloomPassConstructor =
  typeof import('three/examples/jsm/postprocessing/UnrealBloomPass.js').UnrealBloomPass;
export type OutputPassConstructor =
  typeof import('three/examples/jsm/postprocessing/OutputPass.js').OutputPass;
export type ReflectorConstructor =
  typeof import('three/examples/jsm/objects/Reflector.js').Reflector;
export type ToCreasedNormalsFn =
  typeof import('three/examples/jsm/utils/BufferGeometryUtils.js').toCreasedNormals;

export interface ThreeLoadersBundle {
  readonly GLTFLoader: GLTFLoaderConstructor;
  readonly DRACOLoader: DRACOLoaderConstructor;
  readonly KTX2Loader: KTX2LoaderConstructor;
  readonly toCreasedNormals: ToCreasedNormalsFn;
}

export interface ThreeExtrasBundle {
  readonly RoomEnvironment: RoomEnvironmentConstructor;
  readonly EffectComposer: EffectComposerConstructor;
  readonly RenderPass: RenderPassConstructor;
  readonly GTAOPass: GTAOPassConstructor;
  readonly UnrealBloomPass: UnrealBloomPassConstructor;
  readonly OutputPass: OutputPassConstructor;
  readonly Reflector: ReflectorConstructor;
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

/** Lazily loads compressed GLTF, Draco, KTX2 loaders and geometry utils on demand. */
export function loadThreeLoaders(options?: LibraryLoadOptions): Promise<ThreeLoadersBundle> {
  return loadIsolatedLibrary<ThreeLoadersBundle>(
    'three-loaders',
    async () => {
      const [gltfMod, dracoMod, ktx2Mod, bufUtilsMod] = await Promise.all([
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('three/examples/jsm/loaders/DRACOLoader.js'),
        import('three/examples/jsm/loaders/KTX2Loader.js'),
        import('three/examples/jsm/utils/BufferGeometryUtils.js'),
      ]);
      return {
        GLTFLoader: gltfMod.GLTFLoader,
        DRACOLoader: dracoMod.DRACOLoader,
        KTX2Loader: ktx2Mod.KTX2Loader,
        toCreasedNormals: bufUtilsMod.toCreasedNormals,
      };
    },
    {
      timeoutMs: options?.timeoutMs ?? DEFAULT_THREE_TIMEOUT_MS,
      signal: options?.signal,
      forceReload: options?.forceReload,
    }
  );
}

/** Lazily loads RoomEnvironment IBL and postprocessing passes strictly inside three isolation. */
export function loadThreeExtras(options?: LibraryLoadOptions): Promise<ThreeExtrasBundle> {
  return loadIsolatedLibrary<ThreeExtrasBundle>(
    'three-extras',
    async () => {
      const [roomMod, composerMod, renderPassMod, gtaoMod, bloomMod, outputMod, reflectorMod] =
        await Promise.all([
          import('three/examples/jsm/environments/RoomEnvironment.js'),
          import('three/examples/jsm/postprocessing/EffectComposer.js'),
          import('three/examples/jsm/postprocessing/RenderPass.js'),
          import('three/examples/jsm/postprocessing/GTAOPass.js'),
          import('three/examples/jsm/postprocessing/UnrealBloomPass.js'),
          import('three/examples/jsm/postprocessing/OutputPass.js'),
          import('three/examples/jsm/objects/Reflector.js'),
        ]);
      return {
        RoomEnvironment: roomMod.RoomEnvironment,
        EffectComposer: composerMod.EffectComposer,
        RenderPass: renderPassMod.RenderPass,
        GTAOPass: gtaoMod.GTAOPass,
        UnrealBloomPass: bloomMod.UnrealBloomPass,
        OutputPass: outputMod.OutputPass,
        Reflector: reflectorMod.Reflector,
      };
    },
    {
      timeoutMs: options?.timeoutMs ?? DEFAULT_THREE_TIMEOUT_MS,
      signal: options?.signal,
      forceReload: options?.forceReload,
    }
  );
}
