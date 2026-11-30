import type * as THREE from 'three';
import type {
  DeviceCapabilities,
  QualityBudget,
} from '@core/contracts/chamber';
import type { CameraPose } from '@core/contracts/spatial';
import {
  resolveThreePixelRatio,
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
  createDroneCameraRig,
  type DroneCameraRig,
} from '../camera/DroneCameraRig';
import { loadThreeCore } from '../loader';
import {
  createPalaceEnvironmentMap,
  type PalaceEnvironmentHandle,
} from '../materials/palace-environment';
import {
  acquireSharedRenderer,
  getRendererPoolStats,
  releaseSharedRenderer,
  type SharedRendererLease,
} from '../renderer-pool';
import {
  createAtmosphereEffects,
  type AtmosphereEffectsHandle,
} from '../scenes/atmosphere-effects-builder';
import {
  buildMansionCourtyard,
  type MansionCourtyardHandle,
} from '../scenes/mansion-courtyard-builder';
import {
  buildSadarDarwazaScene,
  type SadarDarwazaSceneHandle,
} from '../scenes/sadar-darwaza-builder';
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

interface CameraFraming {
  readonly fov: number;
  readonly baseZ: number;
  readonly baseY: number;
  readonly targetY: number;
  readonly sealScale: number;
  readonly courtyardFov: number;
  readonly entryLandX: number;
  readonly entryLandY: number;
  readonly entryLandZ: number;
  readonly courtyardTargetY: number;
  readonly courtyardTargetZ: number;
}

const SEAL_REST_Y = 1.38;
const SEAL_REST_Z = 0.58;
const SPRING_OMEGA = 7.5;

const ENTRY_DURATION_MS = 2350;
const REDUCED_ENTRY_DURATION_MS = 750;
const EXIT_DURATION_MS = 1200;
const REDUCED_EXIT_DURATION_MS = 400;

function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t));
}

function smoothstep01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function easeOutCubic(t: number): number {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

function easeInOutCubic(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function quadBezier(p0: number, p1: number, p2: number, t: number): number {
  const inv = 1 - t;
  return inv * inv * p0 + 2 * inv * t * p1 + t * t * p2;
}

function computeUnifiedFraming(width: number, height: number): CameraFraming {
  const aspect = Math.max(0.35, width / Math.max(1, height));
  if (aspect < 1) {
    const narrowFactor = Math.min(1, Math.max(0, 1 - aspect));
    return {
      fov: Math.min(72, Math.round(54 + narrowFactor * 26)),
      baseZ: Number((10.4 + narrowFactor * 5.8).toFixed(2)),
      baseY: 1.42,
      targetY: SEAL_REST_Y,
      sealScale: Number((1.18 + narrowFactor * 0.24).toFixed(3)),
      courtyardFov: Math.min(72, Math.round(58 + narrowFactor * 16)),
      entryLandX: 0,
      entryLandY: 1.66,
      entryLandZ: -5.5,
      courtyardTargetY: 2.42,
      courtyardTargetZ: -19.5,
    };
  }
  return {
    fov: aspect > 1.85 ? 46 : 50,
    baseZ: aspect > 1.85 ? 9.2 : 9.6,
    baseY: 1.32,
    targetY: SEAL_REST_Y,
    sealScale: aspect > 1.85 ? 1.32 : 1.24,
    courtyardFov: aspect > 1.85 ? 52 : 54,
    entryLandX: 0,
    entryLandY: 1.66,
    entryLandZ: -5.5,
    courtyardTargetY: 2.42,
    courtyardTargetZ: -19.5,
  };
}

/**
 * Unified Continuous 3D Palace Stage integrating procedural GPU IBL (PMREMGenerator),
 * ACESFilmicToneMapping, FogExp2, wlt.design-grade CatmullRomCurve3 cinema drone controls,
 * interactive 5-door tap raycasting + shutter entry, and 100% deterministic VRAM cleanup.
 */
export async function mountUnifiedPalaceStage(
  container: HTMLElement,
  options: MountUnifiedPalaceStageOptions
): Promise<UnifiedPalace3DHandle> {
  let qualityTier: ThreeQualityTier = options.qualityBudget.tier;
  let deviceDpr = options.capabilities.dpr;
  let appliedDpr = resolveThreePixelRatio(deviceDpr, qualityTier);
  let activePose: CameraPose = options.cameraPose;
  let particleMultiplier: number = options.qualityBudget.particleMultiplier;
  let reducedMotion = options.capabilities.motionPreference === 'reduced';
  let activeZone: PalaceZone = options.initialZone ?? 'gate';
  let doorOpenProgress =
    options.doorOpenProgress ?? (activeZone === 'courtyard' ? 1 : 0);
  let sealChargeProgress = 0;
  let sealEngagedTarget = 0;
  let sealEngagedSpring = 0;
  let pulseIntensity = 0;

  let viewportW = Math.max(1, container.clientWidth || options.capabilities.viewportWidth || 390);
  let viewportH = Math.max(1, container.clientHeight || options.capabilities.viewportHeight || 844);

  // Critically damped spring rig state for gyro/pointer parallax (0 allocations/frame)
  let springX = 0;
  let springVelX = 0;
  let springY = 0;
  let springVelY = 0;

  let restScreenX = viewportW * 0.5;
  let restScreenY = viewportH * 0.5;
  let lastEmittedOffsetX = 0;
  let lastEmittedOffsetY = 0;
  let forceNextOffsetEmit = true;

  let loadDurationMs = 0;
  let compileDurationMs = 0;
  let compileMode: ThreeCompileMode = 'skipped';
  let disposed = false;

  let flightElapsedMs = 0;
  let flightDurationMs = ENTRY_DURATION_MS;
  let flyProgress = activeZone === 'courtyard' ? 1 : 0;
  let burstProgress = activeZone === 'courtyard' ? 1 : 0;
  let entryTriggered = activeZone === 'courtyard';
  let exitStartX = 0;
  let exitStartY = 1.66;
  let exitStartZ = -5.5;
  let exitStartFov = 54;
  let activeCameraBankRad = 0;
  let lastAppliedWingDoorId: string | null = null;

  let onEntryProgress: ((progress: number) => void) | undefined;
  let onThresholdCrossedCb: (() => void) | undefined;
  let onExitProgress: ((progress: number) => void) | undefined;
  let onGateRestoredCb: (() => void) | undefined;

  const sandbox = createChamberSandbox('unified-palace-3d');
  const abortController = new AbortController();
  const externalSignal = options.signal;
  const onExternalAbort = () => abortController.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  let lease: SharedRendererLease | null = null;
  let envHandle: PalaceEnvironmentHandle | null = null;
  let sceneHandle: SadarDarwazaSceneHandle | null = null;
  let mansionHandle: MansionCourtyardHandle | null = null;
  let atmosphereEffects: AtmosphereEffectsHandle | null = null;
  let droneRig: DroneCameraRig | null = null;
  let raycaster: THREE.Raycaster | null = null;
  let rayPointer: THREE.Vector2 | null = null;
  let camera: THREE.PerspectiveCamera | null = null;
  let projVec: THREE.Vector3 | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let unregisterRaf: (() => void) | null = null;
  let framing: CameraFraming = computeUnifiedFraming(viewportW, viewportH);

  let camPosX = 0;
  let camPosY = activeZone === 'courtyard' ? framing.entryLandY : framing.baseY;
  let camPosZ = activeZone === 'courtyard' ? framing.entryLandZ : framing.baseZ;
  let cachedVisibleDoors = 0;

  function captureTelemetry(): Gate3DTelemetry {
    const poolStats = getRendererPoolStats();
    const vram = lease ? captureVramSnapshot(lease.renderer) : null;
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
      doorOpenProgress,
      sealChargeProgress,
      sealTextureReady: sceneHandle?.seal3D.hasCalligraphyTexture() ?? false,
    };
  }

  function stepCriticallyDampedSpring(dtSec: number, targetX: number, targetY: number): void {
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

  function recomputeRestingScreenAnchor(): void {
    if (!camera || !projVec) return;
    const prevFov = camera.fov;
    camera.fov = framing.fov;
    camera.position.set(0, framing.baseY, framing.baseZ);
    camera.zoom = 1;
    camera.lookAt(0, framing.targetY, -0.5);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    projVec.set(0, SEAL_REST_Y, SEAL_REST_Z).project(camera);
    restScreenX = (projVec.x * 0.5 + 0.5) * viewportW;
    restScreenY = (-projVec.y * 0.5 + 0.5) * viewportH;
    camera.fov = prevFov;
    camera.updateProjectionMatrix();
  }

  function applyGatePose(elapsedSec: number): void {
    if (!camera || !sceneHandle || !lease || disposed) return;

    const pose = activePose;
    camPosX = springX * 1.15;
    camPosY = framing.baseY + springY * 0.65;
    camPosZ = framing.baseZ - pose.z * 0.25;
    activeCameraBankRad = -springX * 0.018;

    camera.fov = framing.fov;
    camera.position.set(camPosX, camPosY, camPosZ);
    camera.zoom = Math.max(0.85, Math.min(1.4, pose.scale));
    camera.lookAt(springX * 0.15, framing.targetY - springY * 0.1, -0.5);
    camera.rotation.z = activeCameraBankRad;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    sceneHandle.minaretsGroup.position.set(-springX * 0.24, -springY * 0.12, 0);

    const gentleBob = reducedMotion ? 0 : Math.sin(elapsedSec * 1.15) * 0.025;
    const gimbalStabilize = 1 - sealChargeProgress * 0.78;
    sceneHandle.seal3D.group.position.set(
      springX * 0.34 * gimbalStabilize,
      SEAL_REST_Y + springY * 0.22 * gimbalStabilize + gentleBob,
      SEAL_REST_Z + (reducedMotion ? 0 : sealEngagedSpring * 0.14)
    );
    sceneHandle.seal3D.group.rotation.y = springX * 0.28 * gimbalStabilize;
    sceneHandle.seal3D.group.rotation.x = -springY * 0.22 * gimbalStabilize;
    sceneHandle.seal3D.group.updateMatrixWorld();

    sceneHandle.skyDomeGroup.position.set(camPosX * 0.88, camPosY * 0.88, 0);

    if (projVec && options.onSealScreenOffset) {
      projVec.set(0, 0, 0).applyMatrix4(sceneHandle.seal3D.group.matrixWorld).project(camera);
      const screenX = (projVec.x * 0.5 + 0.5) * viewportW;
      const screenY = (-projVec.y * 0.5 + 0.5) * viewportH;
      const maxShift = Math.max(24, Math.min(viewportW, viewportH) * 0.14);
      const offsetX = Math.max(-maxShift, Math.min(maxShift, screenX - restScreenX));
      const offsetY = Math.max(-maxShift, Math.min(maxShift, screenY - restScreenY));

      if (
        forceNextOffsetEmit ||
        Math.abs(offsetX - lastEmittedOffsetX) > 0.25 ||
        Math.abs(offsetY - lastEmittedOffsetY) > 0.25
      ) {
        forceNextOffsetEmit = false;
        lastEmittedOffsetX = offsetX;
        lastEmittedOffsetY = offsetY;
        options.onSealScreenOffset({
          offsetX: Number(offsetX.toFixed(2)),
          offsetY: Number(offsetY.toFixed(2)),
          scale: framing.sealScale,
        });
      }
    }
  }

  function applyEntryCurveTransform(flightT: number, parallaxBlend: number): void {
    if (!camera || !sceneHandle) return;

    const startX = springX * 1.15 * parallaxBlend;
    const startY = framing.baseY + springY * 0.65 * parallaxBlend;
    const startZ = framing.baseZ - activePose.z * 0.25;

    // Glides at FPP eye level from Sadar Darwaza gate through archway (0, 1.62, -1.5) into Markazi Sehan
    const ctrlX = reducedMotion ? 0 : 0.26;
    const ctrlY = 1.62;
    const ctrlZ = -1.5;

    camPosX = quadBezier(startX, ctrlX, framing.entryLandX, flightT);
    camPosY = quadBezier(startY, ctrlY, framing.entryLandY, flightT);
    camPosZ = quadBezier(startZ, ctrlZ, framing.entryLandZ, flightT);

    const lookX = springX * 0.15 * parallaxBlend;
    const lookY =
      framing.targetY * (1 - flightT) + framing.courtyardTargetY * flightT - springY * 0.1 * parallaxBlend;
    const lookZ = -0.5 * (1 - flightT) + framing.courtyardTargetZ * flightT;

    const nextFov = framing.fov + (framing.courtyardFov - framing.fov) * flightT;
    if (Math.abs(camera.fov - nextFov) > 0.01) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }
    camera.zoom = 1 + (activePose.scale - 1) * (1 - flightT);
    camera.position.set(camPosX, camPosY, camPosZ);
    camera.lookAt(lookX, lookY, lookZ);
    activeCameraBankRad =
      -springX * 0.018 * parallaxBlend +
      Math.sin(flightT * Math.PI) * (reducedMotion ? 0.008 : 0.036);
    camera.rotation.z = activeCameraBankRad;
    camera.updateMatrixWorld();

    sceneHandle.minaretsGroup.position.set(
      -springX * 0.24 * parallaxBlend,
      -springY * 0.12 * parallaxBlend,
      0
    );
    sceneHandle.skyDomeGroup.position.set(camPosX * 0.55, camPosY * 0.55, camPosZ * 0.42);
  }

  function applyExitCurveTransform(t: number): void {
    if (!camera || !sceneHandle) return;
    const endX = springX * 1.15 * t;
    const endY = framing.baseY + springY * 0.65 * t;
    const endZ = framing.baseZ - activePose.z * 0.25;

    camPosX = quadBezier(exitStartX, 0.2, endX, t);
    camPosY = quadBezier(exitStartY, 1.62, endY, t);
    camPosZ = quadBezier(exitStartZ, -1.5, endZ, t);

    const lookY = framing.courtyardTargetY * (1 - t) + framing.targetY * t;
    const lookZ = framing.courtyardTargetZ * (1 - t) - 0.5 * t;
    const nextFov = exitStartFov + (framing.fov - exitStartFov) * t;
    if (Math.abs(camera.fov - nextFov) > 0.01) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }
    camera.position.set(camPosX, camPosY, camPosZ);
    camera.lookAt(0, lookY, lookZ);
    activeCameraBankRad = Math.sin(t * Math.PI) * (reducedMotion ? -0.006 : -0.028);
    camera.rotation.z = activeCameraBankRad;
    camera.updateMatrixWorld();
    sceneHandle.skyDomeGroup.position.set(camPosX * 0.6, camPosY * 0.6, camPosZ * 0.42);
  }

  function clearAllWingDoorShutters(): void {
    if (!mansionHandle) return;
    for (const anchor of mansionHandle.getWingDoorWorldAnchors()) {
      mansionHandle.setWingDoorOpenProgress(anchor.actId, 0);
    }
    mansionHandle.setFocusedWingDoor(null, 0);
    lastAppliedWingDoorId = null;
  }

  function syncState(input: ThreeStageSyncInput): void {
    const prevDpr = appliedDpr;
    qualityTier = input.qualityTier;
    deviceDpr = input.deviceDpr;
    appliedDpr = resolveThreePixelRatio(deviceDpr, qualityTier);
    const dprChanged = appliedDpr !== prevDpr;

    if (input.particleMultiplier !== undefined) {
      particleMultiplier = input.particleMultiplier;
    }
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
    if (!resized && !dprChanged && !forceNextOffsetEmit) {
      return;
    }

    viewportW = w;
    viewportH = h;

    framing = computeUnifiedFraming(w, h);
    droneRig?.updateAspect(w / h);
    camera.aspect = w / h;
    if (activeZone === 'gate') {
      camera.fov = framing.fov;
    } else if (activeZone === 'courtyard') {
      camera.fov = framing.courtyardFov;
    }
    camera.updateProjectionMatrix();

    lease.renderer.setPixelRatio(appliedDpr);
    lease.renderer.setSize(w, h, false);

    if (resized || forceNextOffsetEmit) {
      recomputeRestingScreenAnchor();
      if (activeZone === 'gate') {
        forceNextOffsetEmit = true;
        applyGatePose(0);
      } else if (activeZone === 'courtyard' && droneRig) {
        const rs = droneRig.update(camera, {
          dtSec: 0.016,
          elapsedSec: 0,
          parallaxX: springX,
          parallaxY: springY,
          baseFov: framing.courtyardFov,
          reducedMotion,
        });
        camPosX = rs.cameraX;
        camPosY = rs.cameraY;
        camPosZ = rs.cameraZ;
        activeCameraBankRad = rs.bankRad;
      }
    }
  }

  function dispose(): VramSnapshot {
    if (disposed) {
      return {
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
    onEntryProgress = undefined;
    onThresholdCrossedCb = undefined;
    onExitProgress = undefined;
    onGateRestoredCb = undefined;
    externalSignal?.removeEventListener('abort', onExternalAbort);
    abortController.abort();
    unregisterRaf?.();
    unregisterRaf = null;
    resizeObserver?.disconnect();
    resizeObserver = null;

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

    if (sceneHandle && lease) {
      vramSnapshot = disposeThreeScene(sceneHandle.scene, lease.renderer, {
        preserveContext: true,
        extraDisposables: [
          sceneHandle.materials,
          sceneHandle.seal3D,
          mansionHandle,
          atmosphereEffects,
          envHandle,
        ],
      });
      releaseSharedRenderer(lease);
    }

    envHandle = null;
    atmosphereEffects = null;
    mansionHandle = null;
    droneRig = null;
    raycaster = null;
    rayPointer = null;
    sceneHandle = null;
    lease = null;
    camera = null;
    projVec = null;
    sandbox.dispose();
    coreEventBus.emit('three:vram-disposed', vramSnapshot);
    return vramSnapshot;
  }

  try {
    const loadStart = performance.now();
    const three = await loadThreeCore({ signal: abortController.signal });
    loadDurationMs = Number((performance.now() - loadStart).toFixed(2));

    if (disposed || abortController.signal.aborted) {
      throw new Error('UnifiedPalaceStage aborted before initialization.');
    }

    projVec = new three.Vector3();
    raycaster = new three.Raycaster();
    rayPointer = new three.Vector2();

    const spec = THREE_QUALITY_SPECS[qualityTier];
    lease = acquireSharedRenderer(three, container, {
      antialias: spec.antialias,
      pixelRatio: appliedDpr,
      toneMappingExposure: 1.06,
    });
    lease.renderer.toneMapping = three.ACESFilmicToneMapping;
    lease.renderer.toneMappingExposure = 1.06;
    lease.renderer.outputColorSpace = three.SRGBColorSpace;

    viewportW = Math.max(1, container.clientWidth || options.capabilities.viewportWidth || 390);
    viewportH = Math.max(1, container.clientHeight || options.capabilities.viewportHeight || 844);
    framing = computeUnifiedFraming(viewportW, viewportH);

    camera = new three.PerspectiveCamera(
      activeZone === 'courtyard' ? framing.courtyardFov : framing.fov,
      viewportW / viewportH,
      0.1,
      160
    );

    sceneHandle = buildSadarDarwazaScene(three, qualityTier);
    sceneHandle.scene.fog = new three.FogExp2(0x051216, 0.022);

    // Zero-download < 25ms GPU PMREMGenerator procedural night-palace IBL environment map
    envHandle = createPalaceEnvironmentMap(three, lease.renderer);
    sceneHandle.scene.environment = envHandle.texture;

    mansionHandle = buildMansionCourtyard(three, sceneHandle.materials);
    sceneHandle.scene.add(mansionHandle.group);
    atmosphereEffects = createAtmosphereEffects(three);
    sceneHandle.scene.add(atmosphereEffects.group);

    droneRig = createDroneCameraRig(three, viewportW / viewportH);
    droneRig.setDoorAnchors(mansionHandle.getWingDoorWorldAnchors());
    if (options.courtyardCallbacks) {
      droneRig.setCallbacks(options.courtyardCallbacks);
    }

    recomputeRestingScreenAnchor();
    syncState({
      qualityTier,
      deviceDpr,
      viewportWidth: viewportW,
      viewportHeight: viewportH,
      particleMultiplier,
      cameraPose: activePose,
    });

    if (activeZone === 'courtyard') {
      sceneHandle.setDoorOpenProgress(1);
      sceneHandle.seal3D.setUnlockBurst(1);
      droneRig.resetToEntry();
      const rs = droneRig.update(camera, {
        dtSec: 0.016,
        elapsedSec: 0,
        parallaxX: 0,
        parallaxY: 0,
        baseFov: framing.courtyardFov,
        reducedMotion,
      });
      camPosX = rs.cameraX;
      camPosY = rs.cameraY;
      camPosZ = rs.cameraZ;
    } else {
      sceneHandle.setDoorOpenProgress(doorOpenProgress);
      applyGatePose(0);
    }

    const compileStart = performance.now();
    const maybeCompileAsync = lease.renderer as THREE.WebGLRenderer & {
      compileAsync?: (
        s: THREE.Object3D,
        c: THREE.Camera,
        targetScene?: THREE.Scene | null
      ) => Promise<THREE.Object3D>;
    };

    if (typeof maybeCompileAsync.compileAsync === 'function') {
      await maybeCompileAsync.compileAsync(sceneHandle.scene, camera);
      compileMode = 'compileAsync';
    } else {
      lease.renderer.compile(sceneHandle.scene, camera);
      compileMode = 'compileSync';
    }
    compileDurationMs = Number((performance.now() - compileStart).toFixed(2));

    if (disposed || abortController.signal.aborted) {
      dispose();
      throw new Error('UnifiedPalaceStage aborted after shader compilation.');
    }

    sceneHandle.update(0, 0.016, appliedDpr, 0, 0, framing.sealScale);
    mansionHandle.update(0);
    atmosphereEffects.update({
      elapsedSec: 0,
      chargeProgress: sealChargeProgress,
      particleMultiplier,
      pixelRatio: appliedDpr,
      parallaxX: 0,
      parallaxY: 0,
    });
    lease.renderer.render(sceneHandle.scene, camera);

    if (activeZone === 'courtyard') {
      cachedVisibleDoors = mansionHandle.countVisibleWingDoors(camera);
    }

    const readyTelemetry = captureTelemetry();
    options.onTelemetry?.(readyTelemetry);
    options.onReady?.(readyTelemetry);

    let lastTelemetryPushMs = 0;
    unregisterRaf = sandbox.registerRaf((dtMs, elapsedMs) => {
      if (disposed || !lease || !sceneHandle || !camera || lease.isReleased()) {
        return;
      }
      if (lease.getContextLostCount() > lease.getContextRestoredCount()) {
        return;
      }

      const elapsedSec = elapsedMs * 0.001;
      const dtSec = dtMs * 0.001;
      const clampedDt = Math.min(0.05, Math.max(0.001, dtSec));

      sealEngagedSpring += (sealEngagedTarget - sealEngagedSpring) * Math.min(1, clampedDt * 11);
      if (pulseIntensity > 0.001) {
        pulseIntensity *= Math.exp(-clampedDt * 4.8);
      } else {
        pulseIntensity = 0;
      }

      const inputMag = Math.hypot(activePose.x, activePose.y);
      const driftWeight = reducedMotion ? 0 : Math.max(0, 1 - inputMag / 0.06);
      const driftX = Math.sin(elapsedSec * 0.45) * 0.08 * driftWeight;
      const driftY = Math.sin(elapsedSec * 0.9) * 0.04 * driftWeight;
      stepCriticallyDampedSpring(dtSec, activePose.x + driftX, activePose.y + driftY);

      let activeParallaxX = springX;
      let activeParallaxY = springY;

      if (activeZone === 'entering') {
        flightElapsedMs += Math.min(dtMs, 50);
        const u = Math.min(1, flightElapsedMs / flightDurationMs);
        flyProgress = u;
        burstProgress = u;

        sceneHandle.seal3D.setUnlockBurst(smoothstep01(u / 0.36));

        doorOpenProgress = easeOutCubic((u - 0.08) / 0.44);
        sceneHandle.setDoorOpenProgress(doorOpenProgress);

        const flightT = easeInOutCubic((u - 0.2) / 0.8);
        const parallaxBlend = 1 - flightT;
        activeParallaxX = springX * parallaxBlend;
        activeParallaxY = springY * parallaxBlend;
        applyEntryCurveTransform(flightT, parallaxBlend);

        onEntryProgress?.(u);

        if (u >= 1) {
          activeZone = 'courtyard';
          doorOpenProgress = 1;
          droneRig?.resetToEntry();
          if (droneRig) {
            const rs = droneRig.update(camera, {
              dtSec: clampedDt,
              elapsedSec,
              parallaxX: springX,
              parallaxY: springY,
              baseFov: framing.courtyardFov,
              reducedMotion,
            });
            camPosX = rs.cameraX;
            camPosY = rs.cameraY;
            camPosZ = rs.cameraZ;
            activeCameraBankRad = rs.bankRad;
          }
          cachedVisibleDoors = mansionHandle?.countVisibleWingDoors(camera) ?? 5;
          if (!entryTriggered) {
            entryTriggered = true;
            onThresholdCrossedCb?.();
          }
        }
      } else if (activeZone === 'exiting-to-gate') {
        flightElapsedMs += Math.min(dtMs, 50);
        const u = Math.min(1, flightElapsedMs / flightDurationMs);
        flyProgress = 1 - u;

        const exitT = easeInOutCubic(u / 0.86);
        activeParallaxX = springX * exitT;
        activeParallaxY = springY * exitT;
        applyExitCurveTransform(exitT);

        doorOpenProgress = 1 - easeOutCubic((u - 0.28) / 0.62);
        sceneHandle.setDoorOpenProgress(doorOpenProgress);

        const restoreSealBurst = 1 - smoothstep01((u - 0.65) / 0.35);
        burstProgress = restoreSealBurst;
        sceneHandle.seal3D.setUnlockBurst(restoreSealBurst);

        onExitProgress?.(u);

        if (u >= 1) {
          activeZone = 'gate';
          doorOpenProgress = 0;
          flyProgress = 0;
          burstProgress = 0;
          entryTriggered = false;
          sealChargeProgress = 0;
          clearAllWingDoorShutters();
          sceneHandle.setDoorOpenProgress(0);
          sceneHandle.seal3D.setChargeProgress(0);
          sceneHandle.seal3D.setEngaged(false);
          sceneHandle.seal3D.setUnlockBurst(0);
          cachedVisibleDoors = 0;
          applyGatePose(elapsedSec);
          onGateRestoredCb?.();
        }
      } else if (activeZone === 'courtyard') {
        if (droneRig && mansionHandle) {
          const rs = droneRig.update(camera, {
            dtSec: clampedDt,
            elapsedSec,
            parallaxX: springX,
            parallaxY: springY,
            baseFov: framing.courtyardFov,
            reducedMotion,
          });
          camPosX = rs.cameraX;
          camPosY = rs.cameraY;
          camPosZ = rs.cameraZ;
          activeCameraBankRad = rs.bankRad;
          sceneHandle.skyDomeGroup.position.set(camPosX * 0.5, camPosY * 0.5, camPosZ * 0.45);

          if (rs.focusedActId !== lastAppliedWingDoorId) {
            if (lastAppliedWingDoorId !== null) {
              mansionHandle.setWingDoorOpenProgress(lastAppliedWingDoorId, 0);
            }
            lastAppliedWingDoorId = rs.focusedActId;
            mansionHandle.setFocusedWingDoor(rs.focusedActId, rs.focusedActId ? 1 : 0);
          }
          if (rs.focusedActId !== null) {
            mansionHandle.setWingDoorOpenProgress(rs.focusedActId, rs.activeDoorOpenProgress);
          }
          cachedVisibleDoors = mansionHandle.countVisibleWingDoors(camera);
        }
      } else {
        applyGatePose(elapsedSec);
      }

      sceneHandle.update(
        elapsedSec,
        dtSec,
        appliedDpr,
        activeParallaxX,
        activeParallaxY,
        framing.sealScale,
        sealChargeProgress
      );
      mansionHandle?.update(elapsedSec);
      atmosphereEffects?.update({
        elapsedSec,
        chargeProgress: activeZone === 'gate' ? sealChargeProgress : 0,
        pulseIntensity,
        burstProgress,
        particleMultiplier,
        pixelRatio: appliedDpr,
        parallaxX: activeParallaxX,
        parallaxY: activeParallaxY,
      });
      lease.renderer.render(sceneHandle.scene, camera);

      if (elapsedMs - lastTelemetryPushMs >= 500) {
        lastTelemetryPushMs = elapsedMs;
        options.onTelemetry?.(captureTelemetry());
      }
    }, 'unified-palace-3d-loop');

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
            particleMultiplier,
            cameraPose: activePose,
          });
        }
      });
      resizeObserver.observe(container);
    }

    return {
      setDoorOpenProgress(progress: number): void {
        doorOpenProgress = Math.max(0, Math.min(1, progress));
        sceneHandle?.setDoorOpenProgress(doorOpenProgress);
      },
      setSealCalligraphyCanvas(canvas: HTMLCanvasElement): void {
        sceneHandle?.seal3D.setCalligraphyCanvas(canvas);
        options.onTelemetry?.(captureTelemetry());
      },
      setSealChargeProgress(progress: number): void {
        sealChargeProgress = Math.max(0, Math.min(1, progress));
        sceneHandle?.seal3D.setChargeProgress(sealChargeProgress);
      },
      setSealEngaged(engaged: boolean): void {
        sealEngagedTarget = engaged ? 1 : 0;
        sceneHandle?.seal3D.setEngaged(engaged);
      },
      triggerSealMilestonePulse(milestoneIndex: number): void {
        pulseIntensity = 1.0;
        sceneHandle?.seal3D.triggerMilestonePulse(milestoneIndex);
      },
      triggerSealUnlockSurge(): void {
        pulseIntensity = 1.0;
        sceneHandle?.seal3D.triggerUnlockSurge();
        options.onTelemetry?.(captureTelemetry());
      },
      startGateFlyThrough(flyOptions?: GateFlyThroughOptions): void {
        if (disposed || activeZone === 'entering' || entryTriggered) {
          return;
        }
        const useReduced = flyOptions?.reducedMotion ?? reducedMotion;
        flightDurationMs = useReduced ? REDUCED_ENTRY_DURATION_MS : ENTRY_DURATION_MS;
        flightElapsedMs = 0;
        flyProgress = 0;
        activeZone = 'entering';
        onEntryProgress = flyOptions?.onProgress;
        onThresholdCrossedCb = flyOptions?.onThresholdCrossed;
        pulseIntensity = 1.0;
        sceneHandle?.seal3D.triggerUnlockSurge();
        sceneHandle?.seal3D.setUnlockBurst(0);
      },
      flyBackToGate(backOptions?: FlyBackToGateOptions): void {
        if (disposed || activeZone === 'gate' || activeZone === 'exiting-to-gate') {
          if (activeZone === 'gate') {
            backOptions?.onGateRestored?.();
          }
          return;
        }
        clearAllWingDoorShutters();
        droneRig?.resetToEntry();
        exitStartX = camera?.position.x ?? camPosX;
        exitStartY = camera?.position.y ?? camPosY;
        exitStartZ = camera?.position.z ?? camPosZ;
        exitStartFov = camera?.fov ?? framing.courtyardFov;

        const useReduced = backOptions?.reducedMotion ?? reducedMotion;
        flightDurationMs = useReduced ? REDUCED_EXIT_DURATION_MS : EXIT_DURATION_MS;
        flightElapsedMs = 0;
        activeZone = 'exiting-to-gate';
        entryTriggered = false;
        onExitProgress = backOptions?.onProgress;
        onGateRestoredCb = backOptions?.onGateRestored;
      },
      setWingDoorNamesCanvases(entries: readonly WingDoorPlaqueCanvasEntry[]): void {
        mansionHandle?.setWingDoorNamesCanvases(entries);
      },
      applyDroneScrollDelta(deltaNormalized: number): void {
        if (disposed || activeZone !== 'courtyard' || !droneRig) return;
        droneRig.applyScrollDelta(deltaNormalized);
      },
      applyDroneHorizontalDelta(deltaNormalized: number): void {
        if (disposed || activeZone !== 'courtyard' || !droneRig) return;
        droneRig.applyHorizontalDelta(deltaNormalized);
      },
      handleCanvasTap(normalizedX: number, normalizedY: number): string | null {
        if (
          disposed ||
          activeZone !== 'courtyard' ||
          !droneRig ||
          !mansionHandle ||
          !raycaster ||
          !rayPointer ||
          !camera
        ) {
          return null;
        }
        camera.updateMatrixWorld();
        rayPointer.set(normalizedX, normalizedY);
        raycaster.setFromCamera(rayPointer, camera);
        const hits = raycaster.intersectObjects(mansionHandle.getRaycastHitMeshes(), false);
        const rawActId = hits[0]?.object?.userData?.actId;
        const hitActId = typeof rawActId === 'string' ? rawActId : null;

        if (hitActId) {
          const anchor =
            mansionHandle.getWingDoorWorldAnchors().find((a) => a.actId === hitActId) ?? null;
          droneRig.focusDoor(anchor);
          mansionHandle.setFocusedWingDoor(hitActId, 1);
          lastAppliedWingDoorId = hitActId;
          return hitActId;
        }

        clearAllWingDoorShutters();
        droneRig.focusDoor(null);
        return null;
      },
      focusWingDoor(actId: string | null): void {
        if (disposed || !droneRig || !mansionHandle) return;
        if (actId === null) {
          clearAllWingDoorShutters();
          droneRig.focusDoor(null);
          return;
        }
        const anchor =
          mansionHandle.getWingDoorWorldAnchors().find((a) => a.actId === actId) ?? null;
        if (lastAppliedWingDoorId && lastAppliedWingDoorId !== actId) {
          mansionHandle.setWingDoorOpenProgress(lastAppliedWingDoorId, 0);
        }
        droneRig.focusDoor(anchor);
        mansionHandle.setFocusedWingDoor(anchor ? actId : null, anchor ? 1 : 0);
        lastAppliedWingDoorId = anchor ? actId : null;
      },
      setCourtyardCallbacks(callbacks: CourtyardInteractionCallbacks): void {
        droneRig?.setCallbacks(callbacks);
      },
      syncPalaceZone(zone: 'gate' | 'courtyard'): void {
        if (disposed || activeZone === 'entering' || activeZone === 'exiting-to-gate') {
          return;
        }
        if (zone === 'courtyard' && activeZone === 'courtyard') {
          // Backing out of a corridor smoothly pulls the drone back out of the open door threshold
          if (droneRig?.getState().focusedActId) {
            droneRig.reverseOutOfDoor();
          }
          return;
        }
        if (activeZone === zone) return;

        activeZone = zone;
        if (zone === 'courtyard') {
          doorOpenProgress = 1;
          flyProgress = 1;
          burstProgress = 1;
          entryTriggered = true;
          clearAllWingDoorShutters();
          sceneHandle?.setDoorOpenProgress(1);
          sceneHandle?.seal3D.setUnlockBurst(1);
          droneRig?.resetToEntry();
          if (camera && droneRig) {
            const rs = droneRig.update(camera, {
              dtSec: 0.016,
              elapsedSec: 0,
              parallaxX: springX,
              parallaxY: springY,
              baseFov: framing.courtyardFov,
              reducedMotion,
            });
            camPosX = rs.cameraX;
            camPosY = rs.cameraY;
            camPosZ = rs.cameraZ;
            activeCameraBankRad = rs.bankRad;
          }
        } else {
          doorOpenProgress = 0;
          flyProgress = 0;
          burstProgress = 0;
          entryTriggered = false;
          cachedVisibleDoors = 0;
          clearAllWingDoorShutters();
          droneRig?.resetToEntry();
          sceneHandle?.setDoorOpenProgress(0);
          sceneHandle?.seal3D.setUnlockBurst(0);
          if (camera) applyGatePose(0);
        }
      },
      getGateFlyThroughTelemetry(): GateFlyThroughTelemetry {
        return {
          active: activeZone === 'entering',
          progress: Number(flyProgress.toFixed(4)),
          doorOpenProgress: Number(doorOpenProgress.toFixed(4)),
          cameraZ: Number(camPosZ.toFixed(4)),
        };
      },
      getPalaceStageTelemetry(): PalaceStageTelemetry {
        const visibleCount =
          activeZone === 'courtyard' && camera && mansionHandle
            ? mansionHandle.countVisibleWingDoors(camera)
            : cachedVisibleDoors;
        const rigState = droneRig?.getState();
        return {
          activeZone,
          flyProgress: Number(flyProgress.toFixed(4)),
          doorOpenProgress: Number(doorOpenProgress.toFixed(4)),
          cameraPosition: [
            Number(camPosX.toFixed(3)),
            Number(camPosY.toFixed(3)),
            Number(camPosZ.toFixed(3)),
          ],
          cameraEyeHeightY: Number(camPosY.toFixed(3)),
          fppYawRad: rigState?.fppYawRad ?? 0,
          doorDepthSpreadZ: mansionHandle?.getDoorDepthSpreadZ() ?? 0,
          visibleWingDoorsCount: visibleCount,
          mansionRendered: Boolean(mansionHandle && !disposed),
          droneScrollProgress: rigState?.scrollProgress ?? 0,
          focusedActId: rigState?.focusedActId ?? null,
          doorEntryProgress: rigState?.doorEntryProgress ?? 0,
          cameraBankRad: Number(activeCameraBankRad.toFixed(4)),
          ibEnvironmentReady: Boolean(envHandle && sceneHandle?.scene.environment),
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
