import type * as THREE from 'three';
import type {
  SpatialStreamZone,
  ThreeQualityTier,
} from '@core/contracts/three-stage';
import type { ThreeNamespace, ReflectorConstructor } from '../loader';
import type { PbrMaterialLibrary } from '../materials/PbrMaterialLibrary';
import type { WalkableSurfacePhysics } from '../physics/WalkableSurfacePhysics';
import type { MansionTourCameraRig } from '../camera/MansionTourCameraRig';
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
  initForZone(initialZone: 'gate' | 'courtyard'): Promise<void>;
  prewarmGrandHall(): Promise<void>;
  prewarmExterior(): Promise<void>;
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
  scene: THREE.Scene
): Promise<void> {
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
    abortSignal,
  } = params;

  let viewportW = params.initialViewport.width;
  let viewportH = params.initialViewport.height;
  let appliedDpr = params.initialViewport.dpr;

  let exteriorHandle: ExteriorPalaceHandle | null = null;
  let hallHandle: MansionHallHandle | null = null;
  let activeRoomHandle: MansionSingleRoomHandle | null = null;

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
  let lastShadowDoorVal = -1;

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

  function unloadRoom(actId?: string): void {
    if (!activeRoomHandle) return;
    if (actId && activeRoomHandle.actId !== actId) return;
    const room = activeRoomHandle;
    activeRoomHandle = null;
    if (activeRoomId === room.roomId) {
      activeRoomId = null;
    }
    uninstallRoomColliders(room);
    scene.remove(room.group);
    const seen = new Set<unknown>();
    pbrLib.populateProtectedSet(seen);
    disposeThreeObject(room.group, seen, renderer);
    room.dispose();
    pbrLib.releaseInteriorBundle();
    hallHandle?.setDoorBackingVisible(room.actId, true);
    renderer.renderLists?.dispose();
    shadowNeedsUpdate = true;
  }

  function unloadGrandHall(): void {
    unloadRoom();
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
    doorProgressForBake: number
  ): void {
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

    if (zoneKey === 'EXTERIOR_ESTATE') {
      if (exteriorHandle) exteriorHandle.sunLight.castShadow = true;
      if (hallHandle) hallHandle.centralChandelierLight.castShadow = false;
      if (activeRoomHandle) activeRoomHandle.roomLight.castShadow = false;
    } else if (zoneKey === 'GRAND_HALL') {
      if (exteriorHandle) exteriorHandle.sunLight.castShadow = false;
      if (hallHandle) hallHandle.centralChandelierLight.castShadow = true;
      if (activeRoomHandle) activeRoomHandle.roomLight.castShadow = false;
    } else {
      if (exteriorHandle) exteriorHandle.sunLight.castShadow = false;
      if (hallHandle) hallHandle.centralChandelierLight.castShadow = false;
      if (activeRoomHandle) activeRoomHandle.roomLight.castShadow = true;
    }

    if (
      shadowNeedsUpdate ||
      zoneKey !== lastShadowZoneKey ||
      Math.abs(doorProgressForBake - lastShadowDoorVal) > 0.008
    ) {
      renderer.shadowMap.needsUpdate = true;
      shadowNeedsUpdate = false;
      lastShadowZoneKey = zoneKey;
      lastShadowDoorVal = doorProgressForBake;
    }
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

  async function prewarmExterior(): Promise<void> {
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

  async function prewarmRoom(actId: string): Promise<void> {
    if (disposed) return;
    const door = HALL_DOOR_PLACEMENTS.find((d) => d.actId === actId);
    if (!door) return;
    if (activeRoomHandle?.actId === actId) return;
    if (roomLoadPromise && roomPrewarmTargetActId === actId) return roomLoadPromise;

    roomPrewarmTargetActId = actId;
    roomLoadPromise = (async () => {
      try {
        if (activeRoomHandle && activeRoomHandle.actId !== actId) {
          // Ensure at most one room is ever allocated at a time
          unloadRoom(activeRoomHandle.actId);
        }
        await nextAnimationFrame();
        if (disposed || abortSignal?.aborted || roomPrewarmTargetActId !== actId) return;
        const intMats = pbrLib.acquireInteriorBundle();
        const room = buildSingleSuiteRoom(three, intMats, pbrLib, door, 0);
        if (disposed || abortSignal?.aborted || roomPrewarmTargetActId !== actId) {
          room.dispose();
          pbrLib.releaseInteriorBundle();
          return;
        }
        room.roomLight.castShadow = false;
        room.roomLight.visible = true;
        room.group.visible = true;
        scene.add(room.group);
        await compileSubtreeAsync(renderer, room.group, camera, scene);
        if (disposed || abortSignal?.aborted || roomPrewarmTargetActId !== actId) {
          scene.remove(room.group);
          room.dispose();
          pbrLib.releaseInteriorBundle();
          return;
        }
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
        exteriorHandle.setDoorOpenProgress(rs.doorOpenProgress);
        installExteriorColliders(exteriorHandle, rs.gateOpenedByTap);

        const distToGate = Math.hypot(rs.cameraX, rs.cameraZ - portalZ);
        if (justExitedToExterior && distToGate > 5.2) {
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

        const useStencil = portalActive && rs.cameraZ > portalZ + 1.8;
        stencilActiveNow = useStencil;
        hallHandle.setStencilMasked(useStencil);
        exteriorHandle?.setPortalStencilActive(useStencil);
        if (portalActive) {
          hallHandle.update(elapsedSec);
        }
      }

      // Reverse transition completion: unload GRAND_HALL ONLY after actually exiting from interior past threshold >= portalZ + 1.5m
      if (hasExitedFromInterior && hallHandle && rs.cameraZ >= portalZ + 1.5) {
        hasExitedFromInterior = false;
        reverseExitRequested = false;
        justExitedToExterior = true;
        unloadGrandHall();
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
    stencilActiveNow = false;
    exteriorHandle?.setPortalStencilActive(false);
    // Unload EXTERIOR_ESTATE completely once past main threshold (camZ <= doorwayZ - 1.2m)
    if (!hallHandle && !hallLoadPromise) {
      void prewarmGrandHall().catch((err) => console.error('[ZoneStream] prewarmGrandHall failed:', err));
    }

    // Unload EXTERIOR_ESTATE completely once past main threshold (camZ <= doorwayZ - 1.2m)
    if (!reverseExitRequested && rs.cameraZ <= portalZ - 1.2 && exteriorHandle && hallHandle) {
      rig.closeMainGateAfterThreshold();
      unloadExterior();
    }

    if (reverseExitRequested) {
      if (exteriorHandle) {
        exteriorHandle.setExteriorVisible(true);
        exteriorHandle.setDoorOpenProgress(rs.doorOpenProgress);
        installExteriorColliders(exteriorHandle, rs.gateOpenedByTap);
        exteriorHandle.update(elapsedSec);
      }
      hallHandle?.setExitDoorOpenProgress(rs.doorOpenProgress);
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
          activeRoomHandle.setExitDoorVisible(false);
        }
      }
    }

    // Unload exited ROOM_X as soon as its door closes in GRAND_HALL
    if (closingExitingActId && activeRoomHandle?.actId === closingExitingActId) {
      if (rig.getDoorOpenProgress(closingExitingActId) <= 0.02) {
        unloadRoom(closingExitingActId);
        closingExitingActId = null;
      }
    }

    if (hallHandle) {
      const showHall = !grandHallHibernated;
      hallHandle.group.visible = showHall;
      hallHandle.interiorLightsGroup.visible = showHall;
      hallHandle.setInteriorExitDoorVisible(showHall);
      hallHandle.setStencilMasked(false);
      hallHandle.setPlanarReflectionActive(showHall && qualityTier !== 'performance' && !reverseExitRequested);
      if (showHall) {
        installHallColliders(hallHandle);
        hallHandle.syncDoorBlockers(physics);
        hallHandle.update(elapsedSec);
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

    const activeZoneKey: SpatialStreamZone = activeRoomId ?? 'GRAND_HALL';
    const activeDoorBake = activeRoomHandle ? rig.getDoorOpenProgress(activeRoomHandle.actId) : rs.doorOpenProgress;
    enforceSingleShadowCaster(activeZoneKey, activeDoorBake);
    void cam;
  }

  async function initForZone(initialZone: 'gate' | 'courtyard'): Promise<void> {
    lastInsideMansion = initialZone === 'courtyard';
    if (initialZone === 'courtyard') {
      await prewarmGrandHall();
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
      await prewarmExterior();
      enforceSingleShadowCaster('EXTERIOR_ESTATE', 0);
    }
  }

  function resize(width: number, height: number, dpr: number): void {
    viewportW = width;
    viewportH = height;
    appliedDpr = dpr;
    hallHandle?.resizePlanarReflection(width, height, dpr);
  }

  function getSnapshot(): ZoneStreamSnapshot {
    const activeStreamZone: SpatialStreamZone = activeRoomId
      ? activeRoomId
      : lastInsideMansion && hallHandle
        ? 'GRAND_HALL'
        : 'EXTERIOR_ESTATE';
    return {
      activeStreamZone,
      exteriorLoaded: exteriorHandle !== null,
      grandHallLoaded: hallHandle !== null,
      grandHallVisible: Boolean(hallHandle?.group.visible),
      activeRoomId,
      loadedRoomIds: activeRoomHandle ? [activeRoomHandle.roomId] : [],
      activeShadowCasters: countActiveShadowCasters(),
      portalZ: exteriorHandle?.portalZ ?? cachedPortalZ,
      groundForecourtY: exteriorHandle?.groundForecourtY ?? cachedForecourtY,
      glbSizeMeters: exteriorHandle?.glbSizeMeters ?? cachedGlbSize,
    };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    unloadRoom();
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
