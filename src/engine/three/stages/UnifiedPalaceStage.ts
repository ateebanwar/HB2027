import type * as THREE from 'three';
import type {
  DeviceCapabilities,
  QualityBudget,
} from '@core/contracts/chamber';
import type { CameraPose } from '@core/contracts/spatial';
import {
  THREE_QUALITY_SPECS,
  type CourtyardInteractionCallbacks,
  type FlyBackToGateOptions,
  type Gate3DTelemetry,
  type GateFlyThroughOptions,
  type GateFlyThroughTelemetry,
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
  createMansionTourCameraRig,
  type MansionTourCameraRig,
} from '../camera/MansionTourCameraRig';
import {
  loadThreeCore,
  loadThreeExtras,
  type ThreeExtrasBundle,
} from '../loader';
import {
  createMansionInteriorMaterials,
  type MansionInteriorMaterialBundle,
} from '../materials/mansion-interior-materials';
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
import {
  buildExteriorPalace,
  type ExteriorPalaceHandle,
} from '../scenes/exterior-palace-loader';
import {
  buildMansionHall,
  type MansionHallHandle,
} from '../scenes/mansion-hall-builder';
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

function capMobilePixelRatio(deviceDpr: number): number {
  const winDpr =
    typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0
      ? window.devicePixelRatio
      : deviceDpr;
  const safeDpr = Number.isFinite(winDpr) && winDpr > 0 ? winDpr : 1;
  return Math.min(safeDpr, 2);
}

/**
 * Photorealistic Mansion Tour 3D Stage combining `public/models/exterior.glb`,
 * rebuilt crisp exterior stairs, WebGL Stencil portal threshold into the double-height
 * ivory & mahogany interior hall, procedural PMREM IBL, MultiplyBlending contact shadows,
 * 9 expanded 9.6m x 10.8m suites, and Dijkstra shortest-path Tap-to-Walk navigation.
 */
export async function mountUnifiedPalaceStage(
  container: HTMLElement,
  options: MountUnifiedPalaceStageOptions
): Promise<UnifiedPalace3DHandle> {
  let qualityTier: ThreeQualityTier = options.qualityBudget.tier;
  let deviceDpr = options.capabilities.dpr;
  let appliedDpr = capMobilePixelRatio(deviceDpr);
  let activePose: CameraPose = options.cameraPose;
  let reducedMotion = options.capabilities.motionPreference === 'reduced';
  let activeZone: PalaceZone = options.initialZone ?? 'gate';

  let viewportW = Math.max(1, container.clientWidth || options.capabilities.viewportWidth || 390);
  let viewportH = Math.max(1, container.clientHeight || options.capabilities.viewportHeight || 844);
  let activeFov = computeWideFppFov(viewportW, viewportH);

  let springX = 0;
  let springVelX = 0;
  let springY = 0;
  let springVelY = 0;

  let loadDurationMs = 0;
  let compileDurationMs = 0;
  let compileMode: ThreeCompileMode = 'skipped';
  let disposed = false;

  const sandbox = createChamberSandbox('unified-palace-3d');
  const abortController = new AbortController();
  const externalSignal = options.signal;
  const onExternalAbort = () => abortController.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  let lease: SharedRendererLease | null = null;
  let scene: THREE.Scene | null = null;
  let envHandle: PalaceEnvironmentHandle | null = null;
  let materials: MansionInteriorMaterialBundle | null = null;
  let exteriorHandle: ExteriorPalaceHandle | null = null;
  let hallHandle: MansionHallHandle | null = null;
  let physics: WalkableSurfacePhysics | null = null;
  let rig: MansionTourCameraRig | null = null;
  let raycaster: THREE.Raycaster | null = null;
  let rayPointer: THREE.Vector2 | null = null;
  let camera: THREE.PerspectiveCamera | null = null;
  let composerTarget: THREE.WebGLRenderTarget | null = null;
  let composer: InstanceType<ThreeExtrasBundle['EffectComposer']> | null = null;
  let gtaoPass: InstanceType<ThreeExtrasBundle['GTAOPass']> | null = null;
  let bloomPass: InstanceType<ThreeExtrasBundle['UnrealBloomPass']> | null = null;
  let outputPass: InstanceType<ThreeExtrasBundle['OutputPass']> | null = null;
  let stencilActiveNow = false;
  let resizeObserver: ResizeObserver | null = null;
  let unregisterRaf: (() => void) | null = null;

  let sealTexReady = false;
  let cachedVisibleDoors = 0;
  let doorBlockerInstalled = false;
  let shadowNeedsInitialBake = true;
  let lastShadowDoorProgress = -1;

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
      drawCalls: vram?.calls ?? 0,
      triangles: vram?.triangles ?? 0,
      geometries: vram?.geometries ?? 0,
      textures: vram?.textures ?? 0,
      contextLostCount: lease?.getContextLostCount() ?? poolStats.contextLostCount,
      doorOpenProgress: rs?.doorOpenProgress ?? 0,
      sealChargeProgress: rs?.gateOpenedByTap ? 1 : 0,
      sealTextureReady: sealTexReady,
    };
  }

  function syncSceneVisibilityForRig(): void {
    if (!rig || !exteriorHandle || !hallHandle) return;
    const rs = rig.getState();
    const portalZ = exteriorHandle.portalZ;
    const camZ = camera ? camera.position.z : rs.cameraZ;
    if (physics) {
      hallHandle.syncDoorBlockers(physics);
      const blocker = exteriorHandle.getClosedDoorBlocker();
      if (rs.gateOpenedByTap && doorBlockerInstalled) {
        physics.removeObstacle(blocker);
        doorBlockerInstalled = false;
      } else if (!rs.gateOpenedByTap && !doorBlockerInstalled) {
        physics.addObstacle(blocker);
        doorBlockerInstalled = true;
      }
    }

    if (!rs.insideMansion) {
      exteriorHandle.setExteriorVisible(true);
      exteriorHandle.setDoorOpenProgress(rs.doorOpenProgress);
      const portalActive = rs.doorOpenProgress > 0.005;
      hallHandle.group.visible = portalActive;
      hallHandle.setInteriorExitDoorVisible(false);
      hallHandle.interiorLightsGroup.visible = portalActive;
      // Turn off stencil clipping BEFORE reaching doorway (camZ <= portalZ + 1.8m) so vestibule & hall never disappear!
      const useStencilMask = portalActive && camZ > portalZ + 1.8;
      stencilActiveNow = useStencilMask;
      hallHandle.setStencilMasked(useStencilMask);
      exteriorHandle.setPortalStencilActive(useStencilMask);
      if (gtaoPass) {
        gtaoPass.enabled = qualityTier !== 'performance' && !useStencilMask;
      }
      if (scene?.fog) {
        (scene.fog as THREE.FogExp2).color.setHex(0xc2d5e3);
        (scene.fog as THREE.FogExp2).density = 0.0022;
      }
      if (lease) {
        lease.renderer.shadowMap.enabled = true;
        lease.renderer.shadowMap.autoUpdate = false;
        if (
          shadowNeedsInitialBake ||
          Math.abs(rs.doorOpenProgress - lastShadowDoorProgress) > 0.004
        ) {
          lease.renderer.shadowMap.needsUpdate = true;
          shadowNeedsInitialBake = false;
          lastShadowDoorProgress = rs.doorOpenProgress;
        }
      }
      activeZone = 'gate';
    } else {
      stencilActiveNow = false;
      exteriorHandle.setExteriorVisible(false);
      exteriorHandle.setPortalStencilActive(false);
      hallHandle.group.visible = true;
      hallHandle.setInteriorExitDoorVisible(true);
      hallHandle.interiorLightsGroup.visible = true;
      hallHandle.setStencilMasked(false);
      if (gtaoPass) {
        gtaoPass.enabled = qualityTier !== 'performance';
      }
      if (scene?.fog) {
        (scene.fog as THREE.FogExp2).color.setHex(0x28211a);
        (scene.fog as THREE.FogExp2).density = 0.0018;
      }
      if (lease) {
        lease.renderer.shadowMap.autoUpdate = false;
        lease.renderer.shadowMap.enabled = false;
      }
      activeZone = 'courtyard';
    }
  }

  function syncState(input: ThreeStageSyncInput): void {
    const prevDpr = appliedDpr;
    qualityTier = input.qualityTier;
    deviceDpr = input.deviceDpr;
    appliedDpr = capMobilePixelRatio(deviceDpr);
    const dprChanged = appliedDpr !== prevDpr;

    if (input.reducedMotion !== undefined) {
      reducedMotion = input.reducedMotion;
    }
    if (input.cameraPose) {
      activePose = input.cameraPose;
    }
    if (disposed || !lease || !camera) return;

    const w = Math.max(1, Math.floor(input.viewportWidth));
    const h = Math.max(1, Math.floor(input.viewportHeight));
    const resized = w !== viewportW || h !== viewportH;
    if (!resized && !dprChanged) return;

    viewportW = w;
    viewportH = h;
    activeFov = computeWideFppFov(w, h);
    camera.aspect = w / h;
    camera.fov = activeFov;
    camera.updateProjectionMatrix();

    lease.renderer.setPixelRatio(Math.min(appliedDpr, 2));
    lease.renderer.setSize(w, h, false);
    if (composer) {
      composer.setPixelRatio(Math.min(appliedDpr, 2));
      composer.setSize(w, h);
    }
    if (gtaoPass) {
      gtaoPass.enabled = qualityTier !== 'performance' && !stencilActiveNow;
      gtaoPass.setSize(w, h);
    }
    if (bloomPass) {
      bloomPass.enabled = qualityTier !== 'performance';
      bloomPass.setSize(w, h);
    }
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

    if (gtaoPass) {
      gtaoPass.dispose();
      gtaoPass = null;
    }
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

    if (scene && lease) {
      vramSnapshot = disposeThreeScene(scene, lease.renderer, {
        preserveContext: true,
        extraDisposables: [
          materials,
          exteriorHandle,
          hallHandle,
          physics,
          envHandle,
        ],
      });
      releaseSharedRenderer(lease);
    }

    envHandle = null;
    materials = null;
    exteriorHandle = null;
    hallHandle = null;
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

    const spec = THREE_QUALITY_SPECS[qualityTier];
    lease = acquireSharedRenderer(three, container, {
      antialias: spec.antialias,
      pixelRatio: Math.min(appliedDpr, 2),
      toneMappingExposure: 1.1,
    });
    lease.renderer.toneMapping = three.ACESFilmicToneMapping;
    lease.renderer.toneMappingExposure = 1.1;
    lease.renderer.outputColorSpace = three.SRGBColorSpace;
    lease.renderer.shadowMap.enabled = true;
    lease.renderer.shadowMap.type = three.PCFSoftShadowMap;
    lease.renderer.shadowMap.autoUpdate = false;
    lease.renderer.shadowMap.needsUpdate = true;
    lease.renderer.setPixelRatio(appliedDpr);

    viewportW = Math.max(1, container.clientWidth || options.capabilities.viewportWidth || 390);
    viewportH = Math.max(1, container.clientHeight || options.capabilities.viewportHeight || 844);
    activeFov = computeWideFppFov(viewportW, viewportH);

    camera = new three.PerspectiveCamera(activeFov, viewportW / viewportH, 0.08, 220);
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

    gtaoPass = new extras.GTAOPass(scene, camera, viewportW, viewportH);
    gtaoPass.output = extras.GTAOPass.OUTPUT.Default;
    gtaoPass.blendIntensity = 0.44;
    gtaoPass.updateGtaoMaterial({
      radius: 0.36,
      distanceExponent: 1.4,
      thickness: 1.0,
      scale: 1.05,
      samples: 12,
    });
    gtaoPass.enabled = qualityTier !== 'performance';

    bloomPass = new extras.UnrealBloomPass(
      new three.Vector2(viewportW, viewportH),
      0.22,
      0.34,
      0.92
    );
    bloomPass.enabled = qualityTier !== 'performance';
    outputPass = new extras.OutputPass();

    composer.addPass(baseRenderPass);
    composer.addPass(gtaoPass);
    composer.addPass(bloomPass);
    composer.addPass(outputPass);

    traceStep('pmrem-env');
    // Lightweight procedural PMREM environment map for crisp marble, brass & leather reflections
    envHandle = createPalaceEnvironmentMap(three, lease.renderer, 'warm-palace');
    scene.environment = envHandle.texture;

    traceStep('loading-exterior-glb');
    const maxAniso = lease.renderer.capabilities.getMaxAnisotropy();
    materials = createMansionInteriorMaterials(three, qualityTier, maxAniso);
    exteriorHandle = await buildExteriorPalace(three, materials, {
      signal: abortController.signal,
      maxAnisotropy: maxAniso,
    });
    traceStep('exterior-glb-loaded');
    if (disposed || abortController.signal.aborted) {
      throw new Error('UnifiedPalaceStage aborted after loading exterior GLB.');
    }
    loadDurationMs = Number((performance.now() - loadStart).toFixed(2));

    traceStep('building-hall');
    hallHandle = buildMansionHall(three, materials, {
      floorOffsetY: 0,
      maxAnisotropy: maxAniso,
    });
    scene.add(exteriorHandle.group, hallHandle.group);

    physics = createWalkableSurfacePhysics(three);
    for (const w of exteriorHandle.getWalkableObjects()) {
      physics.addWalkable(w);
    }
    for (const w of hallHandle.getWalkableObjects()) {
      physics.addWalkable(w);
    }
    for (const obs of hallHandle.getObstacleObjects()) {
      physics.addObstacle(obs);
    }
    physics.addObstacle(exteriorHandle.getClosedDoorBlocker());
    doorBlockerInstalled = true;

    rig = createMansionTourCameraRig(
      three,
      exteriorHandle.portalZ,
      physics,
      exteriorHandle.groundForecourtY
    );
    rig.setHallHandle(hallHandle);
    rig.setDoorAnchors(hallHandle.getWingDoorWorldAnchors());
    const navigator = createTapToWalkNavigator(
      three,
      physics,
      hallHandle,
      exteriorHandle.portalZ,
      exteriorHandle.groundForecourtY
    );
    rig.setNavigator(navigator);
    if (options.courtyardCallbacks) {
      rig.setCallbacks({
        onFocusedDoorChange: options.courtyardCallbacks.onFocusedDoorChange,
        onWingDoorEnterCommit: options.courtyardCallbacks.onWingDoorEnterCommit,
        onExteriorPhaseChange: options.courtyardCallbacks.onExteriorPhaseChange,
      });
    }

    if (activeZone === 'courtyard') {
      rig.forceInsideCourtyard();
    } else {
      rig.resetToExterior();
    }

    // Update camera & portal stencil visibility once cleanly before compileAsync
    rig.update(camera, {
      dtSec: 0.016,
      elapsedSec: 0,
      parallaxX: 0,
      parallaxY: 0,
      baseFov: activeFov,
      aspect: viewportW / viewportH,
      reducedMotion,
    });
    syncSceneVisibilityForRig();

    // Warm shaders with both groups temporarily visible so no compile hitch happens when opening doors
    const prevHallVisible = hallHandle.group.visible;
    const prevExtVisible = exteriorHandle.group.visible;
    hallHandle.group.visible = true;
    exteriorHandle.group.visible = true;

    traceStep('compiling-shaders');
    const glCtx = lease.renderer.getContext();
    const supportsParallelCompile = Boolean(
      glCtx && typeof glCtx.getExtension === 'function' && glCtx.getExtension('KHR_parallel_shader_compile')
    );
    const compileStart = performance.now();
    const maybeCompileAsync = lease.renderer as THREE.WebGLRenderer & {
      compileAsync?: (
        targetScene: THREE.Object3D,
        targetCamera: THREE.Camera
      ) => Promise<void>;
    };
    if (supportsParallelCompile && typeof maybeCompileAsync.compileAsync === 'function') {
      await maybeCompileAsync.compileAsync(scene, camera);
      compileMode = 'compileAsync';
    } else {
      lease.renderer.compile(scene, camera);
      compileMode = 'compileSync';
    }
    compileDurationMs = Number((performance.now() - compileStart).toFixed(2));
    traceStep('shaders-compiled');

    hallHandle.group.visible = prevHallVisible;
    exteriorHandle.group.visible = prevExtVisible;

    if (disposed || abortController.signal.aborted) {
      throw new Error('UnifiedPalaceStage aborted after shader warmup.');
    }

    syncState({
      qualityTier,
      deviceDpr,
      viewportWidth: viewportW,
      viewportHeight: viewportH,
      cameraPose: activePose,
    });

    traceStep('rendering-first-frame');
    if (composer && !stencilActiveNow && qualityTier !== 'performance') {
      composer.render();
    } else {
      lease.renderer.render(scene, camera);
    }
    traceStep('ready');
    const readyTelemetry = captureTelemetry();
    options.onTelemetry?.(readyTelemetry);
    options.onReady?.(readyTelemetry);

    let lastTelemetryPushMs = 0;
    unregisterRaf = sandbox.registerRaf((dtMs, elapsedMs) => {
      if (disposed || !lease || !scene || !camera || !rig || !exteriorHandle || !hallHandle || lease.isReleased()) {
        return;
      }
      if (lease.getContextLostCount() > lease.getContextRestoredCount()) {
        return;
      }

      const elapsedSec = elapsedMs * 0.001;
      const dtSec = dtMs * 0.001;
      stepSpring(dtSec, activePose.x, activePose.y);

      const rs = rig.update(camera, {
        dtSec,
        elapsedSec,
        parallaxX: springX,
        parallaxY: springY,
        baseFov: activeFov,
        aspect: viewportW / viewportH,
        reducedMotion,
      });

      syncSceneVisibilityForRig();
      exteriorHandle.update(elapsedSec);
      if (hallHandle.group.visible) {
        hallHandle.update(elapsedSec, camera);
        cachedVisibleDoors = hallHandle.countVisibleWingDoors(camera);
      } else {
        cachedVisibleDoors = 0;
      }

      if (composer && !stencilActiveNow && qualityTier !== 'performance') {
        composer.render();
      } else {
        lease.renderer.render(scene, camera);
      }

      if (rs.insideMansion && options.onSealScreenOffset) {
        options.onSealScreenOffset({ offsetX: 0, offsetY: 0, scale: 1 });
      }

      if (elapsedMs - lastTelemetryPushMs >= 450) {
        lastTelemetryPushMs = elapsedMs;
        options.onTelemetry?.(captureTelemetry());
      }
    }, 'photorealistic-mansion-loop');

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
        rig?.tapExteriorGate();
      },
      startGateFlyThrough(flyOptions?: GateFlyThroughOptions): void {
        rig?.tapExteriorGate();
        flyOptions?.onThresholdCrossed?.();
      },
      flyBackToGate(backOptions?: FlyBackToGateOptions): void {
        rig?.resetToExterior();
        syncSceneVisibilityForRig();
        backOptions?.onGateRestored?.();
      },
      setWingDoorNamesCanvases(entries: readonly WingDoorPlaqueCanvasEntry[]): void {
        hallHandle?.setWingDoorNamesCanvases(entries);
      },
      applyDroneScrollDelta(deltaNormalized: number): void {
        rig?.applyScrollDelta(deltaNormalized);
      },
      applyDroneHorizontalDelta(deltaNormalized: number): void {
        rig?.applyHorizontalDelta(deltaNormalized);
      },
      applyFppLookDelta(deltaYawRad: number, deltaPitchRad: number): void {
        rig?.applyFppLookDelta(deltaYawRad, deltaPitchRad);
      },
      tapExteriorGate(): boolean {
        return rig?.tapExteriorGate() ?? false;
      },
      toggleExteriorGate(): boolean {
        return rig?.toggleExteriorGate() ?? false;
      },
      handleCanvasTap(normalizedX: number, normalizedY: number): string | null {
        if (disposed || !rig || !camera || !raycaster || !rayPointer || !exteriorHandle || !hallHandle) {
          return null;
        }
        camera.updateMatrixWorld();
        rayPointer.set(normalizedX, normalizedY);
        raycaster.setFromCamera(rayPointer, camera);

        const rs = rig.getState();
        if (!rs.insideMansion) {
          const hits = raycaster.intersectObjects(exteriorHandle.getGateHitMeshes(), false);
          if (hits.length > 0) {
            if (rs.approachProgress < 0.88) {
              if (rig.walkToExteriorGate()) {
                return '__gate__';
              }
            } else if (rig.toggleExteriorGate()) {
              return '__gate__';
            }
          }
          return null;
        }

        const allInteractive = [
          ...hallHandle.getRaycastHitMeshes(),
          ...hallHandle.getWallTapHitMeshes(),
        ];
        const hits = raycaster.intersectObjects(allInteractive, false);
        const firstHit = hits[0]?.object;
        if (!firstHit) {
          rig.focusDoor(null);
          return null;
        }

        const rawActId = firstHit.userData?.actId;
        if (typeof rawActId === 'string') {
          const anchor =
            hallHandle.getWingDoorWorldAnchors().find((a) => a.actId === rawActId) ?? null;
          if (anchor) {
            const dist = Math.hypot(
              anchor.worldPosition[0] - rs.cameraX,
              anchor.worldPosition[2] - rs.cameraZ
            );
            const sameFloor = Math.abs(anchor.yBase - rs.groundFloorY) < 0.85;
            if (dist < 3.1 && sameFloor) {
              rig.focusDoor(anchor);
            } else if (!rig.walkToWingDoor(rawActId)) {
              rig.focusDoor(anchor);
            }
            return rawActId;
          }
        }

        const rawTapId = firstHit.userData?.tapTargetId;
        if (typeof rawTapId === 'string' && rig.walkToWallTarget(rawTapId)) {
          return rawTapId;
        }

        rig.focusDoor(null);
        return null;
      },
      focusWingDoor(actId: string | null): void {
        if (!rig || !hallHandle) return;
        if (actId === null) {
          rig.focusDoor(null);
          return;
        }
        const anchor = hallHandle.getWingDoorWorldAnchors().find((a) => a.actId === actId) ?? null;
        rig.focusDoor(anchor);
      },
      setCourtyardCallbacks(callbacks: CourtyardInteractionCallbacks): void {
        rig?.setCallbacks({
          onFocusedDoorChange: callbacks.onFocusedDoorChange,
          onWingDoorEnterCommit: callbacks.onWingDoorEnterCommit,
          onExteriorPhaseChange: callbacks.onExteriorPhaseChange,
        });
      },
      syncPalaceZone(zone: 'gate' | 'courtyard'): void {
        if (disposed || !rig) return;
        const rs = rig.getState();
        if (zone === 'courtyard') {
          if (!rs.insideMansion) {
            rig.forceInsideCourtyard();
          }
        } else if (rs.insideMansion) {
          rig.resetToExterior();
        }
        syncSceneVisibilityForRig();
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
        const size = exteriorHandle?.glbSizeMeters ?? [0, 0, 0];
        return {
          activeZone,
          flyProgress: rs?.entryProgress ?? 0,
          doorOpenProgress: rs?.doorOpenProgress ?? 0,
          cameraPosition: [rs?.cameraX ?? 0, rs?.cameraY ?? 1.65, rs?.cameraZ ?? 42],
          cameraEyeHeightY: rs?.cameraY ?? 1.65,
          fppYawRad: rs?.fppYawRad ?? 0,
          fppPitchRad: rs?.fppPitchRad ?? 0,
          doorDepthSpreadZ: hallHandle?.getDoorDepthSpreadZ() ?? 0,
          visibleWingDoorsCount: cachedVisibleDoors,
          mansionRendered: Boolean(hallHandle && !disposed),
          exteriorLoaded: Boolean(exteriorHandle && !disposed),
          exteriorSizeMeters: size,
          approachProgress: rs?.approachProgress ?? 0,
          gateOpenedByTap: rs?.gateOpenedByTap ?? false,
          entryProgress: rs?.entryProgress ?? 0,
          onStaircase: rs?.onStaircase ?? false,
          floorLevel: rs?.floorLevel ?? 'exterior',
          groundFloorY: rs?.groundFloorY ?? exteriorHandle?.groundForecourtY ?? -2.84,
          stairProgress: rs?.stairProgress ?? 0,
          droneScrollProgress: rs?.insideMansion ? 1 : rs?.approachProgress ?? 0,
          focusedActId: rs?.focusedActId ?? null,
          doorEntryProgress: rs?.doorEntryProgress ?? 0,
          cameraBankRad: 0,
          ibEnvironmentReady: Boolean(envHandle && scene?.environment),
          autoWalking: rs?.autoWalking ?? false,
          autoWalkTargetId: rs?.autoWalkTargetId ?? null,
          avatarAnchors: hallHandle?.getAvatarAnchorSnapshot(),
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
