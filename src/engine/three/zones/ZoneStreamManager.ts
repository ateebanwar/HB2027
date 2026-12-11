import type * as THREE from 'three';
import type {
  PalacePreloadProgress,
  SpatialStreamZone,
  ThreeQualityTier,
} from '@core/contracts/three-stage';
import type { ThreeNamespace, ReflectorConstructor } from '../loader';
import type { PbrMaterialLibrary } from '../materials/PbrMaterialLibrary';
import type { WalkableSurfacePhysics } from '../physics/WalkableSurfacePhysics';
import type { MansionTourCameraRig } from '../camera/MansionTourCameraRig';
import {
  runPalaceStartupPreloadWarmup,
  type PreloadWarmupTarget,
} from '../preload/PreloadWarmupManager';
import {
  buildExteriorPalace,
  type ExteriorPalaceHandle,
} from '../scenes/exterior-palace-loader';
import {
  buildMansionHall,
  type MansionHallHandle,
} from '../scenes/mansion-hall-builder';
import {
  buildSingleSuiteRoom,
  type MansionSingleRoomHandle,
} from '../scenes/mansion-rooms-builder';
import {
  HALL_DOOR_PLACEMENTS,
  evaluateDoorThreshold,
  type RoomZoneId,
} from '../scenes/mansion-layout';
import { disposeThreeObject } from '../vram-disposer';

export interface ZoneStreamSnapshot {
  readonly activeStreamZone: SpatialStreamZone;
  readonly exteriorLoaded: boolean;
  readonly grandHallLoaded: boolean;
  readonly grandHallVisible: boolean;
  readonly activeRoomId: RoomZoneId | null;
  readonly loadedRoomIds: readonly RoomZoneId[];
  readonly activeShadowCasters: number;
  readonly portalZ: number;
  readonly groundForecourtY: number;
  readonly glbSizeMeters: readonly [number, number, number];
}

export interface ZoneStreamManager {
  initForZone(
    initialZone: 'gate' | 'courtyard',
    options?: {
      readonly warmupRenderPass?: (
        zoneKind?: 'exterior' | 'hall' | 'portal-stencil' | 'room',
        roomLook?: { readonly camPos: readonly [number, number, number]; readonly lookPos: readonly [number, number, number] }
      ) => void;
      readonly onPreloadProgress?: (progress: PalacePreloadProgress) => void;
    }
  ): Promise<void>;
  prewarmGrandHall(): Promise<void>;
  prewarmExterior(glbArrayBuffer?: ArrayBuffer): Promise<void>;
  prewarmRoom(actId: string): Promise<void>;
  notifyRoomExitDoorTapped(actId: string): void;
  notifyExitToExteriorRequested(): void;
  syncForFrame(rig: MansionTourCameraRig, elapsedSec: number, camera: THREE.Camera): void;
  applyWingDoorPlaques(entries: readonly { actId: string; titleUrdu: string; canvas: HTMLCanvasElement }[]): void;
  getExteriorHandle(): ExteriorPalaceHandle | null;
  getHallHandle(): MansionHallHandle | null;
  getActiveRoomHandle(): MansionSingleRoomHandle | null;
  getSnapshot(): ZoneStreamSnapshot;
  isStencilActive(): boolean;
  resize(width: number, height: number, dpr: number): void;
  dispose(): void;
}

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 16);
    }
  });
}

async function compileSubtreeAsync(
  renderer: THREE.WebGLRenderer,
  target: THREE.Object3D,
  camera: THREE.Camera,
  scene: THREE.Scene,
  renderTarget: THREE.WebGLRenderTarget | null = null
): Promise<void> {
  const prevTarget = renderer.getRenderTarget();
  renderer.setRenderTarget(renderTarget);
  try {
    const glCtx = renderer.getContext();
    const supportsParallel = Boolean(
      glCtx && typeof glCtx.getExtension === 'function' && glCtx.getExtension('KHR_parallel_shader_compile')
    );
    const maybeAsync = renderer as THREE.WebGLRenderer & {
      compileAsync?: (
        node: THREE.Object3D,
        cam: THREE.Camera,
        targetScene?: THREE.Scene | null
      ) => Promise<THREE.Object3D>;
    };
    if (supportsParallel && typeof maybeAsync.compileAsync === 'function') {
      await maybeAsync.compileAsync(target, camera, scene);
    } else {
      renderer.compile(scene, camera);
    }
  } finally {
    renderer.setRenderTarget(prevTarget);
  }
}

/**
 * Deterministic progressive zone streaming manager:
 * - Zone 0 (`EXTERIOR_ESTATE`): loads ONLY exterior.glb + stairs + botanical grass.
 * - Zone 1 (`GRAND_HALL`): pre-warms asynchronously within <= 5m or door tap; unloads EXTERIOR_ESTATE past threshold.
 * - Zone 2 (`ROOM_1..ROOM_9`): lazy-builds ONE suite on door tap/walk, hibernates GRAND_HALL on entry,
 *   restores GRAND_HALL on exit tap, and disposes ROOM_X completely upon door close.
 * - Enforces <= 1 active shadow-casting light at all times.
 */
export function createZoneStreamManager(params: {
  readonly three: ThreeNamespace;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly physics: WalkableSurfacePhysics;
  readonly pbrLib: PbrMaterialLibrary;
  readonly Reflector: ReflectorConstructor;
  readonly qualityTier: ThreeQualityTier;
  readonly maxAnisotropy: number;
  readonly composerTarget?: THREE.WebGLRenderTarget | null;
  readonly initialViewport: { readonly width: number; readonly height: number; readonly dpr: number };
  readonly abortSignal?: AbortSignal;
}): ZoneStreamManager {
  const {
    three,
    scene,
    camera,
    renderer,
    physics,
    pbrLib,
    Reflector,
    qualityTier,
    maxAnisotropy,
    composerTarget = null,
    abortSignal,
  } = params;

  let viewportW = params.initialViewport.width;
  let viewportH = params.initialViewport.height;
  let appliedDpr = params.initialViewport.dpr;
  let lastFrameElapsedSec = 0;

  let exteriorHandle: ExteriorPalaceHandle | null = null;
  let hallHandle: MansionHallHandle | null = null;
  let activeRoomHandle: MansionSingleRoomHandle | null = null;
  const prewarmedRooms = new Map<string, MansionSingleRoomHandle>();

  let cachedPortalZ = 2.88;
  let cachedForecourtY = -2.84;
  let cachedGlbSize: readonly [number, number, number] = [42.0, 22.0, 32.0];

  let activeRoomId: RoomZoneId | null = null;
  let lastInsideMansion = false;
  let grandHallHibernated = false;
  let wasInsideRoomActId: string | null = null;
  let closingExitingActId: string | null = null;
  let roomExitDoorOpenedByTap = false;
  let reverseExitRequested = false;
  let hasExitedFromInterior = false;
  let justExitedToExterior = false;
  let stencilActiveNow = false;
  let disposed = false;

  let extWalkablesInstalled = false;
  let extDoorBlockerInstalled = false;
  let hallCollidersInstalled = false;
  let roomCollidersInstalled = false;

  let shadowNeedsUpdate = true;
  let lastShadowZoneKey = '';

  let exteriorLoadPromise: Promise<void> | null = null;
  let hallLoadPromise: Promise<void> | null = null;
  let roomLoadPromise: Promise<void> | null = null;
  let roomPrewarmTargetActId: string | null = null;

  // Snapshot wing door plaque canvases onto an offscreen copy so late-mounted GRAND_HALL receives them cleanly
  let cachedPlaqueAtlasSource: HTMLCanvasElement | null = null;
  let cachedPlaqueEntries: Array<{ actId: string; titleUrdu: string; canvas: HTMLCanvasElement }> = [];

  function cloneCanvas(src: HTMLCanvasElement): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const copy = document.createElement('canvas');
    copy.width = src.width;
    copy.height = src.height;
    const ctx = copy.getContext('2d');
    if (ctx) {
      ctx.drawImage(src, 0, 0);
    }
    return copy;
  }

  function applyWingDoorPlaques(
    entries: readonly { actId: string; titleUrdu: string; canvas: HTMLCanvasElement }[]
  ): void {
    cachedPlaqueEntries = entries.map((e) => ({
      actId: e.actId,
      titleUrdu: e.titleUrdu,
      canvas: cloneCanvas(e.canvas) ?? e.canvas,
    }));
    if (entries[0]) {
      cachedPlaqueAtlasSource = cachedPlaqueEntries[0]?.canvas ?? null;
    }
    if (hallHandle) {
      hallHandle.setWingDoorNamesCanvases(cachedPlaqueEntries);
    }
  }

  function installExteriorColliders(ext: ExteriorPalaceHandle, doorOpen: boolean): void {
    if (!extWalkablesInstalled) {
      for (const w of ext.getWalkableObjects()) {
        physics.addWalkable(w);
      }
      extWalkablesInstalled = true;
    }
    const blocker = ext.getClosedDoorBlocker();
    if (!doorOpen && !extDoorBlockerInstalled) {
      physics.addObstacle(blocker);
      extDoorBlockerInstalled = true;
    } else if (doorOpen && extDoorBlockerInstalled) {
      physics.removeObstacle(blocker);
      extDoorBlockerInstalled = false;
    }
  }

  function uninstallExteriorColliders(ext: ExteriorPalaceHandle): void {
    if (extWalkablesInstalled) {
      for (const w of ext.getWalkableObjects()) {
        physics.removeWalkable(w);
      }
      extWalkablesInstalled = false;
    }
    if (extDoorBlockerInstalled) {
      physics.removeObstacle(ext.getClosedDoorBlocker());
      extDoorBlockerInstalled = false;
    }
  }

  function installHallColliders(hall: MansionHallHandle): void {
    if (!hallCollidersInstalled) {
      for (const w of hall.getWalkableObjects()) {
        physics.addWalkable(w);
      }
      for (const obs of hall.getObstacleObjects()) {
        physics.addObstacle(obs);
      }
      hallCollidersInstalled = true;
    }
    hall.syncDoorBlockers(physics);
  }

  function uninstallHallColliders(hall: MansionHallHandle): void {
    if (!hallCollidersInstalled) return;
    for (const w of hall.getWalkableObjects()) {
      physics.removeWalkable(w);
    }
    for (const obs of hall.getObstacleObjects()) {
      physics.removeObstacle(obs);
    }
    hall.uninstallDoorBlockers(physics);
    hallCollidersInstalled = false;
  }

  function installRoomColliders(room: MansionSingleRoomHandle): void {
    if (roomCollidersInstalled) return;
    for (const w of room.getWalkableObjects()) {
      physics.addWalkable(w);
    }
    for (const obs of room.getObstacleObjects()) {
      physics.addObstacle(obs);
    }
    roomCollidersInstalled = true;
  }

  function uninstallRoomColliders(room: MansionSingleRoomHandle): void {
    if (!roomCollidersInstalled) return;
    for (const w of room.getWalkableObjects()) {
      physics.removeWalkable(w);
    }
    for (const obs of room.getObstacleObjects()) {
      physics.removeObstacle(obs);
    }
    roomCollidersInstalled = false;
  }

  function hibernateExterior(): void {
    if (!exteriorHandle) return;
    exteriorHandle.setExteriorVisible(false);
    exteriorHandle.setPortalStencilActive(false);
    exteriorHandle.sunLight.visible = false;
    exteriorHandle.sunLight.castShadow = false;
    uninstallExteriorColliders(exteriorHandle);
    shadowNeedsUpdate = true;
  }

  function hibernateRoom(actId?: string): void {
    if (!activeRoomHandle) return;
    if (actId && activeRoomHandle.actId !== actId) return;
    const room = activeRoomHandle;
    activeRoomHandle = null;
    if (activeRoomId === room.roomId) {
      activeRoomId = null;
    }
    uninstallRoomColliders(room);
    room.group.visible = false;
    room.setLightsVisible(false);
    room.roomLight.castShadow = false;
    hallHandle?.setDoorBackingVisible(room.actId, true);
    shadowNeedsUpdate = true;
  }

  function hibernateGrandHall(): void {
    hibernateRoom();
    if (!hallHandle) return;
    grandHallHibernated = false;
    wasInsideRoomActId = null;
    closingExitingActId = null;
    uninstallHallColliders(hallHandle);
    hallHandle.group.visible = false;
    hallHandle.interiorLightsGroup.visible = false;
    hallHandle.centralChandelierLight.castShadow = false;
    hallHandle.setInteriorExitDoorVisible(false);
    hallHandle.setPlanarReflectionActive(false);
    shadowNeedsUpdate = true;
  }

  function unloadExterior(): void {
    if (!exteriorHandle) return;
    const ext = exteriorHandle;
    exteriorHandle = null;
    uninstallExteriorColliders(ext);
    scene.remove(ext.group);
    const seen = new Set<unknown>();
    pbrLib.populateProtectedSet(seen);
    disposeThreeObject(ext.group, seen, renderer);
    ext.dispose();
    pbrLib.releaseExteriorMaterials();
    renderer.renderLists?.dispose();
    shadowNeedsUpdate = true;
  }

  function unloadAllRooms(): void {
    hibernateRoom();
    const seen = new Set<unknown>();
    pbrLib.populateProtectedSet(seen);
    for (const room of prewarmedRooms.values()) {
      uninstallRoomColliders(room);
      scene.remove(room.group);
      disposeThreeObject(room.group, seen, renderer);
      room.dispose();
      pbrLib.releaseInteriorBundle();
    }
    prewarmedRooms.clear();
  }

  function unloadGrandHall(): void {
    unloadAllRooms();
    if (!hallHandle) return;
    const hall = hallHandle;
    hallHandle = null;
    grandHallHibernated = false;
    wasInsideRoomActId = null;
    closingExitingActId = null;
    uninstallHallColliders(hall);
    scene.remove(hall.group);
    const seen = new Set<unknown>();
    pbrLib.populateProtectedSet(seen);
    disposeThreeObject(hall.group, seen, renderer);
    hall.dispose();
    pbrLib.releaseInteriorBundle();
    renderer.renderLists?.dispose();
    shadowNeedsUpdate = true;
  }

  function enforceSingleShadowCaster(
    zoneKey: SpatialStreamZone,
    _doorProgressForBake: number
  ): void {
    void _doorProgressForBake;
    const allowShadows = qualityTier !== 'performance';
    if (!allowShadows) {
      if (exteriorHandle) exteriorHandle.sunLight.castShadow = false;
      if (hallHandle) hallHandle.centralChandelierLight.castShadow = false;
      if (activeRoomHandle) activeRoomHandle.roomLight.castShadow = false;
      renderer.shadowMap.enabled = false;
      return;
    }

    renderer.shadowMap.enabled = true;
    renderer.shadowMap.autoUpdate = false;

    // Exterior uses directional PCFSoftShadowMap; interiors use zero-cost baked contact shadow planes
    if (zoneKey === 'EXTERIOR_ESTATE') {
      if (exteriorHandle) exteriorHandle.sunLight.castShadow = true;
      if (hallHandle) hallHandle.centralChandelierLight.castShadow = false;
      if (activeRoomHandle) activeRoomHandle.roomLight.castShadow = false;
    } else {
      if (exteriorHandle) exteriorHandle.sunLight.castShadow = false;
      if (hallHandle) hallHandle.centralChandelierLight.castShadow = false;
      if (activeRoomHandle) activeRoomHandle.roomLight.castShadow = false;
    }

    if (
      zoneKey === 'EXTERIOR_ESTATE' &&
      (shadowNeedsUpdate || zoneKey !== lastShadowZoneKey)
    ) {
      renderer.shadowMap.needsUpdate = true;
      shadowNeedsUpdate = false;
    }
    lastShadowZoneKey = zoneKey;
  }

  function countActiveShadowCasters(): number {
    let count = 0;
    if (!renderer.shadowMap.enabled) return 0;
    if (exteriorHandle?.group.visible && exteriorHandle.sunLight.castShadow) count += 1;
    if (
      hallHandle?.group.visible &&
      hallHandle.interiorLightsGroup.visible &&
      hallHandle.centralChandelierLight.castShadow
    ) {
      count += 1;
    }
    if (activeRoomHandle?.group.visible && activeRoomHandle.roomLight.visible && activeRoomHandle.roomLight.castShadow) {
      count += 1;
    }
    return count;
  }

  async function prewarmExterior(glbArrayBuffer?: ArrayBuffer): Promise<void> {
    if (disposed || exteriorHandle) return;
    if (exteriorLoadPromise) return exteriorLoadPromise;
    exteriorLoadPromise = (async () => {
      try {
        await nextAnimationFrame();
        if (disposed || abortSignal?.aborted || exteriorHandle) return;
        const extMats = pbrLib.acquireExteriorMaterials();
        const ext = await buildExteriorPalace(three, extMats, {
          signal: abortSignal,
          maxAnisotropy,
          shadowMapSize: viewportW <= 768 ? 1024 : 2048,
          glbArrayBuffer,
        });
        if (disposed || abortSignal?.aborted) {
          ext.dispose();
          pbrLib.releaseExteriorMaterials();
          return;
        }
        cachedPortalZ = ext.portalZ;
        cachedForecourtY = ext.groundForecourtY;
        cachedGlbSize = ext.glbSizeMeters;
        scene.add(ext.group);
        exteriorHandle = ext;
        installExteriorColliders(ext, false);
        ext.sunLight.castShadow = qualityTier !== 'performance' && activeRoomId === null && !hallHandle?.group.visible;
        await compileSubtreeAsync(renderer, ext.group, camera, scene);
      } finally {
        exteriorLoadPromise = null;
      }
    })();
    return exteriorLoadPromise;
  }

  async function prewarmGrandHall(): Promise<void> {
    if (disposed || hallHandle) return;
    if (hallLoadPromise) return hallLoadPromise;
    hallLoadPromise = (async () => {
      try {
        await nextAnimationFrame();
        if (disposed || abortSignal?.aborted || hallHandle) return;
        const intMats = pbrLib.acquireInteriorBundle();
        await nextAnimationFrame();
        if (disposed || abortSignal?.aborted || hallHandle) {
          pbrLib.releaseInteriorBundle();
          return;
        }
        const hall = buildMansionHall(three, intMats, pbrLib, {
          floorOffsetY: 0,
          maxAnisotropy,
          Reflector,
          viewportWidth: viewportW,
          viewportHeight: viewportH,
          appliedDpr,
          shadowMapSize: viewportW <= 768 ? 1024 : 2048,
        });
        if (disposed || abortSignal?.aborted) {
          hall.dispose();
          pbrLib.releaseInteriorBundle();
          return;
        }
        if (cachedPlaqueEntries.length > 0 || cachedPlaqueAtlasSource) {
          hall.setWingDoorNamesCanvases(cachedPlaqueEntries);
        }
        hall.centralChandelierLight.castShadow = false;
        hall.group.visible = true;
        hall.interiorLightsGroup.visible = true;
        // Stencil keeps hall invisible behind closed exterior gate during off-frame compileAsync
        hall.setStencilMasked(Boolean(exteriorHandle));
        hall.setPlanarReflectionActive(false);
        scene.add(hall.group);
        await compileSubtreeAsync(renderer, hall.group, camera, scene);
        if (disposed || abortSignal?.aborted) {
          scene.remove(hall.group);
          hall.dispose();
          pbrLib.releaseInteriorBundle();
          return;
        }
        hall.group.visible = !exteriorHandle;
        hallHandle = hall;
        installHallColliders(hall);
        shadowNeedsUpdate = true;
      } finally {
        hallLoadPromise = null;
      }
    })();
    return hallLoadPromise;
  }

  async function prewarmSingleRoom(actId: string): Promise<void> {
    if (disposed || prewarmedRooms.has(actId)) return;
    const door = HALL_DOOR_PLACEMENTS.find((d) => d.actId === actId);
    if (!door) return;
    const intMats = pbrLib.acquireInteriorBundle();
    const room = buildSingleSuiteRoom(three, intMats, pbrLib, door, 0, {
      shadowMapSize: viewportW <= 768 ? 1024 : 2048,
    });
    if (disposed || abortSignal?.aborted) {
      room.dispose();
      pbrLib.releaseInteriorBundle();
      return;
    }
    room.roomLight.castShadow = false;
    room.setLightsVisible(false);
    room.group.visible = false;
    scene.add(room.group);
    prewarmedRooms.set(actId, room);
  }

  async function prewarmRoom(actId: string): Promise<void> {
    if (disposed) return;
    const door = HALL_DOOR_PLACEMENTS.find((d) => d.actId === actId);
    if (!door) return;
    if (activeRoomHandle?.actId === actId) {
      activeRoomHandle.group.visible = true;
      activeRoomHandle.setLightsVisible(true);
      installRoomColliders(activeRoomHandle);
      hallHandle?.setDoorBackingVisible(actId, false);
      return;
    }

    // Instant O(1) switch when suite was pre-built & shader-warmed during startup
    const cachedRoom = prewarmedRooms.get(actId);
    if (cachedRoom) {
      if (activeRoomHandle && activeRoomHandle.actId !== actId) {
        hibernateRoom(activeRoomHandle.actId);
      }
      activeRoomHandle = cachedRoom;
      cachedRoom.group.visible = true;
      // Keep room lights off while GRAND_HALL is still visible so scene light counts never change & recompile shaders
      cachedRoom.setLightsVisible(grandHallHibernated);
      cachedRoom.roomLight.castShadow = false;
      installRoomColliders(cachedRoom);
      hallHandle?.setDoorBackingVisible(actId, false);
      shadowNeedsUpdate = true;
      return;
    }

    if (roomLoadPromise && roomPrewarmTargetActId === actId) return roomLoadPromise;

    roomPrewarmTargetActId = actId;
    roomLoadPromise = (async () => {
      try {
        if (activeRoomHandle && activeRoomHandle.actId !== actId) {
          hibernateRoom(activeRoomHandle.actId);
        }
        await nextAnimationFrame();
        if (disposed || abortSignal?.aborted || roomPrewarmTargetActId !== actId) return;
        await prewarmSingleRoom(actId);
        const room = prewarmedRooms.get(actId);
        if (!room || disposed || abortSignal?.aborted || roomPrewarmTargetActId !== actId) return;
        room.group.visible = true;
        room.setLightsVisible(true);
        await compileSubtreeAsync(renderer, room.group, camera, scene);
        activeRoomHandle = room;
        installRoomColliders(room);
        hallHandle?.setDoorBackingVisible(actId, false);
        shadowNeedsUpdate = true;
      } finally {
        roomLoadPromise = null;
      }
    })();
    return roomLoadPromise;
  }

  function notifyRoomExitDoorTapped(actId: string): void {
    if (!activeRoomHandle || activeRoomHandle.actId !== actId) return;
    roomExitDoorOpenedByTap = true;
    closingExitingActId = null;
    if (hallHandle && grandHallHibernated) {
      grandHallHibernated = false;
      hallHandle.group.visible = true;
      hallHandle.interiorLightsGroup.visible = true;
      hallHandle.setPlanarReflectionActive(qualityTier !== 'performance');
      installHallColliders(hallHandle);
      activeRoomHandle.setExitDoorVisible(false);
      shadowNeedsUpdate = true;
    }
  }

  function notifyExitToExteriorRequested(): void {
    reverseExitRequested = true;
    void prewarmExterior().catch((err) => console.error('[ZoneStream] prewarmExterior failed:', err));
  }

  function syncForFrame(
    rig: MansionTourCameraRig,
    elapsedSec: number,
    cam: THREE.Camera
  ): void {
    const frameDt = Math.min(0.05, Math.max(0.001, elapsedSec - lastFrameElapsedSec));
    lastFrameElapsedSec = elapsedSec;
    const rs = rig.getState();
    const prevInside = lastInsideMansion;
    lastInsideMansion = rs.insideMansion;
    if (prevInside && !lastInsideMansion) {
      hasExitedFromInterior = true;
    }
    const portalZ = exteriorHandle?.portalZ ?? cachedPortalZ;

    // 1. Exterior Zone & Pre-warming Grand Hall within <= 5m or gate open
    if (!rs.insideMansion) {
      stencilActiveNow = false;
      activeRoomId = null;
      grandHallHibernated = false;

      if (exteriorHandle) {
        exteriorHandle.setExteriorVisible(true);
        exteriorHandle.setExteriorStenciled(false);
        exteriorHandle.sunLight.visible = true;
        exteriorHandle.setDoorOpenProgress(rs.doorOpenProgress);
        installExteriorColliders(exteriorHandle, rs.gateOpenedByTap);

        const distToGate = Math.hypot(rs.cameraX, rs.cameraZ - portalZ);
        if (justExitedToExterior && distToGate > 8.5) {
          justExitedToExterior = false;
        }
        if ((distToGate <= 5.0 || rs.gateOpenedByTap) && !hallHandle && !hasExitedFromInterior && !justExitedToExterior) {
          void prewarmGrandHall().catch((err) => console.error('[ZoneStream] prewarmGrandHall failed:', err));
        }
        exteriorHandle.update(elapsedSec);
      }

      if (hallHandle) {
        const portalActive = rs.doorOpenProgress > 0.005;
        hallHandle.group.visible = portalActive;
        hallHandle.interiorLightsGroup.visible = portalActive;
        hallHandle.setInteriorExitDoorVisible(false);
        hallHandle.setPlanarReflectionActive(false);

        const useStencil = portalActive;
        stencilActiveNow = useStencil;
        hallHandle.setStencilMasked(useStencil);
        exteriorHandle?.setPortalStencilActive(useStencil);
        if (portalActive) {
          hallHandle.update(elapsedSec, frameDt, cam as THREE.PerspectiveCamera);
        }
      }

      // Reverse transition completion: gently close gate once user walks down portico stairs and hibernate GRAND_HALL (<1ms)
      if (hasExitedFromInterior && hallHandle && (rs.cameraZ >= portalZ + 7.5 || rs.groundFloorY < -1.1)) {
        rig.closeExteriorGate();
        if (rs.doorOpenProgress <= 0.04 || rs.cameraZ >= portalZ + 9.2 || rs.groundFloorY < -1.6) {
          hasExitedFromInterior = false;
          reverseExitRequested = false;
          justExitedToExterior = true;
          hibernateGrandHall();
        }
      } else if (hasExitedFromInterior && hallHandle && !rs.gateOpenedByTap && rs.doorOpenProgress <= 0.02 && rs.cameraZ >= portalZ + 1.5) {
        hasExitedFromInterior = false;
        reverseExitRequested = false;
        justExitedToExterior = true;
        hibernateGrandHall();
      }

      if (scene.fog) {
        (scene.fog as THREE.FogExp2).color.setHex(0xc2d5e3);
        (scene.fog as THREE.FogExp2).density = 0.0022;
      }
      enforceSingleShadowCaster('EXTERIOR_ESTATE', rs.doorOpenProgress);
      return;
    }

    // 2. Inside Mansion (`GRAND_HALL` or `ROOM_X`)
    hasExitedFromInterior = false;
    justExitedToExterior = false;
    if (!hallHandle && !hallLoadPromise) {
      void prewarmGrandHall().catch((err) => console.error('[ZoneStream] prewarmGrandHall failed:', err));
    }

    // While exterior is still un-hibernated in vestibule (portalZ-1.5 .. portalZ), keep exterior invisible or stencil-clean
    const waitingVestibuleClear =
      !reverseExitRequested && Boolean(exteriorHandle?.group.visible) && rs.cameraZ > portalZ - 1.5;

    if (
      !reverseExitRequested &&
      rs.gateOpenedByTap &&
      rs.doorOpenProgress > 0.75 &&
      rs.cameraZ <= portalZ - 1.5 &&
      exteriorHandle?.group.visible &&
      hallHandle
    ) {
      rig.closeMainGateAfterThreshold();
      hibernateExterior();
    }

    stencilActiveNow = waitingVestibuleClear && Boolean(hallHandle);
    let hallStencilMaskedNow = stencilActiveNow;

    // Proactively keep exterior stair & porch walkables ready whenever approaching the open threshold
    if (exteriorHandle && rs.gateOpenedByTap && rs.cameraZ > portalZ - 2.4 && Math.abs(rs.cameraX) < 3.0) {
      installExteriorColliders(exteriorHandle, rs.gateOpenedByTap);
    }

    if (reverseExitRequested) {
      const lookingOutInside = rs.cameraZ < portalZ - 0.08;
      stencilActiveNow = Boolean(hallHandle) && (rs.doorOpenProgress > 0.005 || lookingOutInside);
      hallStencilMaskedNow = stencilActiveNow && !lookingOutInside;
      if (exteriorHandle) {
        exteriorHandle.setExteriorVisible(true);
        exteriorHandle.sunLight.visible = true;
        exteriorHandle.setDoorOpenProgress(rs.doorOpenProgress);
        exteriorHandle.setPortalStencilActive(stencilActiveNow);
        exteriorHandle.setExteriorStenciled(stencilActiveNow && lookingOutInside);
        installExteriorColliders(exteriorHandle, rs.gateOpenedByTap);
        exteriorHandle.update(elapsedSec);
      }
      hallHandle?.setExitDoorOpenProgress(rs.doorOpenProgress);
    } else if (waitingVestibuleClear && exteriorHandle && hallHandle) {
      exteriorHandle.setExteriorVisible(true);
      exteriorHandle.setExteriorStenciled(false);
      exteriorHandle.sunLight.visible = true;
      exteriorHandle.setDoorOpenProgress(rs.doorOpenProgress);
      exteriorHandle.setPortalStencilActive(true);
      exteriorHandle.update(elapsedSec);
    } else if (hallHandle) {
      hallHandle.setExitDoorOpenProgress(0);
    }

    // Check active doorway thresholds for ROOM_1..9 entry & exit
    if (activeRoomHandle) {
      const door = HALL_DOOR_PLACEMENTS.find((d) => d.actId === activeRoomHandle!.actId);
      if (door) {
        const m = evaluateDoorThreshold(door, rs.cameraX, rs.groundFloorY, rs.cameraZ);
        const insideRoomZone =
          m.signedHallDist <= -0.65 && m.lateralDist <= 2.4 && m.sameFloorRange;
        const deepInsideRoom =
          grandHallHibernated &&
          m.signedHallDist < 0.25 &&
          m.sameFloorRange;

        if ((insideRoomZone || deepInsideRoom) && !roomExitDoorOpenedByTap) {
          activeRoomId = door.roomId;
          wasInsideRoomActId = door.actId;
          closingExitingActId = null;

          if (hallHandle && !grandHallHibernated) {
            grandHallHibernated = true;
            hallHandle.group.visible = false;
            hallHandle.interiorLightsGroup.visible = false;
            hallHandle.setPlanarReflectionActive(false);
            uninstallHallColliders(hallHandle);
            activeRoomHandle.setLightsVisible(true);
            shadowNeedsUpdate = true;
          }
          if (m.signedHallDist <= -1.05 && rig.getDoorOpenProgress(door.actId) > 0.05) {
            rig.closeWingDoor(door.actId);
          }
          const doorProg = rig.getDoorOpenProgress(door.actId);
          activeRoomHandle.setExitDoorVisible(grandHallHibernated);
          activeRoomHandle.setExitDoorOpenProgress(doorProg);
        } else if (wasInsideRoomActId === door.actId && m.signedHallDist >= 0.45) {
          // Stepped back out of ROOM_X into GRAND_HALL!
          activeRoomId = null;
          grandHallHibernated = false;
          roomExitDoorOpenedByTap = false;
          wasInsideRoomActId = null;
          closingExitingActId = door.actId;

          activeRoomHandle.setLightsVisible(false);
          if (hallHandle) {
            hallHandle.group.visible = true;
            hallHandle.interiorLightsGroup.visible = true;
            hallHandle.setPlanarReflectionActive(qualityTier !== 'performance');
            installHallColliders(hallHandle);
            shadowNeedsUpdate = true;
          }
          activeRoomHandle.setExitDoorVisible(false);
          rig.closeWingDoor(door.actId);
        } else if (roomExitDoorOpenedByTap) {
          // User inside ROOM_X tapped exit door -> HALL restored, door swinging open!
          activeRoomHandle.setLightsVisible(false);
          activeRoomHandle.setExitDoorVisible(false);
        } else {
          activeRoomHandle.setLightsVisible(false);
        }
      }
    }

    // Hibernate exited ROOM_X instantaneously (<1ms) as soon as its door closes in GRAND_HALL
    if (closingExitingActId && activeRoomHandle?.actId === closingExitingActId) {
      if (rig.getDoorOpenProgress(closingExitingActId) <= 0.02) {
        hibernateRoom(closingExitingActId);
        closingExitingActId = null;
      }
    }

    if (hallHandle) {
      const showHall = !grandHallHibernated;
      hallHandle.group.visible = showHall;
      hallHandle.interiorLightsGroup.visible = showHall;
      hallHandle.setInteriorExitDoorVisible(showHall && !waitingVestibuleClear && !reverseExitRequested);
      hallHandle.setStencilMasked(hallStencilMaskedNow);
      hallHandle.setPlanarReflectionActive(
        showHall && qualityTier !== 'performance' && !reverseExitRequested && !waitingVestibuleClear
      );
      if (showHall) {
        installHallColliders(hallHandle);
        hallHandle.syncDoorBlockers(physics);
        hallHandle.update(elapsedSec, frameDt, cam as THREE.PerspectiveCamera);
      }
      // Re-assert single active room door opening state onto hall shutters cleanly
      if (activeRoomHandle) {
        const dProg = rig.getDoorOpenProgress(activeRoomHandle.actId);
        hallHandle.setDoorBackingVisible(activeRoomHandle.actId, dProg <= 0.005);
      }
    }

    if (scene.fog) {
      (scene.fog as THREE.FogExp2).color.setHex(0x28211a);
      (scene.fog as THREE.FogExp2).density = 0.0018;
    }

    // While exterior is visible behind portal stencil (entry or reverse exit), keep exterior sun caster state consistent
    const activeZoneKey: SpatialStreamZone =
      waitingVestibuleClear || (reverseExitRequested && Boolean(exteriorHandle?.group.visible))
        ? 'EXTERIOR_ESTATE'
        : activeRoomId ?? 'GRAND_HALL';
    const activeDoorBake = activeRoomHandle ? rig.getDoorOpenProgress(activeRoomHandle.actId) : rs.doorOpenProgress;
    enforceSingleShadowCaster(activeZoneKey, activeDoorBake);
    void cam;
  }

  async function warmupSingleZoneShaders(
    zone: 'exterior' | 'hall' | 'portal-stencil' | string,
    warmupRenderPass: (
      zoneKind?: 'exterior' | 'hall' | 'portal-stencil' | 'room',
      roomLook?: { readonly camPos: readonly [number, number, number]; readonly lookPos: readonly [number, number, number] }
    ) => void
  ): Promise<void> {
    if (disposed || abortSignal?.aborted) return;

    // Keep renderer.shadowMap.enabled IDENTICAL across every warmup & runtime pass so Three.js never recompiles shaders on shadowMap state changes
    const allowShadows = qualityTier !== 'performance';
    renderer.shadowMap.enabled = allowShadows;
    renderer.shadowMap.autoUpdate = false;

    const isExt = zone === 'exterior';
    const isHall = zone === 'hall';
    const isStencil = zone === 'portal-stencil';

    if (exteriorHandle) {
      const activeExt = isExt || isStencil;
      exteriorHandle.setExteriorVisible(activeExt);
      exteriorHandle.sunLight.visible = activeExt;
      exteriorHandle.sunLight.castShadow = activeExt && allowShadows;
      exteriorHandle.setDoorOpenProgress(isStencil ? 1 : 0);
      exteriorHandle.setPortalStencilActive(isStencil);
    }
    if (hallHandle) {
      const activeHall = isHall || isStencil;
      hallHandle.group.visible = activeHall;
      hallHandle.interiorLightsGroup.visible = activeHall;
      hallHandle.centralChandelierLight.castShadow = false;
      hallHandle.setStencilMasked(isStencil);
      hallHandle.setInteriorExitDoorVisible(isHall);
      hallHandle.setCelebrationWarmupVisible(isHall);
      hallHandle.setPlanarReflectionActive(isHall);
    }
    for (const [actKey, room] of prewarmedRooms.entries()) {
      const activeRoom = zone === actKey;
      // Also keep act-1 geometry visible (with its lights OFF) during 'hall' warmup so suite materials compile for GRAND_HALL light counts!
      room.group.visible = activeRoom || (isHall && actKey === 'act-1');
      room.setLightsVisible(activeRoom);
      room.setExitDoorVisible(activeRoom);
      room.roomLight.castShadow = false;
    }

    const targetNode = isExt
      ? exteriorHandle?.group
      : isHall
        ? hallHandle?.group
        : isStencil
          ? scene
          : prewarmedRooms.get(zone)?.group;
    if (!targetNode) return;

    scene.updateMatrixWorld(true);
    if ((isExt || isStencil) && allowShadows) {
      renderer.shadowMap.needsUpdate = true;
    }

    let roomLook: { readonly camPos: readonly [number, number, number]; readonly lookPos: readonly [number, number, number] } | undefined;
    if (!isExt && !isHall && !isStencil && hallHandle) {
      const suite = hallHandle.getSuiteNavDescriptors().find((s) => s.actId === zone);
      const activeRoom = prewarmedRooms.get(zone);
      if (suite && activeRoom) {
        roomLook = {
          camPos: [suite.foyerEndPos[0], suite.roomFloorY + 1.65, suite.foyerEndPos[2]],
          lookPos: [suite.roomCenterPos[0], suite.roomFloorY + 1.65, suite.roomCenterPos[2]],
        };
      }
    }
    const zoneKind = isExt ? 'exterior' : isHall ? 'hall' : isStencil ? 'portal-stencil' : 'room';
    const useComposerTarget = !isStencil ? composerTarget : null;
    if (isHall) {
      // Ensure avatarRig becomes visible BEFORE compileSubtreeAsync('hall')
      warmupRenderPass(zoneKind, roomLook);
    }
    await compileSubtreeAsync(renderer, scene, camera, scene, useComposerTarget);
    warmupRenderPass(zoneKind, roomLook);
  }

  function restoreZoneForStart(initialZone: 'gate' | 'courtyard'): void {
    lastInsideMansion = initialZone === 'courtyard';
    activeRoomHandle = null;
    activeRoomId = null;
    hallHandle?.resetEntranceCelebration();
    for (const room of prewarmedRooms.values()) {
      uninstallRoomColliders(room);
      room.group.visible = false;
      room.setLightsVisible(false);
      room.roomLight.castShadow = false;
    }

    if (initialZone === 'courtyard') {
      hibernateExterior();
      if (hallHandle) {
        hallHandle.group.visible = true;
        hallHandle.interiorLightsGroup.visible = true;
        hallHandle.setInteriorExitDoorVisible(true);
        hallHandle.setStencilMasked(false);
        hallHandle.setPlanarReflectionActive(qualityTier !== 'performance');
        installHallColliders(hallHandle);
      }
      enforceSingleShadowCaster('GRAND_HALL', 0);
    } else {
      hibernateGrandHall();
      if (exteriorHandle) {
        exteriorHandle.setExteriorVisible(true);
        exteriorHandle.sunLight.visible = true;
        exteriorHandle.setDoorOpenProgress(0);
        exteriorHandle.setPortalStencilActive(false);
        installExteriorColliders(exteriorHandle, false);
      }
      enforceSingleShadowCaster('EXTERIOR_ESTATE', 0);
    }
  }

  async function initForZone(
    initialZone: 'gate' | 'courtyard',
    options?: {
      readonly warmupRenderPass?: (
        zoneKind?: 'exterior' | 'hall' | 'portal-stencil' | 'room',
        roomLook?: { readonly camPos: readonly [number, number, number]; readonly lookPos: readonly [number, number, number] }
      ) => void;
      readonly onPreloadProgress?: (progress: PalacePreloadProgress) => void;
    }
  ): Promise<void> {
    lastInsideMansion = initialZone === 'courtyard';
    const warmupTarget: PreloadWarmupTarget = {
      prewarmExterior,
      prewarmGrandHall,
      prewarmSingleRoom,
      warmupSingleZoneShaders,
      prebindFrameImage: (imgPath, img) => pbrLib.prebindFrameImage(imgPath, img),
      restoreZoneForStart,
    };

    await runPalaceStartupPreloadWarmup({
      renderer,
      scene,
      camera,
      target: warmupTarget,
      initialZone,
      warmupRenderPass: options?.warmupRenderPass ?? (() => renderer.render(scene, camera)),
      onProgress: options?.onPreloadProgress,
      signal: abortSignal,
    });
  }

  function resize(width: number, height: number, dpr: number): void {
    viewportW = width;
    viewportH = height;
    appliedDpr = dpr;
    hallHandle?.resizePlanarReflection(width, height, dpr);
    const targetShadowSize = width <= 768 ? 1024 : 2048;
    if (exteriorHandle && exteriorHandle.sunLight.shadow.mapSize.x !== targetShadowSize) {
      exteriorHandle.sunLight.shadow.mapSize.set(targetShadowSize, targetShadowSize);
      exteriorHandle.sunLight.shadow.map?.dispose();
      exteriorHandle.sunLight.shadow.map = null;
      shadowNeedsUpdate = true;
    }
    for (const room of prewarmedRooms.values()) {
      if (room.roomLight.shadow.mapSize.x !== targetShadowSize) {
        room.roomLight.shadow.mapSize.set(targetShadowSize, targetShadowSize);
        room.roomLight.shadow.map?.dispose();
        room.roomLight.shadow.map = null;
        shadowNeedsUpdate = true;
      }
    }
    const hallSpot = hallHandle?.centralChandelierLight as THREE.SpotLight | undefined;
    if (hallSpot && hallSpot.shadow && hallSpot.shadow.mapSize.x !== targetShadowSize) {
      hallSpot.shadow.mapSize.set(targetShadowSize, targetShadowSize);
      hallSpot.shadow.map?.dispose();
      hallSpot.shadow.map = null;
      shadowNeedsUpdate = true;
    }
  }

  function getSnapshot(): ZoneStreamSnapshot {
    const activeStreamZone: SpatialStreamZone = activeRoomId
      ? activeRoomId
      : lastInsideMansion && hallHandle?.group.visible
        ? 'GRAND_HALL'
        : 'EXTERIOR_ESTATE';
    return {
      activeStreamZone,
      exteriorLoaded: Boolean(exteriorHandle?.group.visible),
      grandHallLoaded: Boolean(hallHandle),
      grandHallVisible: Boolean(hallHandle?.group.visible),
      activeRoomId,
      loadedRoomIds:
        activeRoomHandle && activeRoomHandle.group.visible ? [activeRoomHandle.roomId] : [],
      activeShadowCasters: countActiveShadowCasters(),
      portalZ: exteriorHandle?.portalZ ?? cachedPortalZ,
      groundForecourtY: exteriorHandle?.groundForecourtY ?? cachedForecourtY,
      glbSizeMeters: exteriorHandle?.glbSizeMeters ?? cachedGlbSize,
    };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    unloadGrandHall();
    unloadExterior();
    pbrLib.disposeAll();
    cachedPlaqueEntries = [];
    cachedPlaqueAtlasSource = null;
  }

  return {
    initForZone,
    prewarmGrandHall,
    prewarmExterior,
    prewarmRoom,
    notifyRoomExitDoorTapped,
    notifyExitToExteriorRequested,
    syncForFrame,
    applyWingDoorPlaques,
    getExteriorHandle: () => exteriorHandle,
    getHallHandle: () => hallHandle,
    getActiveRoomHandle: () => activeRoomHandle,
    getSnapshot,
    isStencilActive: () => stencilActiveNow,
    resize,
    dispose,
  };
}
