import type * as THREE from 'three';
import type {
  DeviceCapabilities,
  QualityBudget,
} from '@core/contracts/chamber';
import type { CameraPose } from '@core/contracts/spatial';
import {
  createInactiveStargazingHudSnapshot,
  type StargazingHudSnapshot,
} from '@core/contracts/stargazing-room';
import {
  THREE_QUALITY_SPECS,
  type AvatarCompanionState,
  type BirthdayMomentStage,
  type CourtyardInteractionCallbacks,
  type FlyBackToGateOptions,
  type Gate3DTelemetry,
  type GateFlyThroughOptions,
  type GateFlyThroughTelemetry,
  type MemoryGalleryHudSnapshot,
  type PalacePreloadProgress,
  type PalaceStageTelemetry,
  type PalaceZone,
  type SealProjectedOffset,
  type ThreeCompileMode,
  type ThreeQualityTier,
  type ThreeStageSyncInput,
  type UnifiedPalace3DHandle,
  type VramSnapshot,
  type WingDoorPlaqueCanvasEntry,
} from '@core/contracts/three-stage';
import { coreEventBus } from '@core/events/bus';
import { createChamberSandbox } from '@engine/sandbox/resource-ledger';
import {
  createAvatarCompanionRig,
  type AvatarCompanionRig,
} from '../avatar/AvatarCompanionRig';
import {
  createMansionTourCameraRig,
  type MansionTourCameraRig,
} from '../camera/MansionTourCameraRig';
import {
  loadThreeCore,
  loadThreeExtras,
  type ThreeExtrasBundle,
} from '../loader';
import {
  createPbrMaterialLibrary,
  type PbrMaterialLibrary,
} from '../materials/PbrMaterialLibrary';
import {
  createPalaceEnvironmentMap,
  type PalaceEnvironmentHandle,
} from '../materials/palace-environment';
import { createTapToWalkNavigator } from '../navigation/TapToWalkNavigator';
import {
  createWalkableSurfacePhysics,
  type WalkableSurfacePhysics,
} from '../physics/WalkableSurfacePhysics';
import {
  acquireSharedRenderer,
  getRendererPoolStats,
  releaseSharedRenderer,
  type SharedRendererLease,
} from '../renderer-pool';
import { computeHallDoorAnchors } from '../scenes/mansion-layout';
import {
  createZoneStreamManager,
  type ZoneStreamManager,
} from '../zones/ZoneStreamManager';
import { captureVramSnapshot, disposeThreeScene } from '../vram-disposer';

export interface MountUnifiedPalaceStageOptions {
  readonly capabilities: DeviceCapabilities;
  readonly qualityBudget: QualityBudget;
  readonly cameraPose: CameraPose;
  readonly initialZone?: 'gate' | 'courtyard';
  readonly doorOpenProgress?: number;
  readonly signal?: AbortSignal;
  readonly onReady?: (telemetry: Gate3DTelemetry) => void;
  readonly onTelemetry?: (telemetry: Gate3DTelemetry) => void;
  readonly onFrameDelta?: (dtMs: number) => void;
  readonly onPreloadProgress?: (progress: PalacePreloadProgress) => void;
  readonly onSealScreenOffset?: (offset: SealProjectedOffset) => void;
  readonly courtyardCallbacks?: CourtyardInteractionCallbacks;
}

const SPRING_OMEGA = 7.5;

function computeWideFppFov(width: number, height: number): number {
  const aspect = Math.max(0.35, width / Math.max(1, height));
  if (aspect < 1) {
    return Math.min(76, Math.round(64 + (1 - aspect) * 16));
  }
  return aspect > 1.85 ? 60 : 64;
}

function capMobilePixelRatio(deviceDpr: number, viewportW: number): number {
  const winDpr =
    typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0
      ? window.devicePixelRatio
      : deviceDpr;
  const safeDpr = Number.isFinite(winDpr) && winDpr > 0 ? winDpr : 1;
  const isMobile = viewportW <= 768;
  return Math.min(safeDpr, isMobile ? 1.75 : 2.0);
}

function computeAdaptivePostScale(viewportW: number, tier: ThreeQualityTier): number {
  if (viewportW <= 768) {
    return 0.5;
  }
  return tier === 'ultra' ? 0.6 : 0.55;
}

/**
 * Zone-Streamed Photorealistic Mansion Tour 3D Stage:
 * - Zone 0 (`EXTERIOR_ESTATE`): loads ONLY exterior.glb + stairs + botanical grass.
 * - Zone 1 (`GRAND_HALL`): pre-warmed asynchronously <= 5m or door tap; unloads exterior past threshold.
 * - Zone 2 (`ROOM_1..9`): single active suite isolation, hibernating hall & freeing room VRAM on exit.
 * - Persistent `AvatarCompanionRoot` mounted at scene root across all zone transitions.
 * - Adaptive 0.5x mobile post-processing & 0.5x planar marble floor reflection + <= 1 shadow caster.
 */
export async function mountUnifiedPalaceStage(
  container: HTMLElement,
  options: MountUnifiedPalaceStageOptions
): Promise<UnifiedPalace3DHandle> {
  let qualityTier: ThreeQualityTier = options.qualityBudget.tier;
  let deviceDpr = options.capabilities.dpr;
  let viewportW = Math.max(1, container.clientWidth || options.capabilities.viewportWidth || 390);
  let viewportH = Math.max(1, container.clientHeight || options.capabilities.viewportHeight || 844);
  let appliedDpr = capMobilePixelRatio(deviceDpr, viewportW);
  let activePose: CameraPose = options.cameraPose;
  let reducedMotion = options.capabilities.motionPreference === 'reduced';
  let activeZone: PalaceZone = options.initialZone ?? 'gate';
  let activeFov = computeWideFppFov(viewportW, viewportH);

  let springX = 0;
  let springVelX = 0;
  let springY = 0;
  let springVelY = 0;

  let loadDurationMs = 0;
  let compileDurationMs = 0;
  let compileMode: ThreeCompileMode = 'skipped';
  let preloadPercent = 0;
  let preloadComplete = false;
  let preloaderUnlocked = false;
  let disposed = false;

  const sandbox = createChamberSandbox('unified-palace-3d');
  const abortController = new AbortController();
  const externalSignal = options.signal;
  const onExternalAbort = () => abortController.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  let lease: SharedRendererLease | null = null;
  let scene: THREE.Scene | null = null;
  let envHandle: PalaceEnvironmentHandle | null = null;
  let pbrLib: PbrMaterialLibrary | null = null;
  let zoneManager: ZoneStreamManager | null = null;
  let avatarRig: AvatarCompanionRig | null = null;
  let physics: WalkableSurfacePhysics | null = null;
  let rig: MansionTourCameraRig | null = null;
  let raycaster: THREE.Raycaster | null = null;
  let rayPointer: THREE.Vector2 | null = null;
  let camera: THREE.PerspectiveCamera | null = null;
  let composerTarget: THREE.WebGLRenderTarget | null = null;
  let composer: InstanceType<ThreeExtrasBundle['EffectComposer']> | null = null;
  let bloomPass: InstanceType<ThreeExtrasBundle['UnrealBloomPass']> | null = null;
  let outputPass: InstanceType<ThreeExtrasBundle['OutputPass']> | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let unregisterRaf: (() => void) | null = null;

  let sealTexReady = false;
  let cachedVisibleDoors = 0;
  let lastSceneDrawCalls = 0;
  let lastSceneTriangles = 0;
  let lastBirthdayStage: BirthdayMomentStage = 'idle';
  const INACTIVE_MEMORY_HUD: MemoryGalleryHudSnapshot = {
    active: false,
    roomTitleUrdu: 'یادوں کی گیلری',
    nearFrameId: null,
    nearFrameTitleUrdu: null,
    focusedFrameId: null,
    cardFloating: false,
    focusedFrame: null,
    nearVideoWall: false,
    videoReaderOpen: false,
    videoPlaying: false,
    videoSlideIndex: 0,
    videoSlideCount: 3,
    videoSlideTitleUrdu: null,
    videoSlideDetail: null,
    videoAudioDucked: false,
  };
  let lastMemHud: MemoryGalleryHudSnapshot = INACTIVE_MEMORY_HUD;
  let lastMemHudKey = '';
  const INACTIVE_STARGAZING_HUD: StargazingHudSnapshot = createInactiveStargazingHudSnapshot();
  let lastStarHud: StargazingHudSnapshot = INACTIVE_STARGAZING_HUD;
  let lastStarHudKey = '';
  let telescopeOverrideActive = false;
  let activeCourtyardCallbacks: CourtyardInteractionCallbacks | undefined = options.courtyardCallbacks;

  function isMemoryFocusLocked(): boolean {
    const hud = zoneManager?.getActiveRoomHandle()?.getMemoryHudSnapshot?.();
    return Boolean(hud?.focusedFrameId || hud?.videoReaderOpen);
  }

  function isStargazingFocusLocked(): boolean {
    const starHud = zoneManager?.getActiveRoomHandle()?.getStargazingHudSnapshot?.();
    return Boolean(starHud?.letterOpen || starHud?.telescopeActive);
  }

  function handleWallTargetArrival(targetId: string): void {
    const room = zoneManager?.getActiveRoomHandle();
    const snap = zoneManager?.getSnapshot();
    if (!room) return;
    if (snap?.activeRoomId === 'ROOM_2') {
      if (targetId.startsWith('room-act-2-mem-')) {
        const memId = targetId.replace('room-act-2-', '');
        room.handleRoomInteract?.({ tapTargetId: targetId, memoryFrameId: memId }, true);
      } else if (targetId === 'room-act-2-video') {
        room.handleRoomInteract?.({ tapTargetId: targetId, memoryAction: 'video-frame-tap' }, true);
      }
      return;
    }
    if (snap?.activeRoomId === 'ROOM_3' && targetId.startsWith('room-act-3-')) {
      room.handleRoomInteract?.({ tapTargetId: targetId }, true);
    }
  }

  function stepSpring(dtSec: number, targetX: number, targetY: number): void {
    if (reducedMotion) {
      springX = targetX * 0.15;
      springY = targetY * 0.15;
      springVelX = 0;
      springVelY = 0;
      return;
    }
    const clampedDt = Math.min(0.05, Math.max(0.001, dtSec));
    const substeps = clampedDt > 0.022 ? 2 : 1;
    const h = clampedDt / substeps;
    const k = SPRING_OMEGA * SPRING_OMEGA;
    const c = 2 * SPRING_OMEGA;
    for (let i = 0; i < substeps; i += 1) {
      const ax = -k * (springX - targetX) - c * springVelX;
      const ay = -k * (springY - targetY) - c * springVelY;
      springVelX += ax * h;
      springVelY += ay * h;
      springX += springVelX * h;
      springY += springVelY * h;
    }
  }

  function renderActivePipeline(overrideZoneKind?: 'exterior' | 'hall' | 'portal-stencil' | 'threshold-overlap' | 'room'): void {
    if (!lease || !scene || !camera) return;
    const stencilNow =
      overrideZoneKind === 'portal-stencil' ||
      (overrideZoneKind === undefined && (zoneManager?.isStencilActive() ?? false));
    if (bloomPass) {
      // Eliminate blinding mobile bloom glare ("chaka-chond") on smartphones; keep subtle accent bloom on desktop only
      bloomPass.enabled = qualityTier !== 'performance' && viewportW > 768;
    }
    if (composer && !stencilNow) {
      composer.render();
    } else {
      lease.renderer.render(scene, camera);
      lastSceneDrawCalls = lease.renderer.info.render.calls;
      lastSceneTriangles = lease.renderer.info.render.triangles;
    }
  }

  function captureTelemetry(): Gate3DTelemetry {
    const poolStats = getRendererPoolStats();
    const vram = lease ? captureVramSnapshot(lease.renderer) : null;
    const rs = rig?.getState();
    return {
      backend: lease?.backend ?? 'unavailable',
      compileMode,
      compileDurationMs,
      loadDurationMs,
      appliedDpr,
      qualityTier,
      drawCalls: lastSceneDrawCalls > 0 ? lastSceneDrawCalls : vram?.calls ?? 0,
      triangles: lastSceneTriangles > 0 ? lastSceneTriangles : vram?.triangles ?? 0,
      geometries: vram?.geometries ?? 0,
      textures: vram?.textures ?? 0,
      contextLostCount: lease?.getContextLostCount() ?? poolStats.contextLostCount,
      doorOpenProgress: rs?.doorOpenProgress ?? 0,
      sealChargeProgress: rs?.gateOpenedByTap ? 1 : 0,
      sealTextureReady: sealTexReady,
    };
  }

  function syncState(input: ThreeStageSyncInput): void {
    const prevDpr = appliedDpr;
    const w = Math.max(1, Math.floor(input.viewportWidth));
    const h = Math.max(1, Math.floor(input.viewportHeight));
    qualityTier = input.qualityTier;
    deviceDpr = input.deviceDpr;
    appliedDpr = capMobilePixelRatio(deviceDpr, w);
    const dprChanged = appliedDpr !== prevDpr;

    if (input.reducedMotion !== undefined) {
      reducedMotion = input.reducedMotion;
    }
    if (input.cameraPose) {
      activePose = input.cameraPose;
    }
    if (disposed || !lease || !camera) return;

    const resized = w !== viewportW || h !== viewportH;
    if (!resized && !dprChanged) return;

    viewportW = w;
    viewportH = h;
    activeFov = computeWideFppFov(w, h);
    camera.aspect = w / h;
    camera.fov = activeFov;
    camera.updateProjectionMatrix();

    lease.renderer.setPixelRatio(appliedDpr);
    lease.renderer.setSize(w, h, false);
    lease.renderer.toneMappingExposure = w <= 768 ? 0.88 : 0.94;
    if (composer) {
      composer.setPixelRatio(appliedDpr);
      composer.setSize(w, h);
    }

    const postScale = computeAdaptivePostScale(w, qualityTier);
    const postW = Math.max(1, Math.floor(w * postScale));
    const postH = Math.max(1, Math.floor(h * postScale));

    if (bloomPass) {
      bloomPass.enabled = qualityTier !== 'performance' && w > 768;
      bloomPass.setSize(postW, postH);
    }
    zoneManager?.resize(w, h, appliedDpr);
  }

  function dispose(): VramSnapshot {
    if (disposed) {
      return lease
        ? captureVramSnapshot(lease.renderer)
        : {
            geometries: 0,
            textures: 0,
            programs: 0,
            triangles: 0,
            calls: 0,
            canvasWidth: 0,
            canvasHeight: 0,
            disposedObjectCount: 0,
            disposedResourceCount: 0,
            contextLost: false,
          };
    }
    disposed = true;
    externalSignal?.removeEventListener('abort', onExternalAbort);
    abortController.abort();

    if (unregisterRaf) {
      unregisterRaf();
      unregisterRaf = null;
    }
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }

    let vramSnapshot: VramSnapshot = {
      geometries: 0,
      textures: 0,
      programs: 0,
      triangles: 0,
      calls: 0,
      canvasWidth: 0,
      canvasHeight: 0,
      disposedObjectCount: 0,
      disposedResourceCount: 0,
      contextLost: false,
    };

    if (bloomPass) {
      bloomPass.dispose();
      bloomPass = null;
    }
    if (outputPass) {
      outputPass.dispose();
      outputPass = null;
    }
    if (composer) {
      composer.dispose();
      composer = null;
    }
    if (composerTarget) {
      composerTarget.dispose();
      composerTarget = null;
    }

    if (avatarRig) {
      avatarRig.dispose();
      avatarRig = null;
    }
    if (zoneManager) {
      zoneManager.dispose();
      zoneManager = null;
    }

    if (scene && lease) {
      vramSnapshot = disposeThreeScene(scene, lease.renderer, {
        preserveContext: true,
        extraDisposables: [
          pbrLib,
          physics,
          envHandle,
        ],
      });
      releaseSharedRenderer(lease);
    }

    envHandle = null;
    pbrLib = null;
    physics = null;
    rig = null;
    raycaster = null;
    rayPointer = null;
    scene = null;
    lease = null;
    camera = null;
    sandbox.dispose();
    coreEventBus.emit('three:vram-disposed', vramSnapshot);
    return vramSnapshot;
  }

  try {
    const traceStep = (step: string): void => {
      if (typeof window !== 'undefined') {
        (window as Window & { __QASR_STAGE_STEP__?: string }).__QASR_STAGE_STEP__ = step;
      }
    };
    traceStep('loading-three');
    const loadStart = performance.now();
    const [three, extras] = await Promise.all([
      loadThreeCore({ signal: abortController.signal }),
      loadThreeExtras({ signal: abortController.signal }),
    ]);
    traceStep('three-loaded');

    if (disposed || abortController.signal.aborted) {
      throw new Error('UnifiedPalaceStage aborted before initialization.');
    }

    raycaster = new three.Raycaster();
    rayPointer = new three.Vector2();

    const initViewportW = Math.max(1, container.clientWidth || options.capabilities.viewportWidth || 390);
    const initViewportH = Math.max(1, container.clientHeight || options.capabilities.viewportHeight || 844);
    const initExposure = initViewportW <= 768 ? 0.88 : 0.94;
    const spec = THREE_QUALITY_SPECS[qualityTier];
    lease = acquireSharedRenderer(three, container, {
      antialias: spec.antialias,
      pixelRatio: appliedDpr,
      toneMappingExposure: initExposure,
    });
    lease.renderer.toneMapping = three.ACESFilmicToneMapping;
    lease.renderer.toneMappingExposure = initExposure;
    lease.renderer.outputColorSpace = three.SRGBColorSpace;
    // Keep shadowMap.enabled invariant from boot so Three.js NEVER recompiles USE_SHADOWMAP shaders mid-walk!
    lease.renderer.shadowMap.enabled = true;
    lease.renderer.shadowMap.type = three.PCFSoftShadowMap;
    lease.renderer.shadowMap.autoUpdate = false;
    lease.renderer.shadowMap.needsUpdate = true;
    lease.renderer.setPixelRatio(appliedDpr);

    viewportW = initViewportW;
    viewportH = initViewportH;
    activeFov = computeWideFppFov(viewportW, viewportH);

    camera = new three.PerspectiveCamera(activeFov, viewportW / viewportH, 0.12, 220);
    scene = new three.Scene();
    scene.background = new three.Color(0x0b161f);
    scene.fog = new three.FogExp2(0x16242f, 0.0045);

    const renderTargetW = Math.max(1, Math.floor(viewportW * appliedDpr));
    const renderTargetH = Math.max(1, Math.floor(viewportH * appliedDpr));
    composerTarget = new three.WebGLRenderTarget(renderTargetW, renderTargetH, {
      type: three.HalfFloatType,
      stencilBuffer: true,
    });
    composer = new extras.EffectComposer(lease.renderer, composerTarget);
    composer.setPixelRatio(appliedDpr);
    composer.setSize(viewportW, viewportH);

    const baseRenderPass = new extras.RenderPass(scene, camera);
    const activeRenderer = lease.renderer;
    const origBaseRender = baseRenderPass.render.bind(baseRenderPass);
    baseRenderPass.render = (rnd, writeBuf, readBuf, dtVal, maskActive) => {
      origBaseRender(rnd, writeBuf, readBuf, dtVal, maskActive);
      lastSceneDrawCalls = activeRenderer.info.render.calls;
      lastSceneTriangles = activeRenderer.info.render.triangles;
    };

    const initPostScale = computeAdaptivePostScale(viewportW, qualityTier);
    const postW = Math.max(1, Math.floor(viewportW * initPostScale));
    const postH = Math.max(1, Math.floor(viewportH * initPostScale));

    bloomPass = new extras.UnrealBloomPass(
      new three.Vector2(postW, postH),
      0.09,
      0.28,
      0.97
    );
    bloomPass.enabled = qualityTier !== 'performance' && viewportW > 768;
    outputPass = new extras.OutputPass();

    composer.addPass(baseRenderPass);
    composer.addPass(bloomPass);
    composer.addPass(outputPass);

    traceStep('pmrem-env');
    envHandle = createPalaceEnvironmentMap(three, lease.renderer, 'warm-palace');
    scene.environment = envHandle.texture;

    const maxAniso = lease.renderer.capabilities.getMaxAnisotropy();
    pbrLib = createPbrMaterialLibrary(three, qualityTier, maxAniso);
    physics = createWalkableSurfacePhysics(three);

    // Mount Persistent Cross-Zone AvatarCompanionRoot directly at top-level THREE.Scene root!
    avatarRig = createAvatarCompanionRig(three, physics);
    scene.add(avatarRig.root);

    zoneManager = createZoneStreamManager({
      three,
      scene,
      camera,
      renderer: lease.renderer,
      physics,
      pbrLib,
      Reflector: extras.Reflector,
      qualityTier,
      maxAnisotropy: maxAniso,
      composerTarget,
      initialViewport: { width: viewportW, height: viewportH, dpr: appliedDpr },
      abortSignal: abortController.signal,
    });

    traceStep('loading-active-zone');
    camera.position.set(0, 1.72, 36);
    camera.lookAt(0, 1.72, 0);
    camera.updateMatrixWorld();
    await zoneManager.initForZone(activeZone === 'courtyard' ? 'courtyard' : 'gate', {
      warmupRenderPass: (zoneKind, roomLook) => {
        if (zoneKind === 'hall' || zoneKind === 'portal-stencil' || zoneKind === 'threshold-overlap') {
          camera?.position.set(0, 1.72, zoneKind === 'portal-stencil' ? 5.2 : -1.5);
          camera?.lookAt(0, 1.72, -10.0);
          camera?.updateMatrixWorld();
          avatarRig?.syncForZone('GRAND_HALL');
          avatarRig?.setState('entrance_welcome');
          avatarRig?.update(0.016);
          renderActivePipeline(zoneKind);
          if (zoneKind === 'hall' || zoneKind === 'threshold-overlap') {
            camera?.position.set(0, 1.72, -4.5);
            camera?.lookAt(0, 1.72, 3.0);
            camera?.updateMatrixWorld();
            renderActivePipeline(zoneKind);
          }
          if (zoneKind === 'hall') {
            // Also sweep side galleries & rear doors so all hall & suite materials compile cleanly
            camera?.position.set(0, 1.72, -10.5);
            camera?.lookAt(3.75, 1.72, -16.78);
            camera?.updateMatrixWorld();
            renderActivePipeline(zoneKind);
          }
          return;
        }
        if (zoneKind === 'room') {
          avatarRig?.syncForZone('ROOM_2');
          avatarRig?.setState('entrance_welcome');
          avatarRig?.update(0.016);
          if (roomLook) {
            camera?.position.set(roomLook.camPos[0], roomLook.camPos[1], roomLook.camPos[2]);
            camera?.lookAt(roomLook.lookPos[0], roomLook.lookPos[1], roomLook.lookPos[2]);
            camera?.updateMatrixWorld();
            renderActivePipeline(zoneKind);
            camera?.position.set(roomLook.lookPos[0], roomLook.lookPos[1], roomLook.lookPos[2]);
            camera?.lookAt(roomLook.camPos[0], roomLook.camPos[1], roomLook.camPos[2]);
            camera?.updateMatrixWorld();
            renderActivePipeline(zoneKind);
            // Sweep right & left walls inside room so VideoWall renders cleanly
            camera?.lookAt(roomLook.lookPos[0] + 6.5, roomLook.lookPos[1], roomLook.lookPos[2]);
            camera?.updateMatrixWorld();
            renderActivePipeline(zoneKind);
            camera?.lookAt(roomLook.lookPos[0] - 6.5, roomLook.lookPos[1], roomLook.lookPos[2]);
            camera?.updateMatrixWorld();
            renderActivePipeline(zoneKind);
            return;
          }
        } else {
          camera?.position.set(0, 1.72, 36);
          camera?.lookAt(0, 1.72, 0);
          camera?.updateMatrixWorld();
          avatarRig?.syncForZone('EXTERIOR_ESTATE');
        }
        renderActivePipeline(zoneKind);
      },
      onPreloadProgress: (prog) => {
        preloadPercent = prog.percent;
        preloadComplete = prog.complete;
        options.onPreloadProgress?.(prog);
      },
    });
    if (disposed || abortController.signal.aborted) {
      throw new Error('UnifiedPalaceStage aborted during zone initialization.');
    }
    loadDurationMs = Number((performance.now() - loadStart).toFixed(2));
    const compileStart = performance.now();
    compileMode = 'compileAsync';

    const initSnap = zoneManager.getSnapshot();
    rig = createMansionTourCameraRig(
      three,
      initSnap.portalZ,
      physics,
      initSnap.groundForecourtY
    );
    rig.setHallHandle(zoneManager.getHallHandle());
    rig.setDoorAnchors(computeHallDoorAnchors(0));

    const navigator = createTapToWalkNavigator(
      three,
      physics,
      initSnap.portalZ,
      initSnap.groundForecourtY,
      (waypoints, finalStandPos, userStandPos) => {
        avatarRig?.escortAlongWaypoints(waypoints, finalStandPos, userStandPos);
      }
    );
    rig.setNavigator(navigator);

    rig.setCallbacks({
      onFocusedDoorChange: options.courtyardCallbacks?.onFocusedDoorChange,
      onWingDoorEnterCommit: options.courtyardCallbacks?.onWingDoorEnterCommit,
      onExteriorPhaseChange: options.courtyardCallbacks?.onExteriorPhaseChange,
      onWallTargetArrival: handleWallTargetArrival,
      onDoorOpenRequest: (actId, opening) => {
        if (opening) {
          void zoneManager?.prewarmRoom(actId);
        }
      },
      onExitGateOpenRequest: () => {
        zoneManager?.notifyExitToExteriorRequested();
      },
      onEntranceCelebration: () => {
        zoneManager?.getHallHandle()?.triggerEntranceCelebration();
        options.courtyardCallbacks?.onEntranceCelebration?.();
      },
    });

    if (activeZone === 'courtyard') {
      rig.forceInsideCourtyard();
    } else {
      rig.resetToExterior();
    }

    rig.update(camera, {
      dtSec: 0.016,
      elapsedSec: 0,
      parallaxX: 0,
      parallaxY: 0,
      baseFov: activeFov,
      aspect: viewportW / viewportH,
      reducedMotion,
    });
    zoneManager.syncForFrame(rig, 0, camera);
    avatarRig.syncForZone(zoneManager.getSnapshot().activeStreamZone);

    compileDurationMs = Number((performance.now() - compileStart).toFixed(2));
    traceStep('rendering-first-frame');
    renderActivePipeline();
    traceStep('ready');
    const readyTelemetry = captureTelemetry();
    options.onTelemetry?.(readyTelemetry);
    options.onReady?.(readyTelemetry);

    let lastTelemetryPushMs = 0;
    let lastPushedKey = '';
    unregisterRaf = sandbox.registerRaf((dtMs, elapsedMs) => {
      if (disposed || !lease || !scene || !camera || !rig || !zoneManager || lease.isReleased()) {
        return;
      }
      if (lease.getContextLostCount() > lease.getContextRestoredCount()) {
        return;
      }

      options.onFrameDelta?.(dtMs);

      const elapsedSec = elapsedMs * 0.001;
      const dtSec = dtMs * 0.001;
      stepSpring(dtSec, activePose.x, activePose.y);

      rig.setHallHandle(zoneManager.getHallHandle());
      const rs = rig.update(camera, {
        dtSec,
        elapsedSec,
        parallaxX: springX,
        parallaxY: springY,
        baseFov: activeFov,
        aspect: viewportW / viewportH,
        reducedMotion,
      });

      const activeRoomPre = zoneManager.getActiveRoomHandle();
      const telescopePose = activeRoomPre?.getTelescopeCameraPose?.() ?? null;
      if (telescopePose) {
        telescopeOverrideActive = true;
        camera.position.set(telescopePose.x, telescopePose.y, telescopePose.z);
        camera.rotation.set(telescopePose.pitch, telescopePose.yaw, 0, 'YXZ');
        if (Math.abs(camera.fov - telescopePose.fov) > 0.05) {
          camera.fov = telescopePose.fov;
          camera.updateProjectionMatrix();
        }
        camera.updateMatrixWorld();
      } else if (telescopeOverrideActive) {
        telescopeOverrideActive = false;
        if (Math.abs(camera.fov - activeFov) > 0.05) {
          camera.fov = activeFov;
          camera.updateProjectionMatrix();
        }
      }

      zoneManager.syncForFrame(rig, elapsedSec, camera);
      const snap = zoneManager.getSnapshot();
      avatarRig?.syncForZone(snap.activeStreamZone);
      avatarRig?.update(dtSec);

      activeZone = rs.insideMansion ? 'courtyard' : 'gate';
      const hall = zoneManager.getHallHandle();
      if (hall && snap.grandHallVisible) {
        cachedVisibleDoors = hall.countVisibleWingDoors(camera);
      } else {
        cachedVisibleDoors = 0;
      }
      const nextBdayStage: BirthdayMomentStage = hall?.getBirthdayStage() ?? 'idle';
      if (nextBdayStage !== lastBirthdayStage) {
        lastBirthdayStage = nextBdayStage;
        activeCourtyardCallbacks?.onBirthdayStageChange?.(nextBdayStage);
      }

      const activeRoom = zoneManager.getActiveRoomHandle();
      const nextMemHud: MemoryGalleryHudSnapshot =
        snap.activeRoomId === 'ROOM_2' && activeRoom?.getMemoryHudSnapshot
          ? activeRoom.getMemoryHudSnapshot()
          : INACTIVE_MEMORY_HUD;
      const nextMemKey = `${nextMemHud.active}|${nextMemHud.nearFrameId ?? ''}|${nextMemHud.focusedFrameId ?? ''}|${nextMemHud.cardFloating}|${nextMemHud.focusedFrame?.aspectRatio.toFixed(3) ?? 0}|${nextMemHud.nearVideoWall}|${nextMemHud.videoReaderOpen}|${nextMemHud.videoPlaying}|${nextMemHud.videoSlideIndex}|${nextMemHud.videoAudioDucked}`;
      if (nextMemKey !== lastMemHudKey) {
        lastMemHudKey = nextMemKey;
        lastMemHud = nextMemHud;
        activeCourtyardCallbacks?.onMemoryGalleryStateChange?.(nextMemHud);
      }

      const nextStarHud: StargazingHudSnapshot =
        snap.activeRoomId === 'ROOM_3' && activeRoom?.getStargazingHudSnapshot
          ? activeRoom.getStargazingHudSnapshot()
          : INACTIVE_STARGAZING_HUD;
      const nextStarKey = `${nextStarHud.active}|${nextStarHud.lanternLit}|${nextStarHud.letterOpen}|${nextStarHud.letterSaved}|${nextStarHud.wishLetterSent}|${nextStarHud.letterPhase}|${nextStarHud.balconyDoorsOpen}|${nextStarHud.onBalcony}|${nextStarHud.nearTelescope}|${nextStarHud.telescopeActive}|${nextStarHud.telescopeZoom}|${nextStarHud.isStarInFrame}|${Math.round(nextStarHud.gazeProgress01 * 45)}|${nextStarHud.starDescended}|${nextStarHud.skyMessageVisible}|${nextStarHud.wishText.length}`;
      if (nextStarKey !== lastStarHudKey) {
        lastStarHudKey = nextStarKey;
        lastStarHud = nextStarHud;
        activeCourtyardCallbacks?.onStargazingStateChange?.(nextStarHud);
      }

      renderActivePipeline();

      if (rs.insideMansion && options.onSealScreenOffset) {
        options.onSealScreenOffset({ offsetX: 0, offsetY: 0, scale: 1 });
      }

      if (elapsedMs - lastTelemetryPushMs >= 1000) {
        lastTelemetryPushMs = elapsedMs;
        const tel = captureTelemetry();
        const key = `${tel.drawCalls}|${tel.triangles}|${tel.geometries}|${tel.textures}|${tel.qualityTier}|${Math.round(tel.doorOpenProgress * 20)}`;
        if (key !== lastPushedKey) {
          lastPushedKey = key;
          options.onTelemetry?.(tel);
        }
      }
    }, 'zone-streamed-mansion-loop');

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry || disposed) return;
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          syncState({
            qualityTier,
            deviceDpr,
            viewportWidth: width,
            viewportHeight: height,
            cameraPose: activePose,
          });
        }
      });
      resizeObserver.observe(container);
    }

    return {
      setDoorOpenProgress(progress: number): void {
        if (progress > 0.5) {
          void zoneManager?.prewarmGrandHall();
          rig?.tapExteriorGate();
        }
      },
      setSealCalligraphyCanvas(): void {
        sealTexReady = true;
        options.onTelemetry?.(captureTelemetry());
      },
      setSealChargeProgress(): void {},
      setSealEngaged(): void {},
      triggerSealMilestonePulse(): void {},
      triggerSealUnlockSurge(): void {
        void zoneManager?.prewarmGrandHall();
        rig?.tapExteriorGate();
      },
      startGateFlyThrough(flyOptions?: GateFlyThroughOptions): void {
        void zoneManager?.prewarmGrandHall();
        rig?.tapExteriorGate();
        flyOptions?.onThresholdCrossed?.();
      },
      flyBackToGate(backOptions?: FlyBackToGateOptions): void {
        if (!zoneManager || !rig) return;
        void zoneManager.prewarmExterior().then(() => {
          if (disposed || !rig || !zoneManager || !camera) return;
          rig.resetToExterior();
          zoneManager.syncForFrame(rig, 0, camera);
          avatarRig?.syncForZone('EXTERIOR_ESTATE');
          backOptions?.onGateRestored?.();
        });
      },
      setPreloaderUnlocked(unlocked: boolean): void {
        const wasUnlocked = preloaderUnlocked;
        preloaderUnlocked = unlocked;
        if (unlocked && !wasUnlocked && rig && zoneManager && camera) {
          const explicitZone =
            typeof window !== 'undefined'
              ? new URLSearchParams(window.location.search).get('zone')
              : null;
          if (!explicitZone) {
            activeZone = 'gate';
            rig.resetToExterior();
            zoneManager.syncForFrame(rig, 0, camera);
            avatarRig?.syncForZone('EXTERIOR_ESTATE');
          }
        }
      },
      setWingDoorNamesCanvases(entries: readonly WingDoorPlaqueCanvasEntry[]): void {
        zoneManager?.applyWingDoorPlaques(entries);
      },
      applyDroneScrollDelta(deltaNormalized: number): void {
        if (!preloaderUnlocked || isMemoryFocusLocked() || isStargazingFocusLocked()) return;
        rig?.applyScrollDelta(deltaNormalized);
      },
      applyDroneHorizontalDelta(deltaNormalized: number): void {
        if (!preloaderUnlocked || isMemoryFocusLocked() || isStargazingFocusLocked()) return;
        rig?.applyHorizontalDelta(deltaNormalized);
      },
      applyFppLookDelta(deltaYawRad: number, deltaPitchRad: number): void {
        if (!preloaderUnlocked || isMemoryFocusLocked() || isStargazingFocusLocked()) return;
        rig?.applyFppLookDelta(deltaYawRad, deltaPitchRad);
      },
      tapExteriorGate(): boolean {
        if (!preloaderUnlocked) return false;
        void zoneManager?.prewarmGrandHall();
        return rig?.tapExteriorGate() ?? false;
      },
      toggleExteriorGate(): boolean {
        if (!preloaderUnlocked) return false;
        void zoneManager?.prewarmGrandHall();
        return rig?.toggleExteriorGate() ?? false;
      },
      handleCanvasTap(normalizedX: number, normalizedY: number): string | null {
        if (!preloaderUnlocked || disposed || !rig || !camera || !raycaster || !rayPointer || !zoneManager) {
          return null;
        }
        camera.updateMatrixWorld();
        scene?.updateMatrixWorld();
        rayPointer.set(normalizedX, normalizedY);
        raycaster.setFromCamera(rayPointer, camera);

        const rs = rig.getState();
        const ext = zoneManager.getExteriorHandle();
        const hall = zoneManager.getHallHandle();
        const room = zoneManager.getActiveRoomHandle();
        const snap = zoneManager.getSnapshot();

        if (!rs.insideMansion) {
          if (!ext) return null;
          const hits = raycaster.intersectObjects(ext.getGateHitMeshes(), false);
          if (hits.length > 0) {
            if (rs.approachProgress < 0.88) {
              if (rig.walkToExteriorGate()) {
                return '__gate__';
              }
            } else {
              void zoneManager.prewarmGrandHall();
              if (rig.toggleExteriorGate()) {
                return '__gate__';
              }
            }
          }
          return null;
        }

        // Inside Active Room (GRAND_HALL hibernated): Focus Lock + room photo/video walls + exit door
        if (snap.activeRoomId !== null && room) {
          const memHud = room.getMemoryHudSnapshot?.();
          if (memHud?.focusedFrameId || memHud?.videoReaderOpen) {
            if (memHud.focusedFrameId && !memHud.cardFloating) {
              const roomHits = raycaster.intersectObjects(room.getWallTapHitMeshes(), false);
              const firstHit = roomHits[0]?.object;
              if (firstHit?.userData?.memoryFrameId === memHud.focusedFrameId) {
                room.setMemoryCardFloating?.(true);
                return memHud.focusedFrameId;
              }
            }
            return memHud.focusedFrameId;
          }

          const roomHits = raycaster.intersectObjects(room.getWallTapHitMeshes(), false);
          const firstHit = roomHits[0]?.object;
          if (!firstHit) return null;

          const exitActId = firstHit.userData?.roomExitDoorActId;
          if (typeof exitActId === 'string') {
            zoneManager.notifyRoomExitDoorTapped(exitActId);
            rig.walkOutOfRoom(exitActId);
            return exitActId;
          }

          const memAction =
            typeof firstHit.userData?.memoryAction === 'string'
              ? firstHit.userData.memoryAction
              : null;
          if (memAction === 'video-prev' || memAction === 'video-next') {
            if (room.handleRoomInteract?.(firstHit.userData as Record<string, unknown>, false)) {
              return memAction;
            }
          }

          const rawTapId = firstHit.userData?.tapTargetId;
          if (typeof rawTapId === 'string') {
            const tapTarget = room
              .getWallTapTargets()
              .find((t) => t.targetId === rawTapId);
            const distToTarget = tapTarget
              ? Math.hypot(
                  tapTarget.targetPos[0] - rs.cameraX,
                  tapTarget.targetPos[2] - rs.cameraZ
                )
              : Infinity;

            if (memAction === 'frame-tap' || memAction === 'video-frame-tap') {
              const distToStand = tapTarget
                ? Math.hypot(
                    tapTarget.standPos[0] - rs.cameraX,
                    tapTarget.standPos[2] - rs.cameraZ
                  )
                : distToTarget;
              const dims = tapTarget
                ? { outerWidth: tapTarget.outerWidth, outerHeight: tapTarget.outerHeight }
                : undefined;
              const needsWalkAlign =
                memAction === 'frame-tap' ? distToStand > 0.45 : distToTarget > 3.9;
              if (needsWalkAlign) {
                if (rig.walkToWallTarget(rawTapId, dims)) {
                  return rawTapId;
                }
              } else if (
                room.handleRoomInteract?.(firstHit.userData as Record<string, unknown>, false)
              ) {
                if (tapTarget) {
                  rig.setLookTarget(tapTarget.lookYawRad, memAction === 'frame-tap' ? 0 : tapTarget.lookPitchRad);
                }
                return (
                  (typeof firstHit.userData?.memoryFrameId === 'string'
                    ? firstHit.userData.memoryFrameId
                    : null) ?? rawTapId
                );
              }
            } else if (typeof firstHit.userData?.stargazingInteract === 'string') {
              const starKind = firstHit.userData.stargazingInteract;
              const starSnap = room.getStargazingHudSnapshot?.();
              if (starKind === 'letter' && starSnap?.wishLetterSent) {
                return null;
              }
              if (starKind === 'lantern' || starKind === 'letter') {
                if (distToTarget <= 5.5 && room.handleRoomInteract?.(firstHit.userData as Record<string, unknown>, false)) {
                  return rawTapId;
                }
                if (rig.walkToWallTarget(rawTapId)) {
                  return rawTapId;
                }
              } else if (starKind === 'telescope') {
                if (!starSnap?.balconyDoorsOpen) {
                  return rawTapId;
                }
                if (distToTarget <= 2.35 && room.handleRoomInteract?.(firstHit.userData as Record<string, unknown>, false)) {
                  return rawTapId;
                }
                if (rig.walkToWallTarget(rawTapId)) {
                  return rawTapId;
                }
              } else if (starKind === 'balcony-door') {
                if (starSnap?.balconyDoorsOpen && rig.walkToWallTarget(rawTapId)) {
                  return rawTapId;
                }
                room.handleRoomInteract?.(firstHit.userData as Record<string, unknown>, false);
                return rawTapId;
              }
            } else if (rig.walkToWallTarget(rawTapId)) {
              return rawTapId;
            }
          }
          return null;
        }

        if (!hall) return null;

        if (hall.getBirthdayStage() === 'letter_unfolded') {
          if (Math.abs(normalizedX) > 0.55 || Math.abs(normalizedY) > 0.58) {
            hall.closeBirthdayLetter();
            return '__birthday_letter_close__';
          }
          return null;
        }

        // Tier 1: Strict Foreground Hero Layer (evaluated FIRST & exclusively when balloon/letter active)
        const activeBdayStage = hall.getBirthdayStage();
        if (
          activeBdayStage === 'balloon_ready' ||
          activeBdayStage === 'popping' ||
          activeBdayStage === 'letter_floating'
        ) {
          const birthdayHits = raycaster.intersectObjects(hall.getBirthdayHitMeshes(), false);
          const firstBirthdayHit = birthdayHits[0]?.object;
          const bdayInteract = firstBirthdayHit?.userData?.birthdayInteract;
          if (bdayInteract === 'balloon' && activeBdayStage === 'balloon_ready') {
            if (hall.tapBirthdayBalloon(camera)) {
              return '__birthday_balloon__';
            }
          } else if (bdayInteract === 'letter') {
            if (hall.tapBirthdayLetter(camera)) {
              return '__birthday_letter__';
            }
          }
        }

        const allInteractive = [
          ...hall.getRaycastHitMeshes(),
          ...hall.getWallTapHitMeshes(),
          ...(room ? room.getWallTapHitMeshes() : []),
        ];
        const hits = raycaster.intersectObjects(allInteractive, false);
        const firstHit = hits[0]?.object;
        if (!firstHit) {
          rig.focusDoor(null);
          return null;
        }

        const rawActId = firstHit.userData?.actId;
        if (typeof rawActId === 'string') {
          void zoneManager.prewarmRoom(rawActId);
          const anchor =
            hall.getWingDoorWorldAnchors().find((a) => a.actId === rawActId) ?? null;
          if (anchor) {
            const dist = Math.hypot(
              anchor.worldPosition[0] - rs.cameraX,
              anchor.worldPosition[2] - rs.cameraZ
            );
            const sameFloor = Math.abs(anchor.yBase - rs.groundFloorY) < 0.85;
            if (dist < 3.1 && sameFloor) {
              // Ensure wing door swings visibly open (~1.15s) before TapToWalk crosses threshold
              rig.openDoorIfClosed(rawActId, true);
              rig.walkIntoRoom(rawActId);
            } else if (!rig.walkToWingDoor(rawActId)) {
              rig.focusDoor(anchor);
            }
            return rawActId;
          }
        }

        const rawTapId = firstHit.userData?.tapTargetId;
        if (typeof rawTapId === 'string') {
          if (rawTapId === 'entrance-exit') {
            zoneManager.notifyExitToExteriorRequested();
            if (rs.gateOpenedByTap && rs.doorOpenProgress >= 0.35) {
              if (rig.walkOutOfExteriorGate()) {
                return rawTapId;
              }
            } else if (rs.cameraZ >= -2.5 && Math.abs(rs.cameraX) <= 3.0 && rs.groundFloorY < 0.85) {
              rig.openInteriorExitGate();
              return rawTapId;
            }
          }
          if (rig.walkToWallTarget(rawTapId)) {
            return rawTapId;
          }
        }

        rig.focusDoor(null);
        return null;
      },
      focusWingDoor(actId: string | null): void {
        if (!rig || !zoneManager) return;
        const hall = zoneManager.getHallHandle();
        if (actId === null) {
          rig.focusDoor(null);
          return;
        }
        void zoneManager.prewarmRoom(actId);
        const anchor =
          (hall?.getWingDoorWorldAnchors() ?? computeHallDoorAnchors(0)).find(
            (a) => a.actId === actId
          ) ?? null;
        rig.focusDoor(anchor);
      },
      closeBirthdayLetter(): boolean {
        return zoneManager?.getHallHandle()?.closeBirthdayLetter() ?? false;
      },
      stepMemoryVideoSlide(delta: -1 | 1): boolean {
        return zoneManager?.getActiveRoomHandle()?.stepVideoSlide?.(delta) ?? false;
      },
      setMemoryCardFloating(floating: boolean): boolean {
        return zoneManager?.getActiveRoomHandle()?.setMemoryCardFloating?.(floating) ?? false;
      },
      exitMemoryFocusLock(): boolean {
        return zoneManager?.getActiveRoomHandle()?.exitMemoryFocusLock?.() ?? false;
      },
      setMemoryVideoReaderOpen(open: boolean): boolean {
        return zoneManager?.getActiveRoomHandle()?.setMemoryVideoReaderOpen?.(open) ?? false;
      },
      toggleMemoryVideoPlayback(): boolean {
        return zoneManager?.getActiveRoomHandle()?.toggleVideoPlayback?.() ?? false;
      },
      updateStargazingWishText(wishText: string): boolean {
        return zoneManager?.getActiveRoomHandle()?.updateStargazingWishText?.(wishText) ?? false;
      },
      submitStargazingWishLetter(wishText: string): boolean {
        return zoneManager?.getActiveRoomHandle()?.submitStargazingWishLetter?.(wishText) ?? false;
      },
      closeStargazingWishLetter(): boolean {
        return zoneManager?.getActiveRoomHandle()?.closeStargazingWishLetter?.() ?? false;
      },
      setTelescopeActive(active: boolean): boolean {
        return zoneManager?.getActiveRoomHandle()?.setTelescopeActive?.(active) ?? false;
      },
      panTelescopeView(deltaYawRad: number, deltaPitchRad: number): boolean {
        return zoneManager?.getActiveRoomHandle()?.panTelescopeView?.(deltaYawRad, deltaPitchRad) ?? false;
      },
      setTelescopeZoom(zoom: number): boolean {
        return zoneManager?.getActiveRoomHandle()?.setTelescopeZoom?.(zoom) ?? false;
      },
      setCourtyardCallbacks(callbacks: CourtyardInteractionCallbacks): void {
        activeCourtyardCallbacks = callbacks;
        rig?.setCallbacks({
          onFocusedDoorChange: callbacks.onFocusedDoorChange,
          onWingDoorEnterCommit: callbacks.onWingDoorEnterCommit,
          onExteriorPhaseChange: callbacks.onExteriorPhaseChange,
          onWallTargetArrival: handleWallTargetArrival,
          onDoorOpenRequest: (actId, opening) => {
            if (opening) {
              void zoneManager?.prewarmRoom(actId);
            }
          },
          onExitGateOpenRequest: () => {
            zoneManager?.notifyExitToExteriorRequested();
          },
          onEntranceCelebration: () => {
            zoneManager?.getHallHandle()?.triggerEntranceCelebration();
            callbacks.onEntranceCelebration?.();
          },
        });
      },
      setAvatarState(nextState: AvatarCompanionState): void {
        avatarRig?.setState(nextState);
      },
      getAvatarState(): AvatarCompanionState {
        return avatarRig?.getState() ?? 'hidden';
      },
      escortAlongWaypoints(
        waypoints: readonly (readonly [number, number, number])[],
        finalStandPos: readonly [number, number, number],
        userStandPos: readonly [number, number, number]
      ): void {
        avatarRig?.escortAlongWaypoints(waypoints, finalStandPos, userStandPos);
      },
      syncPalaceZone(zone: 'gate' | 'courtyard'): void {
        if (disposed || !rig || !zoneManager || !camera) return;
        const rs = rig.getState();
        if (zone === 'courtyard') {
          void zoneManager.prewarmGrandHall().then(() => {
            if (disposed || !rig || !zoneManager || !camera) return;
            if (!rig.getState().insideMansion) {
              rig.forceInsideCourtyard();
            }
            zoneManager.syncForFrame(rig, 0, camera);
            avatarRig?.syncForZone('GRAND_HALL');
          });
        } else if (rs.insideMansion) {
          void zoneManager.prewarmExterior().then(() => {
            if (disposed || !rig || !zoneManager || !camera) return;
            rig.resetToExterior();
            zoneManager.syncForFrame(rig, 0, camera);
            avatarRig?.syncForZone('EXTERIOR_ESTATE');
          });
        }
      },
      getGateFlyThroughTelemetry(): GateFlyThroughTelemetry {
        const rs = rig?.getState();
        return {
          active: Boolean(rs && !rs.insideMansion && rs.gateOpenedByTap),
          progress: rs?.entryProgress ?? 0,
          doorOpenProgress: rs?.doorOpenProgress ?? 0,
          cameraZ: rs?.cameraZ ?? 42,
        };
      },
      getPalaceStageTelemetry(): PalaceStageTelemetry {
        const rs = rig?.getState();
        const snap = zoneManager?.getSnapshot();
        const hall = zoneManager?.getHallHandle();
        return {
          activeZone,
          streamZone: snap?.activeStreamZone ?? 'EXTERIOR_ESTATE',
          flyProgress: rs?.entryProgress ?? 0,
          doorOpenProgress: rs?.doorOpenProgress ?? 0,
          cameraPosition: [rs?.cameraX ?? 0, rs?.cameraY ?? 1.72, rs?.cameraZ ?? 42],
          cameraEyeHeightY: rs?.cameraY ?? 1.72,
          fppYawRad: rs?.fppYawRad ?? 0,
          fppPitchRad: rs?.fppPitchRad ?? 0,
          doorDepthSpreadZ: hall?.getDoorDepthSpreadZ() ?? 11.98,
          visibleWingDoorsCount: cachedVisibleDoors,
          mansionRendered: Boolean(hall && snap?.grandHallVisible && !disposed),
          exteriorLoaded: Boolean(snap?.exteriorLoaded && !disposed),
          grandHallLoaded: Boolean(snap?.grandHallLoaded && !disposed),
          grandHallVisible: Boolean(snap?.grandHallVisible && !disposed),
          activeRoomId: snap?.activeRoomId ?? null,
          loadedRoomIds: snap?.loadedRoomIds ?? [],
          activeShadowCasters: snap?.activeShadowCasters ?? 0,
          avatarPersistentInScene: Boolean(scene && avatarRig?.isPersistentInScene(scene)),
          avatarState: avatarRig?.getState() ?? 'hidden',
          avatarPosition: avatarRig?.getPosition() ?? [0, 0, -2],
          exteriorSizeMeters: snap?.glbSizeMeters ?? [0, 0, 0],
          approachProgress: rs?.approachProgress ?? 0,
          gateOpenedByTap: rs?.gateOpenedByTap ?? false,
          entryProgress: rs?.entryProgress ?? 0,
          onStaircase: rs?.onStaircase ?? false,
          floorLevel: rs?.floorLevel ?? 'exterior',
          groundFloorY: rs?.groundFloorY ?? snap?.groundForecourtY ?? -2.84,
          stairProgress: rs?.stairProgress ?? 0,
          droneScrollProgress: rs?.insideMansion ? 1 : rs?.approachProgress ?? 0,
          focusedActId: rs?.focusedActId ?? null,
          doorEntryProgress: rs?.doorEntryProgress ?? 0,
          cameraBankRad: 0,
          ibEnvironmentReady: Boolean(envHandle && scene?.environment),
          autoWalking: rs?.autoWalking ?? false,
          autoWalkTargetId: rs?.autoWalkTargetId ?? null,
          entranceCelebrationActive: hall?.isEntranceCelebrationActive() ?? false,
          birthdayStage: hall?.getBirthdayStage() ?? 'idle',
          preloadPercent,
          preloadComplete,
          avatarAnchors: avatarRig?.getAnchorSnapshot() ?? hall?.getAvatarAnchorSnapshot(),
          memoryGalleryState: lastMemHud,
          stargazingState: lastStarHud,
        };
      },
      syncState,
      getTelemetry: captureTelemetry,
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
