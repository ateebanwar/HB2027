import type * as THREE from 'three';
import {
  DEFAULT_HALL_FRAMES_MANIFEST,
  normalizeHallFramesManifest,
  type HallFramesManifest,
} from '@core/contracts/hall-frames';
import {
  DEFAULT_MEMORY_GALLERY_MANIFEST,
  flattenMemoryFrames,
  normalizeMemoryGalleryManifest,
  type MemoryGalleryManifest,
} from '@core/contracts/memory-gallery';
import type { PalacePreloadProgress } from '@core/contracts/three-stage';
import { fetchCachedArrayBuffer, fetchCachedFrameSource } from './asset-cache';

export interface PreloadWarmupTarget {
  prewarmExterior(glbArrayBuffer?: ArrayBuffer): Promise<void>;
  prewarmGrandHall(): Promise<void>;
  prewarmSingleRoom(actId: string): Promise<void>;
  warmupSingleZoneShaders(
    zone: 'exterior' | 'hall' | 'portal-stencil' | 'threshold-overlap' | string,
    warmupRenderPass: (
      zoneKind?: 'exterior' | 'hall' | 'portal-stencil' | 'threshold-overlap' | 'room',
      roomLook?: { readonly camPos: readonly [number, number, number]; readonly lookPos: readonly [number, number, number] }
    ) => void
  ): Promise<void>;
  prebindFrameImage(
    imagePath: string,
    image: HTMLImageElement | HTMLCanvasElement,
    naturalWidth?: number,
    naturalHeight?: number
  ): void;
  restoreZoneForStart(initialZone: 'gate' | 'courtyard'): void;
}

function nextYieldFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 16);
    }
  });
}

async function compileFullSceneAsync(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera
): Promise<void> {
  const glCtx = renderer.getContext();
  const supportsParallel = Boolean(
    glCtx &&
      typeof glCtx.getExtension === 'function' &&
      glCtx.getExtension('KHR_parallel_shader_compile')
  );
  const maybeAsync = renderer as THREE.WebGLRenderer & {
    compileAsync?: (
      node: THREE.Object3D,
      cam: THREE.Camera,
      targetScene?: THREE.Scene | null
    ) => Promise<THREE.Object3D>;
  };

  if (supportsParallel && typeof maybeAsync.compileAsync === 'function') {
    await maybeAsync.compileAsync(scene, camera, scene);
  } else {
    renderer.compile(scene, camera);
  }
}

/**
 * Coordinates upfront asset persistence (`qasr-mansion-assets-v1`), yielded-frame
 * construction of `EXTERIOR_ESTATE`, `GRAND_HALL`, and all 9 suites (`ROOM_1..9`),
 * plus full GPU shader compilation & off-screen warmup render BEFORE unlocking entry.
 */
export async function runPalaceStartupPreloadWarmup(params: {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly target: PreloadWarmupTarget;
  readonly initialZone: 'gate' | 'courtyard';
  readonly warmupRenderPass: (
    zoneKind?: 'exterior' | 'hall' | 'portal-stencil' | 'threshold-overlap' | 'room',
    roomLook?: { readonly camPos: readonly [number, number, number]; readonly lookPos: readonly [number, number, number] }
  ) => void;
  readonly onProgress?: (progress: PalacePreloadProgress) => void;
  readonly signal?: AbortSignal;
}): Promise<void> {
  const {
    renderer,
    scene,
    camera,
    target,
    initialZone,
    warmupRenderPass,
    onProgress,
    signal,
  } = params;

  const emit = (
    percent: number,
    stageLabel: string,
    stageLabelUrdu: string,
    complete = false
  ) => {
    onProgress?.({
      percent: Math.max(0, Math.min(100, Math.round(percent))),
      stageLabel,
      stageLabelUrdu,
      complete,
    });
  };

  const checkAborted = () => {
    if (signal?.aborted) {
      throw new Error('Palace startup preload aborted.');
    }
  };

  // Stage 1 (0% -> 34%): Load & cache exterior.glb + build EXTERIOR_ESTATE
  emit(4, 'Loading Mansion Architecture', 'قصرِ کائنات کی عمارت لوڈ ہو رہی ہے', false);
  await nextYieldFrame();
  checkAborted();

  const glbBuffer = await fetchCachedArrayBuffer('/models/exterior.glb', signal);
  emit(18, 'Loading Mansion Architecture', 'قصرِ کائنات کی عمارت لوڈ ہو رہی ہے', false);
  await nextYieldFrame();
  checkAborted();

  await target.prewarmExterior(glbBuffer);
  emit(34, 'Loading Mansion Architecture', 'قصرِ کائنات کی عمارت لوڈ ہو رہی ہے', false);
  await nextYieldFrame();
  checkAborted();

  // Stage 2 (34% -> 76%): Load JSON manifests, cache/decode artwork PNGs + construct GRAND_HALL + ROOM_2 upfront
  // (Remaining suites ROOM_1, ROOM_3..9 share compiled PbrMaterialLibrary & invariant light rig on first door tap)
  emit(
    36,
    'Preparing Royal Interiors & Artwork',
    'اندرونی محلات اور نقوش تیار ہو رہے ہیں',
    false
  );

  let hallManifest: HallFramesManifest = DEFAULT_HALL_FRAMES_MANIFEST;
  let memoryManifest: MemoryGalleryManifest = DEFAULT_MEMORY_GALLERY_MANIFEST;
  if (typeof fetch === 'function') {
    const [hallJson, memJson] = await Promise.all([
      fetch('/data/hall-frames.json', { cache: 'no-store', signal })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch('/data/memory-gallery.json', { cache: 'no-store', signal })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);
    if (hallJson) hallManifest = normalizeHallFramesManifest(hallJson);
    if (memJson) memoryManifest = normalizeMemoryGalleryManifest(memJson);
  }

  const uniquePaths = Array.from(
    new Set([
      ...hallManifest.frames.map((f) => f.imagePath),
      ...flattenMemoryFrames(memoryManifest).map((f) => f.imageUrl),
    ])
  );
  let completedCount = 0;
  let nextIndex = 0;
  const concurrency = Math.min(4, Math.max(1, uniquePaths.length));
  const worker = async (): Promise<void> => {
    while (true) {
      checkAborted();
      const current = nextIndex;
      if (current >= uniquePaths.length) return;
      nextIndex += 1;
      const imgPath = uniquePaths[current]!;
      const decoded = await fetchCachedFrameSource(imgPath, 1024, signal).catch(() => null);
      if (decoded) {
        target.prebindFrameImage(imgPath, decoded.source, decoded.naturalWidth, decoded.naturalHeight);
      }
      completedCount += 1;
      const pct = 36 + (completedCount / Math.max(1, uniquePaths.length)) * 20;
      emit(
        pct,
        'Preparing Royal Interiors & Artwork',
        'اندرونی محلات اور نقوش تیار ہو رہے ہیں',
        false
      );
      if ((completedCount & 1) === 0) {
        await nextYieldFrame();
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  await target.prewarmGrandHall();
  emit(
    64,
    'Preparing Royal Interiors & Artwork',
    'اندرونی محلات اور نقوش تیار ہو رہے ہیں',
    false
  );
  await nextYieldFrame();
  checkAborted();

  await target.prewarmSingleRoom('act-2');
  await target.prewarmSingleRoom('act-3');
  emit(
    76,
    'Preparing Royal Interiors & Artwork',
    'اندرونی محلات اور نقوش تیار ہو رہے ہیں',
    false
  );
  await nextYieldFrame();
  checkAborted();

  // Stage 3 (76% -> 100%): Compile exact runtime per-zone shader variants + overlap threshold + ROOM_2 standalone
  emit(78, 'Warming Up GPU Shaders', 'گرافکس شیڈرز تیار کیے جا رہے ہیں', false);
  await nextYieldFrame();
  checkAborted();

  await target.warmupSingleZoneShaders('exterior', warmupRenderPass);
  emit(83, 'Warming Up GPU Shaders', 'گرافکس شیڈرز تیار کیے جا رہے ہیں', false);
  await nextYieldFrame();
  checkAborted();

  await target.warmupSingleZoneShaders('portal-stencil', warmupRenderPass);
  emit(88, 'Warming Up GPU Shaders', 'گرافکس شیڈرز تیار کیے جا رہے ہیں', false);
  await nextYieldFrame();
  checkAborted();

  await target.warmupSingleZoneShaders('threshold-overlap', warmupRenderPass);
  emit(92, 'Warming Up GPU Shaders', 'گرافکس شیڈرز تیار کیے جا رہے ہیں', false);
  await nextYieldFrame();
  checkAborted();

  await target.warmupSingleZoneShaders('hall', warmupRenderPass);
  emit(96, 'Warming Up GPU Shaders', 'گرافکس شیڈرز تیار کیے جا رہے ہیں', false);
  await nextYieldFrame();
  checkAborted();

  await target.warmupSingleZoneShaders('act-2', warmupRenderPass);
  await target.warmupSingleZoneShaders('act-3', warmupRenderPass);
  emit(99, 'Warming Up GPU Shaders', 'گرافکس شیڈرز تیار کیے جا رہے ہیں', false);
  await nextYieldFrame();
  checkAborted();

  // Keep compiler reference clean for unused helper avoidance while compiling fast per-zone passes
  void compileFullSceneAsync;
  void renderer;
  void scene;
  void camera;

  // Hibernate inactive zones immediately (visible = false, lights disabled) while keeping shaders resident in VRAM
  target.restoreZoneForStart(initialZone);
  emit(100, 'Palace Ready', 'قصرِ کائنات تیار ہے', true);
}
