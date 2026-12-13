import type * as THREE from 'three';
import {
  DEFAULT_MEMORY_GALLERY_MANIFEST,
  flattenMemoryFrames,
} from '@core/contracts/memory-gallery';
import { PALACE_PHOTO_FRAME_MANIFEST } from '@core/contracts/photo-frames';
import type { PalacePreloadProgress } from '@core/contracts/three-stage';
import { HALL_DOOR_PLACEMENTS } from '../scenes/mansion-layout';
import { fetchCachedArrayBuffer, fetchCachedDecodedImage } from './asset-cache';

export interface PreloadWarmupTarget {
  prewarmExterior(glbArrayBuffer?: ArrayBuffer): Promise<void>;
  prewarmGrandHall(): Promise<void>;
  prewarmSingleRoom(actId: string): Promise<void>;
  warmupSingleZoneShaders(
    zone: 'exterior' | 'hall' | 'portal-stencil' | string,
    warmupRenderPass: (
      zoneKind?: 'exterior' | 'hall' | 'portal-stencil' | 'room',
      roomLook?: { readonly camPos: readonly [number, number, number]; readonly lookPos: readonly [number, number, number] }
    ) => void
  ): Promise<void>;
  prebindFrameImage(imagePath: string, image: HTMLImageElement): void;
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
    zoneKind?: 'exterior' | 'hall' | 'portal-stencil' | 'room',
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

  // Stage 2 (34% -> 76%): Cache/decode all 12 artwork PNGs + construct GRAND_HALL + ROOM_1..9
  emit(
    36,
    'Preparing Royal Interiors & Artwork',
    'اندرونی محلات اور نقوش تیار ہو رہے ہیں',
    false
  );
  const framePaths = [
    ...PALACE_PHOTO_FRAME_MANIFEST.map((f) => f.imagePath),
    ...flattenMemoryFrames(DEFAULT_MEMORY_GALLERY_MANIFEST).map((f) => f.imageUrl),
  ];
  for (let i = 0; i < framePaths.length; i += 1) {
    checkAborted();
    const imgPath = framePaths[i]!;
    const decoded = await fetchCachedDecodedImage(imgPath, signal).catch(() => null);
    if (decoded) {
      target.prebindFrameImage(imgPath, decoded);
    }
    const pct = 36 + ((i + 1) / Math.max(1, framePaths.length)) * 16;
    emit(
      pct,
      'Preparing Royal Interiors & Artwork',
      'اندرونی محلات اور نقوش تیار ہو رہے ہیں',
      false
    );
    if ((i & 1) === 1) {
      await nextYieldFrame();
    }
  }

  await target.prewarmGrandHall();
  emit(
    58,
    'Preparing Royal Interiors & Artwork',
    'اندرونی محلات اور نقوش تیار ہو رہے ہیں',
    false
  );
  await nextYieldFrame();
  checkAborted();

  for (let i = 0; i < HALL_DOOR_PLACEMENTS.length; i += 1) {
    checkAborted();
    const door = HALL_DOOR_PLACEMENTS[i]!;
    await target.prewarmSingleRoom(door.actId);
    const pct = 59 + ((i + 1) / HALL_DOOR_PLACEMENTS.length) * 17;
    emit(
      pct,
      'Preparing Royal Interiors & Artwork',
      'اندرونی محلات اور نقوش تیار ہو رہے ہیں',
      false
    );
    await nextYieldFrame();
  }

  // Stage 3 (76% -> 100%): Compile exact runtime per-zone shader variants + stencil portal transition + all 9 rooms
  emit(78, 'Warming Up GPU Shaders', 'گرافکس شیڈرز تیار کیے جا رہے ہیں', false);
  await nextYieldFrame();
  checkAborted();

  await target.warmupSingleZoneShaders('exterior', warmupRenderPass);
  emit(82, 'Warming Up GPU Shaders', 'گرافکس شیڈرز تیار کیے جا رہے ہیں', false);
  await nextYieldFrame();
  checkAborted();

  await target.warmupSingleZoneShaders('hall', warmupRenderPass);
  emit(87, 'Warming Up GPU Shaders', 'گرافکس شیڈرز تیار کیے جا رہے ہیں', false);
  await nextYieldFrame();
  checkAborted();

  await target.warmupSingleZoneShaders('portal-stencil', warmupRenderPass);
  emit(90, 'Warming Up GPU Shaders', 'گرافکس شیڈرز تیار کیے جا رہے ہیں', false);
  await nextYieldFrame();
  checkAborted();

  // Warm up all 9 rooms so shared 3-light shader + every frame PNG uploads upfront cleanly
  for (let i = 0; i < HALL_DOOR_PLACEMENTS.length; i += 1) {
    checkAborted();
    await target.warmupSingleZoneShaders(HALL_DOOR_PLACEMENTS[i]!.actId, warmupRenderPass);
    const pct = 91 + ((i + 1) / HALL_DOOR_PLACEMENTS.length) * 8;
    emit(pct, 'Warming Up GPU Shaders', 'گرافکس شیڈرز تیار کیے جا رہے ہیں', false);
  }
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
