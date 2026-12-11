import type * as THREE from 'three';
import type {
  AvatarCompanionState,
  PalaceAvatarAnchorSnapshot,
  SpatialStreamZone,
} from '@core/contracts/three-stage';
import { loadThreeLoaders, type ThreeNamespace } from '../loader';
import type { WalkableSurfacePhysics } from '../physics/WalkableSurfacePhysics';

export interface AvatarCompanionRig {
  readonly root: THREE.Group;
  readonly modelMountGroup: THREE.Group;
  readonly entranceCelebrationAnchor: THREE.Group;
  readonly ceilingBlastAnchor: THREE.Group;
  setState(state: AvatarCompanionState): void;
  getState(): AvatarCompanionState;
  getPosition(): readonly [number, number, number];
  getYawRad(): number;
  getAnchorSnapshot(): PalaceAvatarAnchorSnapshot;
  isPersistentInScene(scene: THREE.Scene): boolean;
  loadAvatarModel(url?: string, signal?: AbortSignal): Promise<boolean>;
  escortAlongWaypoints(
    waypoints: readonly (readonly [number, number, number])[],
    finalStandPos: readonly [number, number, number],
    userStandPos: readonly [number, number, number]
  ): void;
  syncForZone(zone: SpatialStreamZone): void;
  update(dtSec: number): void;
  dispose(): void;
}

const AVATAR_ESCORT_SPEED_MPS = 5.9;
const SIDE_OFFSET_METERS = 1.15;

function normalizeAngleDelta(fromRad: number, toRad: number): number {
  return Math.atan2(Math.sin(toRad - fromRad), Math.cos(toRad - fromRad));
}

/**
 * Persistent Cross-Zone 3D Avatar Companion Root:
 * - Mounted directly at persistent top-level THREE.Scene root (never inside exterior/hall/room groups)
 *   so ZoneStreamManager NEVER hides or disposes the avatar when streaming rooms or hibernating hall.
 * - Continuously grounded via WalkableSurfacePhysics of whichever zone is currently active.
 * - Pre-wired with `entranceCelebrationAnchor`, `ceilingBlastAnchor`, and 1.15m side-offset escorting.
 */
export function createAvatarCompanionRig(
  three: ThreeNamespace,
  physics: WalkableSurfacePhysics
): AvatarCompanionRig {
  const root = new three.Group();
  root.name = 'AvatarCompanionRoot';

  const modelMountGroup = new three.Group();
  modelMountGroup.name = 'AvatarModelMount';
  modelMountGroup.position.set(0, 0, -2.0);
  root.add(modelMountGroup);

  // Pre-aligned Grand Hall entrance foyer anchors for upcoming celebration, ghazal recital & burst effects
  const entranceCelebrationAnchor = new three.Group();
  entranceCelebrationAnchor.name = 'entranceCelebrationAnchor';
  entranceCelebrationAnchor.position.set(0, 0, -2.0);

  const ceilingBlastAnchor = new three.Group();
  ceilingBlastAnchor.name = 'ceilingBlastAnchor';
  ceilingBlastAnchor.position.set(0, 6.2, -0.4);

  root.add(entranceCelebrationAnchor, ceilingBlastAnchor);

  let state: AvatarCompanionState = 'hidden';
  let posX = 0;
  let posY = 0;
  let posZ = -2.0;
  let yawRad = 0;

  let escortPath: Array<readonly [number, number, number]> = [];
  let escortSegIdx = 0;
  let escortSegT = 0;
  let escortFaceTarget: readonly [number, number, number] = [0, 0, -2.0];
  let escortActive = false;
  let avatarLoadedScene: THREE.Group | null = null;

  function applyTransform(): void {
    modelMountGroup.visible = state !== 'hidden' && avatarLoadedScene !== null;
    modelMountGroup.position.set(posX, posY, posZ);
    modelMountGroup.rotation.set(0, yawRad, 0);
  }

  function setState(nextState: AvatarCompanionState): void {
    state = nextState;
    if (nextState !== 'escorting') {
      escortActive = false;
    }
    if (nextState === 'entrance_welcome' || nextState === 'kneeling_rose' || nextState === 'reciting_ghazal') {
      posX = entranceCelebrationAnchor.position.x;
      posY = entranceCelebrationAnchor.position.y;
      posZ = entranceCelebrationAnchor.position.z;
      yawRad = 0;
    }
    applyTransform();
  }

  function computeSideOffsetPosition(
    finalStandPos: readonly [number, number, number],
    userStandPos: readonly [number, number, number]
  ): readonly [number, number, number] {
    const [fx, fy, fz] = finalStandPos;
    const [ux, , uz] = userStandPos;
    const dx = fx - ux;
    const dz = fz - uz;
    const len = Math.hypot(dx, dz);
    const fwdX = len > 0.05 ? dx / len : 0;
    const fwdZ = len > 0.05 ? dz / len : -1;
    // Perpendicular lateral vector to keep camera-to-target sightline 100% clear
    const rightX = -fwdZ;
    const rightZ = fwdX;

    const rightCandX = fx + rightX * SIDE_OFFSET_METERS;
    const rightCandZ = fz + rightZ * SIDE_OFFSET_METERS;
    const rightY = physics.sampleGroundY(rightCandX, fy, rightCandZ);
    if (rightY !== null && Math.abs(rightY - fy) <= 0.75) {
      return [rightCandX, rightY, rightCandZ];
    }

    const leftCandX = fx - rightX * SIDE_OFFSET_METERS;
    const leftCandZ = fz - rightZ * SIDE_OFFSET_METERS;
    const leftY = physics.sampleGroundY(leftCandX, fy, leftCandZ);
    if (leftY !== null && Math.abs(leftY - fy) <= 0.75) {
      return [leftCandX, leftY, leftCandZ];
    }

    return [rightCandX, fy, rightCandZ];
  }

  function escortAlongWaypoints(
    waypoints: readonly (readonly [number, number, number])[],
    finalStandPos: readonly [number, number, number],
    userStandPos: readonly [number, number, number]
  ): void {
    const offsetFinal = computeSideOffsetPosition(finalStandPos, userStandPos);
    const pts: Array<readonly [number, number, number]> = [[posX, posY, posZ]];
    for (const wp of waypoints) {
      const last = pts[pts.length - 1]!;
      if (Math.hypot(wp[0] - last[0], wp[1] - last[1], wp[2] - last[2]) > 0.25) {
        pts.push(wp);
      }
    }
    const last = pts[pts.length - 1]!;
    if (Math.hypot(offsetFinal[0] - last[0], offsetFinal[1] - last[1], offsetFinal[2] - last[2]) > 0.2) {
      pts.push(offsetFinal);
    }

    if (pts.length <= 1) {
      posX = offsetFinal[0];
      posY = offsetFinal[1];
      posZ = offsetFinal[2];
      escortActive = false;
      state = 'idle_beside';
      applyTransform();
      return;
    }

    escortPath = pts;
    escortSegIdx = 0;
    escortSegT = 0;
    escortFaceTarget = userStandPos;
    escortActive = true;
    state = 'escorting';
    applyTransform();
  }

  function syncForZone(zone: SpatialStreamZone): void {
    if (zone === 'EXTERIOR_ESTATE') {
      if (state !== 'hidden') {
        setState('hidden');
      }
      return;
    }
    if (state === 'hidden') {
      setState('entrance_welcome');
    }
  }

  async function loadAvatarModel(url = '/models/avatar.glb', signal?: AbortSignal): Promise<boolean> {
    if (avatarLoadedScene) return true;
    const { GLTFLoader, DRACOLoader } = await loadThreeLoaders({ signal });
    const loader = new GLTFLoader();
    let draco: InstanceType<typeof DRACOLoader> | null = null;
    try {
      draco = new DRACOLoader();
      draco.setDecoderPath('/decoders/draco/');
      loader.setDRACOLoader(draco);
    } catch {
      draco = null;
    }
    try {
      const gltf = await loader.loadAsync(url);
      if (signal?.aborted) return false;
      avatarLoadedScene = gltf.scene;
      modelMountGroup.add(avatarLoadedScene);
      applyTransform();
      return true;
    } finally {
      draco?.dispose();
    }
  }

  function update(dtSec: number): void {
    const dt = Math.max(0.001, Math.min(0.05, dtSec));
    if (state === 'hidden') {
      return;
    }

    if (escortActive && escortSegIdx < escortPath.length - 1) {
      let stepRem = AVATAR_ESCORT_SPEED_MPS * dt;
      while (stepRem > 0 && escortSegIdx < escortPath.length - 1) {
        const a = escortPath[escortSegIdx]!;
        const b = escortPath[escortSegIdx + 1]!;
        const segLen = Math.max(0.001, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
        const distLeft = segLen * (1 - escortSegT);
        if (stepRem >= distLeft) {
          stepRem -= distLeft;
          escortSegIdx += 1;
          escortSegT = 0;
        } else {
          escortSegT += stepRem / segLen;
          stepRem = 0;
        }
      }

      if (escortSegIdx >= escortPath.length - 1) {
        const dest = escortPath[escortPath.length - 1]!;
        posX = dest[0];
        posY = dest[1];
        posZ = dest[2];
        escortActive = false;
        state = 'idle_beside';
      } else {
        const a = escortPath[escortSegIdx]!;
        const b = escortPath[escortSegIdx + 1]!;
        posX = a[0] + (b[0] - a[0]) * escortSegT;
        posY = a[1] + (b[1] - a[1]) * escortSegT;
        posZ = a[2] + (b[2] - a[2]) * escortSegT;
        const dirX = b[0] - a[0];
        const dirZ = b[2] - a[2];
        if (Math.hypot(dirX, dirZ) > 0.02) {
          const desiredYaw = Math.atan2(dirX, dirZ);
          yawRad += normalizeAngleDelta(yawRad, desiredYaw) * (1 - Math.exp(-dt * 12));
        }
      }
    } else if (state === 'idle_beside') {
      const lookX = escortFaceTarget[0] - posX;
      const lookZ = escortFaceTarget[2] - posZ;
      if (Math.hypot(lookX, lookZ) > 0.05) {
        const desiredYaw = Math.atan2(lookX, lookZ);
        yawRad += normalizeAngleDelta(yawRad, desiredYaw) * (1 - Math.exp(-dt * 8));
      }
    }

    // Continuous active-zone floor & staircase raycast grounding
    const groundedY = physics.sampleGroundY(posX, posY, posZ);
    if (groundedY !== null && Math.abs(groundedY - posY) <= 1.25) {
      posY += (groundedY - posY) * (1 - Math.exp(-dt * 14));
    }

    applyTransform();
  }

  function dispose(): void {
    escortPath = [];
    escortActive = false;
    avatarLoadedScene = null;
    root.clear();
  }

  return {
    root,
    modelMountGroup,
    entranceCelebrationAnchor,
    ceilingBlastAnchor,
    setState,
    getState: () => state,
    getPosition: () => [Number(posX.toFixed(3)), Number(posY.toFixed(3)), Number(posZ.toFixed(3))],
    getYawRad: () => Number(yawRad.toFixed(4)),
    getAnchorSnapshot(): PalaceAvatarAnchorSnapshot {
      return {
        entranceGreetingPosition: [
          entranceCelebrationAnchor.position.x,
          entranceCelebrationAnchor.position.y,
          entranceCelebrationAnchor.position.z,
        ],
        entranceCelebrationPosition: [
          entranceCelebrationAnchor.position.x,
          entranceCelebrationAnchor.position.y,
          entranceCelebrationAnchor.position.z,
        ],
        companionGuidePosition: [Number(posX.toFixed(3)), Number(posY.toFixed(3)), Number(posZ.toFixed(3))],
        companionGuideYawRad: Number(yawRad.toFixed(4)),
        ceilingBlastEmitterPosition: [
          ceilingBlastAnchor.position.x,
          ceilingBlastAnchor.position.y,
          ceilingBlastAnchor.position.z,
        ],
      };
    },
    isPersistentInScene: (scene: THREE.Scene) => root.parent === scene,
    loadAvatarModel,
    escortAlongWaypoints,
    syncForZone,
    update,
    dispose,
  };
}
