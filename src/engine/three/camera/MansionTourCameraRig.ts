import type * as THREE from 'three';
import type { PalaceFloorLevel } from '@core/contracts/three-stage';
import type { WalkableSurfacePhysics } from '../physics/WalkableSurfacePhysics';
import type { MansionHallDoorSpec, MansionHallHandle } from '../scenes/mansion-hall-builder';
import type { ThreeNamespace } from '../loader';

export interface MansionTourRigCallbacks {
  readonly onFocusedDoorChange?: (actId: string | null, titleUrdu: string | null) => void;
  readonly onWingDoorEnterCommit?: (actId: string) => void;
  readonly onExteriorPhaseChange?: (phase: {
    readonly approachProgress: number;
    readonly gateOpenedByTap: boolean;
    readonly entryProgress: number;
    readonly enteredMansion: boolean;
  }) => void;
}

export interface MansionTourRigState {
  readonly floorLevel: PalaceFloorLevel;
  readonly groundFloorY: number;
  readonly approachProgress: number;
  readonly gateOpenedByTap: boolean;
  readonly doorOpenProgress: number;
  readonly entryProgress: number;
  readonly insideMansion: boolean;
  readonly onStaircase: boolean;
  readonly stairProgress: number;
  readonly fppYawRad: number;
  readonly fppPitchRad: number;
  readonly focusedActId: string | null;
  readonly doorEntryProgress: number;
  readonly cameraX: number;
  readonly cameraY: number;
  readonly cameraZ: number;
}

export interface MansionTourRigUpdateInput {
  readonly dtSec: number;
  readonly elapsedSec: number;
  readonly parallaxX: number;
  readonly parallaxY: number;
  readonly baseFov: number;
  readonly aspect: number;
  readonly reducedMotion: boolean;
}

export interface MansionTourCameraRig {
  setPortalZ(z: number): void;
  setDoorAnchors(anchors: readonly MansionHallDoorSpec[]): void;
  setHallHandle(hall: MansionHallHandle | null): void;
  setCallbacks(callbacks: MansionTourRigCallbacks): void;
  applyScrollDelta(deltaNormalized: number): void;
  applyHorizontalDelta(deltaNormalized: number): void;
  applyFppLookDelta(deltaYawRad: number, deltaPitchRad: number): void;
  tapExteriorGate(): boolean;
  focusDoor(anchor: MansionHallDoorSpec | null): void;
  forceInsideCourtyard(): void;
  resetToExterior(): void;
  getState(): MansionTourRigState;
  update(camera: THREE.PerspectiveCamera, input: MansionTourRigUpdateInput): MansionTourRigState;
}

const EYE_HEIGHT = 1.65;
const BALCONY_THRESHOLD_Y = 2.75;
const BALCONY_DECK_Y = 3.85;
const MIN_PITCH_RAD = (-80 * Math.PI) / 180;
const MAX_PITCH_RAD = (82 * Math.PI) / 180;
const WALK_VELOCITY_GAIN = 26.0;
const WALK_DAMPING_LAMBDA = 6.8;
const MAX_WALK_SPEED_MPS = 16.5;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

/**
 * True Free-Roam First-Person Locomotion Controller (`FreeRoamFppController`):
 * - Unrestricted 360-deg horizontal yaw & -80..+82 deg pitch EVERYWHERE (outdoors & indoors)
 * - Gaze-aligned vector walking along `[-Math.sin(yaw), 0, -Math.cos(yaw)]` with zero rail locks
 * - Exponential velocity damping (`lambda = 6.8`), subtle +-0.016m human cadence, and
 *   raycasted step-climbing + capsule wall sliding across outdoor lawns, GLB steps, and stairs.
 */
export function createMansionTourCameraRig(
  three: ThreeNamespace,
  initialPortalZ = 2.88,
  physics: WalkableSurfacePhysics,
  forecourtFloorY = -2.84
): MansionTourCameraRig {
  let portalZ = initialPortalZ;
  let spawnZ = 52.0;

  let approachProgress = 0;
  let gateOpenedByTap = false;
  let gateDoorOpenProgress = 0;
  let entryProgress = 0;
  let insideMansion = false;

  // World-space target & smoothed physics coordinates (1 unit = 1 meter)
  let targetPosX = 0;
  let targetGroundY = forecourtFloorY;
  let targetPosY = forecourtFloorY + EYE_HEIGHT;
  let targetPosZ = spawnZ;

  let smoothPosX = 0;
  let smoothPosY = forecourtFloorY + EYE_HEIGHT;
  let smoothPosZ = spawnZ;

  // Gaze-aligned forward/backward momentum (m/s)
  let walkVelocity = 0;
  let hasUserWalked = false;
  let cumulativeWalkDist = 0;
  let gaitBobAmp = 0;

  // Unrestricted 360-deg horizontal yaw + deep vertical pitch everywhere
  let targetYaw = 0;
  let smoothYaw = 0;
  let targetPitch = 0.06;
  let smoothPitch = 0.06;

  let floorLevel: PalaceFloorLevel = 'exterior';
  let onStaircase = false;
  let stairProgress = 0;

  // Flush interior doors
  let hallHandle: MansionHallHandle | null = null;
  let doorAnchors: readonly MansionHallDoorSpec[] = [];
  let focusedDoor: MansionHallDoorSpec | null = null;
  const openDoorMap = new Map<string, number>();

  let callbacks: MansionTourRigCallbacks = {};
  let lastReportedApproach = -1;
  let lastReportedGateOpen = false;
  let lastReportedEntry = -1;
  let lastReportedInside = false;

  const lookTargetTmp = new three.Vector3();

  function emitExteriorPhase(): void {
    const roundedApp = Number(approachProgress.toFixed(3));
    const roundedEnt = Number(entryProgress.toFixed(3));
    if (
      Math.abs(roundedApp - lastReportedApproach) > 0.015 ||
      gateOpenedByTap !== lastReportedGateOpen ||
      Math.abs(roundedEnt - lastReportedEntry) > 0.015 ||
      insideMansion !== lastReportedInside
    ) {
      lastReportedApproach = roundedApp;
      lastReportedGateOpen = gateOpenedByTap;
      lastReportedEntry = roundedEnt;
      lastReportedInside = insideMansion;
      callbacks.onExteriorPhaseChange?.({
        approachProgress: roundedApp,
        gateOpenedByTap,
        entryProgress: roundedEnt,
        enteredMansion: insideMansion,
      });
    }
  }

  function computeResponsiveSpawnZ(baseFov: number, aspect: number): number {
    const safeAspect = Math.max(0.35, aspect);
    const halfVRad = three.MathUtils.degToRad(baseFov * 0.5);
    const distNeeded = 21.8 / Math.max(0.24, Math.tan(halfVRad) * safeAspect);
    return clamp(distNeeded + portalZ * 0.5, 34.0, 58.0);
  }

  function syncExteriorGateProximity(): void {
    const distToDoor = Math.hypot(targetPosX, targetPosZ - portalZ);
    // approachProgress >= 0.88 corresponds directly to distance < 4.5m outside the front doorway
    if (distToDoor < 4.5 && targetPosZ >= portalZ - 0.35) {
      approachProgress = clamp(1 - (distToDoor / 4.5) * 0.11, 0.89, 1);
    } else {
      const farRatio = clamp01(1 - Math.max(0, distToDoor - 4.5) / Math.max(1, spawnZ - 4.5));
      approachProgress = Number((farRatio * 0.87).toFixed(4));
    }

    if (!gateOpenedByTap) {
      entryProgress = 0;
    } else {
      const spanStart = portalZ + 1.4;
      const spanEnd = portalZ - 1.4;
      entryProgress = clamp01((spanStart - targetPosZ) / Math.max(0.4, spanStart - spanEnd));
    }
  }

  function setPortalZ(z: number): void {
    portalZ = z;
  }

  function setDoorAnchors(anchors: readonly MansionHallDoorSpec[]): void {
    doorAnchors = anchors;
    openDoorMap.clear();
    for (const a of anchors) {
      openDoorMap.set(a.actId, 0);
    }
  }

  function setHallHandle(hall: MansionHallHandle | null): void {
    hallHandle = hall;
  }

  function setCallbacks(nextCallbacks: MansionTourRigCallbacks): void {
    callbacks = nextCallbacks;
  }

  function applyScrollDelta(deltaNormalized: number): void {
    if (!Number.isFinite(deltaNormalized) || Math.abs(deltaNormalized) < 1e-5) {
      return;
    }
    hasUserWalked = true;
    walkVelocity = clamp(
      walkVelocity + deltaNormalized * WALK_VELOCITY_GAIN,
      -MAX_WALK_SPEED_MPS,
      MAX_WALK_SPEED_MPS
    );
  }

  function applyHorizontalDelta(deltaNormalized: number): void {
    if (!Number.isFinite(deltaNormalized) || Math.abs(deltaNormalized) < 1e-5) {
      return;
    }
    targetYaw -= deltaNormalized * 1.25;
  }

  function applyFppLookDelta(deltaYawRad: number, deltaPitchRad: number): void {
    if (!Number.isFinite(deltaYawRad) || !Number.isFinite(deltaPitchRad)) return;
    targetYaw += deltaYawRad;
    targetPitch = clamp(targetPitch + deltaPitchRad, MIN_PITCH_RAD, MAX_PITCH_RAD);
  }

  function tapExteriorGate(): boolean {
    if (insideMansion) return false;
    if (!gateOpenedByTap) {
      gateOpenedByTap = true;
      emitExteriorPhase();
    }
    return true;
  }

  function focusDoor(anchor: MansionHallDoorSpec | null): void {
    if (!anchor) {
      if (focusedDoor) {
        focusedDoor = null;
        callbacks.onFocusedDoorChange?.(null, null);
      }
      return;
    }
    const currentOpen = openDoorMap.get(anchor.actId) ?? 0;
    const nextOpen = currentOpen > 0.5 ? 0 : 1;
    openDoorMap.set(anchor.actId, nextOpen);
    hallHandle?.setDoorOpenProgress(anchor.actId, nextOpen);
    focusedDoor = anchor;
    callbacks.onFocusedDoorChange?.(anchor.actId, anchor.titleUrdu);
  }

  function forceInsideCourtyard(): void {
    walkVelocity = 0;
    approachProgress = 1;
    gateOpenedByTap = true;
    gateDoorOpenProgress = 1;
    entryProgress = 1;
    insideMansion = true;
    floorLevel = 'ground';
    onStaircase = false;
    stairProgress = 0;

    targetPosX = 0;
    targetPosZ = portalZ - 3.6;
    const sampled = physics.sampleGroundY(targetPosX, 0, targetPosZ);
    targetGroundY = sampled ?? 0;
    targetPosY = targetGroundY + EYE_HEIGHT;
    smoothPosX = targetPosX;
    smoothPosY = targetPosY;
    smoothPosZ = targetPosZ;

    targetYaw = 0;
    smoothYaw = 0;
    targetPitch = 0.08;
    smoothPitch = 0.08;
    emitExteriorPhase();
  }

  function resetToExterior(): void {
    walkVelocity = 0;
    hasUserWalked = false;
    approachProgress = 0;
    gateOpenedByTap = false;
    gateDoorOpenProgress = 0;
    entryProgress = 0;
    insideMansion = false;
    floorLevel = 'exterior';
    onStaircase = false;
    stairProgress = 0;
    focusedDoor = null;
    for (const a of doorAnchors) {
      openDoorMap.set(a.actId, 0);
      hallHandle?.setDoorOpenProgress(a.actId, 0);
    }

    targetPosX = 0;
    targetPosZ = spawnZ;
    const sampled = physics.sampleGroundY(0, forecourtFloorY, spawnZ);
    targetGroundY = sampled ?? forecourtFloorY;
    targetPosY = targetGroundY + EYE_HEIGHT;
    smoothPosX = targetPosX;
    smoothPosY = targetPosY;
    smoothPosZ = targetPosZ;

    targetYaw = 0;
    smoothYaw = 0;
    targetPitch = 0.06;
    smoothPitch = 0.06;
    emitExteriorPhase();
  }

  function getState(): MansionTourRigState {
    return {
      floorLevel,
      groundFloorY: Number(targetGroundY.toFixed(3)),
      approachProgress: Number(approachProgress.toFixed(4)),
      gateOpenedByTap,
      doorOpenProgress: Number(gateDoorOpenProgress.toFixed(4)),
      entryProgress: Number(entryProgress.toFixed(4)),
      insideMansion,
      onStaircase,
      stairProgress: Number(stairProgress.toFixed(4)),
      fppYawRad: Number(smoothYaw.toFixed(4)),
      fppPitchRad: Number(smoothPitch.toFixed(4)),
      focusedActId: focusedDoor?.actId ?? null,
      doorEntryProgress: Number((focusedDoor ? openDoorMap.get(focusedDoor.actId) ?? 0 : 0).toFixed(4)),
      cameraX: Number(smoothPosX.toFixed(3)),
      cameraY: Number(smoothPosY.toFixed(3)),
      cameraZ: Number(smoothPosZ.toFixed(3)),
    };
  }

  function update(
    camera: THREE.PerspectiveCamera,
    input: MansionTourRigUpdateInput
  ): MansionTourRigState {
    const dt = clamp(input.dtSec, 0.001, 0.05);

    const nextResponsiveSpawnZ = computeResponsiveSpawnZ(input.baseFov, input.aspect);
    if (!insideMansion && !hasUserWalked && Math.abs(targetPosX) < 0.25 && Math.abs(walkVelocity) < 0.05) {
      spawnZ = nextResponsiveSpawnZ;
      targetPosZ = spawnZ;
      smoothPosZ = spawnZ;
    } else {
      spawnZ = nextResponsiveSpawnZ;
    }

    // Smooth camera orientation BEFORE computing gaze walking vector so steering feels immediate
    const rotLerp = input.reducedMotion ? 1 : 1 - Math.exp(-dt * 14.0);
    smoothYaw += (targetYaw - smoothYaw) * rotLerp;
    smoothPitch += (targetPitch - smoothPitch) * rotLerp;

    // Gaze-aligned free-roam movement along horizontal camera direction (-sin(yaw), 0, -cos(yaw))
    if (Math.abs(walkVelocity) > 0.01) {
      const stepDist = walkVelocity * dt;
      const forwardX = -Math.sin(smoothYaw);
      const forwardZ = -Math.cos(smoothYaw);

      const resolved = physics.resolveMove(
        targetPosX,
        targetGroundY,
        targetPosZ,
        forwardX * stepDist,
        forwardZ * stepDist,
        0.78,
        1.4
      );

      // Keep outdoor explorer inside estate garden boundaries while preserving smooth freedom
      const nextX = insideMansion ? resolved.x : clamp(resolved.x, -46.0, 46.0);
      const nextZ = insideMansion ? resolved.z : clamp(resolved.z, -23.5, 74.0);
      const stepMoved = Math.hypot(nextX - targetPosX, nextZ - targetPosZ);
      if (stepMoved > 0.0005) {
        cumulativeWalkDist += stepMoved;
        gaitBobAmp = Math.min(1, gaitBobAmp + (stepMoved / dt) * 0.08);
      }

      targetPosX = nextX;
      targetPosZ = nextZ;
      targetGroundY = resolved.groundY;
      targetPosY = targetGroundY + EYE_HEIGHT;

      walkVelocity *= Math.exp(-dt * WALK_DAMPING_LAMBDA);
      if (Math.abs(walkVelocity) < 0.02) {
        walkVelocity = 0;
      }
    } else {
      walkVelocity = 0;
    }

    if (!insideMansion) {
      const doorTarget = gateOpenedByTap ? 1 : 0;
      const doorRate = input.reducedMotion ? 1 : 1 - Math.exp(-dt * 4.8);
      gateDoorOpenProgress += (doorTarget - gateDoorOpenProgress) * doorRate;

      syncExteriorGateProximity();
      if (
        gateOpenedByTap &&
        targetPosZ <= portalZ - 1.35 &&
        Math.abs(targetPosX) <= 2.35 &&
        targetGroundY >= -0.45
      ) {
        insideMansion = true;
        floorLevel = targetGroundY >= BALCONY_THRESHOLD_Y ? 'balcony' : 'ground';
        entryProgress = 1;
      }
      emitExteriorPhase();
    } else {
      stairProgress = clamp01(targetGroundY / BALCONY_DECK_Y);
      onStaircase = targetGroundY > 0.14 && targetGroundY < BALCONY_DECK_Y - 0.18;
      floorLevel = targetGroundY >= BALCONY_THRESHOLD_Y ? 'balcony' : 'ground';

      if (targetPosZ > portalZ + 0.85 && targetGroundY < 0.45) {
        insideMansion = false;
        floorLevel = 'exterior';
        syncExteriorGateProximity();
        emitExteriorPhase();
      }
    }

    const posLerp = input.reducedMotion ? 1 : 1 - Math.exp(-dt * 12.5);
    smoothPosX += (targetPosX - smoothPosX) * posLerp;
    smoothPosY += (targetPosY - smoothPosY) * posLerp;
    smoothPosZ += (targetPosZ - smoothPosZ) * posLerp;

    gaitBobAmp *= Math.exp(-dt * 6.5);
    const stepBobY = input.reducedMotion
      ? 0
      : Math.sin(cumulativeWalkDist * 3.8) * 0.016 * gaitBobAmp;

    const microYaw = input.parallaxX * 0.02;
    const microPitch = -input.parallaxY * 0.015;
    const finalYaw = smoothYaw + microYaw;
    const finalPitch = clamp(smoothPitch + microPitch, MIN_PITCH_RAD, MAX_PITCH_RAD);

    const cosP = Math.cos(finalPitch);
    const lookX = -Math.sin(finalYaw) * cosP;
    const lookY = Math.sin(finalPitch);
    const lookZ = -Math.cos(finalYaw) * cosP;

    const finalY = smoothPosY + stepBobY;
    camera.fov = input.baseFov;
    camera.position.set(smoothPosX, finalY, smoothPosZ);
    lookTargetTmp.set(
      smoothPosX + lookX * 8.0,
      finalY + lookY * 8.0,
      smoothPosZ + lookZ * 8.0
    );
    camera.lookAt(lookTargetTmp);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    return getState();
  }

  return {
    setPortalZ,
    setDoorAnchors,
    setHallHandle,
    setCallbacks,
    applyScrollDelta,
    applyHorizontalDelta,
    applyFppLookDelta,
    tapExteriorGate,
    focusDoor,
    forceInsideCourtyard,
    resetToExterior,
    getState,
    update,
  };
}
