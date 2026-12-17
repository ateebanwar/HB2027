import type * as THREE from 'three';
import type { PalaceFloorLevel } from '@core/contracts/three-stage';
import type { WalkableSurfacePhysics } from '../physics/WalkableSurfacePhysics';
import type { MansionHallDoorSpec, MansionHallHandle } from '../scenes/mansion-hall-builder';
import {
  computeHallDoorAnchors,
  clampWorldPointToRoomBounds,
  type RoomWalkBoundsSpec,
} from '../scenes/mansion-layout';
import type { ThreeNamespace } from '../loader';
import type { TapToWalkNavigator } from '../navigation/TapToWalkNavigator';

export interface MansionTourRigCallbacks {
  readonly onFocusedDoorChange?: (actId: string | null, titleUrdu: string | null) => void;
  readonly onWingDoorEnterCommit?: (actId: string) => void;
  readonly onDoorOpenRequest?: (actId: string, opening: boolean) => void;
  readonly onExitGateOpenRequest?: () => void;
  readonly onEntranceCelebration?: () => void;
  readonly onWallTargetArrival?: (targetId: string) => void;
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
  readonly autoWalking: boolean;
  readonly autoWalkTargetId: string | null;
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
  setNavigator(navigator: TapToWalkNavigator | null): void;
  setCallbacks(callbacks: MansionTourRigCallbacks): void;
  setActiveRoomBounds(bounds: RoomWalkBoundsSpec | null, allowExitCrossing: boolean): void;
  applyScrollDelta(deltaNormalized: number): void;
  applyHorizontalDelta(deltaNormalized: number): void;
  applyFppLookDelta(deltaYawRad: number, deltaPitchRad: number): void;
  setLookPitchTarget(pitchRad: number): void;
  setLookTarget(yawRad: number, pitchRad: number): void;
  openDoorIfClosed(actId: string, focusIt?: boolean): void;
  tapExteriorGate(): boolean;
  toggleExteriorGate(): boolean;
  openInteriorExitGate(): void;
  closeExteriorGate(): void;
  closeMainGateAfterThreshold(): void;
  walkToWingDoor(actId: string): boolean;
  walkIntoRoom(actId: string): boolean;
  walkOutOfRoom(actId: string): boolean;
  walkToWallTarget(targetId: string, dims?: { readonly outerWidth?: number; readonly outerHeight?: number }): boolean;
  walkToExteriorGate(): boolean;
  walkOutOfExteriorGate(): boolean;
  cancelAutoWalk(): void;
  focusDoor(anchor: MansionHallDoorSpec | null): void;
  closeWingDoor(actId: string): void;
  getDoorOpenProgress(actId: string): number;
  forceInsideCourtyard(): void;
  resetToExterior(): void;
  getState(): MansionTourRigState;
  update(camera: THREE.PerspectiveCamera, input: MansionTourRigUpdateInput): MansionTourRigState;
}

const EYE_HEIGHT = 1.72;
const BALCONY_THRESHOLD_Y = 2.75;
const BALCONY_DECK_Y = 3.85;
const MIN_PITCH_RAD = (-80 * Math.PI) / 180;
const MAX_PITCH_RAD = (82 * Math.PI) / 180;
const WALK_VELOCITY_GAIN = 26.0;
const WALK_DAMPING_LAMBDA = 6.8;
const MAX_WALK_SPEED_MPS = 16.5;
const MAIN_DOOR_OPEN_DURATION_SEC = 1.75;
const MAIN_DOOR_CLOSE_DURATION_SEC = 1.65;
const INTERIOR_DOOR_DURATION_SEC = 1.50;

function computeWeightedMainDoorCurve(linearT: number, opening: boolean): number {
  const t = clamp01(linearT);
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (!opening) {
    return t * t * (3 - 2 * t);
  }
  // 0..180ms latch unseat (0 -> 0.04 rad), then 180..1750ms stately weighted inward swing
  const latchEndT = 0.18 / MAIN_DOOR_OPEN_DURATION_SEC;
  const latchNorm = 0.04 / 1.46;
  if (t <= latchEndT) {
    const u = t / latchEndT;
    return latchNorm * (u * u * (3 - 2 * u));
  }
  const u = (t - latchEndT) / (1 - latchEndT);
  const cubic = u * u * (3 - 2 * u);
  const easeOutQuad = 1 - (1 - u) * (1 - u);
  return latchNorm + (1 - latchNorm) * (cubic * 0.65 + easeOutQuad * 0.35);
}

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
  let gateDoorLinearT = 0;
  let gateDoorFromT = 0;
  let gateDoorToT = 0;
  let gateDoorStartMs: number | null = null;
  let gateDoorOpenProgress = 0;
  let entryProgress = 0;
  let insideMansion = false;
  let pendingOutdoorGateAutoClose = false;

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

  // Unrestricted 360-deg horizontal yaw + dead-level 0-rad default horizon pitch
  let targetYaw = 0;
  let smoothYaw = 0;
  let targetPitch = 0;
  let smoothPitch = 0;
  let lastBaseFov = 64;
  let lastAspect = 1.6;

  let floorLevel: PalaceFloorLevel = 'exterior';
  let onStaircase = false;
  let stairProgress = 0;

  // Flush interior doors (target 0|1 and animated linear progress 0..1)
  let hallHandle: MansionHallHandle | null = null;
  let navigator: TapToWalkNavigator | null = null;
  let doorAnchors: readonly MansionHallDoorSpec[] = computeHallDoorAnchors(0);
  let activeRoomBounds: RoomWalkBoundsSpec | null = null;
  let allowRoomExitCrossing = false;
  let focusedDoor: MansionHallDoorSpec | null = null;
  const doorTargetMap = new Map<string, number>();
  const doorAnimTMap = new Map<string, number>();
  const doorAnimStartMap = new Map<string, { readonly fromT: number; readonly toT: number; readonly startMs: number }>();
  const openDoorMap = new Map<string, number>();
  for (const a of doorAnchors) {
    doorTargetMap.set(a.actId, 0);
    doorAnimTMap.set(a.actId, 0);
    openDoorMap.set(a.actId, 0);
  }

  let callbacks: MansionTourRigCallbacks = {};
  let lastReportedApproach = -1;
  let lastReportedGateOpen = false;
  let lastReportedEntry = -1;
  let lastReportedInside = false;
  let celebrationFiredThisVisit = false;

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
    doorTargetMap.clear();
    doorAnimTMap.clear();
    doorAnimStartMap.clear();
    openDoorMap.clear();
    for (const a of anchors) {
      doorTargetMap.set(a.actId, 0);
      doorAnimTMap.set(a.actId, 0);
      openDoorMap.set(a.actId, 0);
    }
  }

  function setHallHandle(hall: MansionHallHandle | null): void {
    hallHandle = hall;
  }

  function setNavigator(nextNavigator: TapToWalkNavigator | null): void {
    navigator = nextNavigator;
  }

  function setCallbacks(nextCallbacks: MansionTourRigCallbacks): void {
    callbacks = nextCallbacks;
  }

  function setActiveRoomBounds(bounds: RoomWalkBoundsSpec | null, allowExitCrossing: boolean): void {
    activeRoomBounds = bounds;
    allowRoomExitCrossing = allowExitCrossing;
    navigator?.setActiveRoomBounds(bounds, allowExitCrossing);
  }

  function cancelAutoWalk(): void {
    navigator?.cancel();
  }

  function openDoorIfClosed(actId: string, focusIt = true): void {
    const currentTarget = doorTargetMap.get(actId) ?? 0;
    if (currentTarget < 0.5) {
      const curT = doorAnimTMap.get(actId) ?? 0;
      doorTargetMap.set(actId, 1);
      doorAnimStartMap.set(actId, {
        fromT: curT,
        toT: 1,
        startMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
      });
      callbacks.onDoorOpenRequest?.(actId, true);
    }
    if (focusIt) {
      const anchor = doorAnchors.find((a) => a.actId === actId) ?? null;
      if (anchor) {
        focusedDoor = anchor;
        hallHandle?.setFocusedDoor(actId);
        callbacks.onFocusedDoorChange?.(anchor.actId, anchor.titleUrdu);
      }
    }
  }

  function closeWingDoor(actId: string): void {
    const currentTarget = doorTargetMap.get(actId) ?? 0;
    if (currentTarget > 0.5) {
      const curT = doorAnimTMap.get(actId) ?? 1;
      doorTargetMap.set(actId, 0);
      doorAnimStartMap.set(actId, {
        fromT: curT,
        toT: 0,
        startMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
      });
      callbacks.onDoorOpenRequest?.(actId, false);
    }
  }

  function getDoorOpenProgress(actId: string): number {
    return openDoorMap.get(actId) ?? 0;
  }

  function currentWalkStartState() {
    return {
      x: targetPosX,
      groundY: targetGroundY,
      z: targetPosZ,
      yaw: smoothYaw,
      pitch: smoothPitch,
      insideMansion,
      gateOpenedByTap,
    };
  }

  function walkToWingDoor(actId: string): boolean {
    if (!navigator) return false;
    hasUserWalked = true;
    walkVelocity = 0;
    callbacks.onDoorOpenRequest?.(actId, true);
    return navigator.startWalkToDoor(actId, currentWalkStartState());
  }

  function walkIntoRoom(actId: string): boolean {
    if (!navigator) return false;
    hasUserWalked = true;
    walkVelocity = 0;
    const anchor = doorAnchors.find((a) => a.actId === actId);
    const dist = anchor
      ? Math.hypot(anchor.worldPosition[0] - targetPosX, anchor.worldPosition[2] - targetPosZ)
      : Infinity;
    callbacks.onDoorOpenRequest?.(actId, true);
    if (dist <= 2.8) {
      openDoorIfClosed(actId, true);
    }
    return navigator.startWalkIntoRoom(actId, currentWalkStartState());
  }

  function walkOutOfRoom(actId: string): boolean {
    if (!navigator) return false;
    hasUserWalked = true;
    walkVelocity = 0;
    openDoorIfClosed(actId, false);
    return navigator.startWalkOutOfRoom(actId, currentWalkStartState());
  }

  function walkToWallTarget(
    targetId: string,
    dims?: { readonly outerWidth?: number; readonly outerHeight?: number }
  ): boolean {
    if (!navigator) return false;
    hasUserWalked = true;
    walkVelocity = 0;
    const spec = navigator.startWalkToWallTarget(targetId, currentWalkStartState(), {
      fovDeg: lastBaseFov,
      aspect: lastAspect,
      outerWidth: dims?.outerWidth,
      outerHeight: dims?.outerHeight,
    });
    if (!spec) return false;
    focusedDoor = null;
    callbacks.onFocusedDoorChange?.(null, spec.titleUrdu);
    return true;
  }

  function walkToExteriorGate(): boolean {
    if (!navigator || insideMansion) return false;
    hasUserWalked = true;
    walkVelocity = 0;
    return navigator.startWalkToExteriorGate(currentWalkStartState());
  }

  function walkOutOfExteriorGate(): boolean {
    if (!navigator) return false;
    hasUserWalked = true;
    walkVelocity = 0;
    if (!gateOpenedByTap) {
      openInteriorExitGate();
    }
    return navigator.startWalkOutOfExteriorGate(currentWalkStartState());
  }

  function applyScrollDelta(deltaNormalized: number): void {
    if (!Number.isFinite(deltaNormalized) || Math.abs(deltaNormalized) < 1e-5) {
      return;
    }
    cancelAutoWalk();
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
    cancelAutoWalk();
    targetYaw -= deltaNormalized * 1.25;
  }

  function applyFppLookDelta(deltaYawRad: number, deltaPitchRad: number): void {
    if (!Number.isFinite(deltaYawRad) || !Number.isFinite(deltaPitchRad)) return;
    if (Math.abs(deltaYawRad) > 0.014 || Math.abs(deltaPitchRad) > 0.014) {
      cancelAutoWalk();
    }
    targetYaw += deltaYawRad;
    targetPitch = clamp(targetPitch + deltaPitchRad, MIN_PITCH_RAD, MAX_PITCH_RAD);
  }

  function startMainDoorTransition(open: boolean): void {
    gateOpenedByTap = open;
    gateDoorFromT = gateDoorLinearT;
    gateDoorToT = open ? 1 : 0;
    gateDoorStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    emitExteriorPhase();
  }

  function tapExteriorGate(): boolean {
    if (insideMansion) return false;
    cancelAutoWalk();
    if (!gateOpenedByTap) {
      startMainDoorTransition(true);
    }
    return true;
  }

  function toggleExteriorGate(): boolean {
    if (insideMansion && (targetPosZ < portalZ - 3.5 || targetGroundY >= 0.85)) {
      return false;
    }
    cancelAutoWalk();
    startMainDoorTransition(!gateOpenedByTap);
    return true;
  }

  function openInteriorExitGate(): void {
    if (!insideMansion) return;
    if (!gateOpenedByTap) {
      startMainDoorTransition(true);
      callbacks.onExitGateOpenRequest?.();
    }
  }

  function closeExteriorGate(): void {
    if (gateOpenedByTap) {
      startMainDoorTransition(false);
    }
  }

  function closeMainGateAfterThreshold(): void {
    // Phase 25 Lock: Once tapped open, the main entrance double doors MUST stay open until explicitly closed.
  }

  function focusDoor(anchor: MansionHallDoorSpec | null): void {
    if (!anchor) {
      if (focusedDoor) {
        focusedDoor = null;
        hallHandle?.setFocusedDoor(null);
        callbacks.onFocusedDoorChange?.(null, null);
      }
      return;
    }
    const currentTarget = doorTargetMap.get(anchor.actId) ?? 0;
    const nextTarget = currentTarget > 0.5 ? 0 : 1;
    const curT = doorAnimTMap.get(anchor.actId) ?? 0;
    doorTargetMap.set(anchor.actId, nextTarget);
    doorAnimStartMap.set(anchor.actId, {
      fromT: curT,
      toT: nextTarget,
      startMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
    });
    callbacks.onDoorOpenRequest?.(anchor.actId, nextTarget > 0.5);
    focusedDoor = anchor;
    hallHandle?.setFocusedDoor(anchor.actId);
    callbacks.onFocusedDoorChange?.(anchor.actId, anchor.titleUrdu);
  }

  function forceInsideCourtyard(): void {
    cancelAutoWalk();
    walkVelocity = 0;
    approachProgress = 1;
    gateOpenedByTap = true;
    gateDoorLinearT = 1;
    gateDoorFromT = 1;
    gateDoorToT = 1;
    gateDoorStartMs = null;
    gateDoorOpenProgress = 1;
    entryProgress = 1;
    insideMansion = true;
    celebrationFiredThisVisit = true;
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
    targetPitch = 0;
    smoothPitch = 0;
    emitExteriorPhase();
  }

  function resetToExterior(): void {
    cancelAutoWalk();
    walkVelocity = 0;
    hasUserWalked = false;
    approachProgress = 0;
    gateOpenedByTap = false;
    gateDoorLinearT = 0;
    gateDoorFromT = 0;
    gateDoorToT = 0;
    gateDoorStartMs = null;
    gateDoorOpenProgress = 0;
    entryProgress = 0;
    insideMansion = false;
    celebrationFiredThisVisit = false;
    floorLevel = 'exterior';
    onStaircase = false;
    stairProgress = 0;
    focusedDoor = null;
    for (const a of doorAnchors) {
      doorTargetMap.set(a.actId, 0);
      doorAnimTMap.set(a.actId, 0);
      doorAnimStartMap.delete(a.actId);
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
    targetPitch = 0;
    smoothPitch = 0;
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
      autoWalking: navigator?.isActive() ?? false,
      autoWalkTargetId: navigator?.getTargetId() ?? null,
    };
  }

  function update(
    camera: THREE.PerspectiveCamera,
    input: MansionTourRigUpdateInput
  ): MansionTourRigState {
    const dt = clamp(input.dtSec, 0.001, 0.05);
    lastBaseFov = input.baseFov;
    lastAspect = input.aspect;

    const nextResponsiveSpawnZ = computeResponsiveSpawnZ(input.baseFov, input.aspect);
    if (!insideMansion && !hasUserWalked && !(navigator?.isActive()) && Math.abs(targetPosX) < 0.25 && Math.abs(walkVelocity) < 0.05) {
      spawnZ = nextResponsiveSpawnZ;
      targetPosZ = spawnZ;
      smoothPosZ = spawnZ;
    } else {
      spawnZ = nextResponsiveSpawnZ;
    }

    const walkStep = navigator?.isActive()
      ? navigator.step(dt, {
          onRequireDoorOpen: (actId) => {
            if (actId === '__main_gate__') {
              if (insideMansion) {
                openInteriorExitGate();
              } else if (!gateOpenedByTap) {
                startMainDoorTransition(true);
              }
            } else {
              openDoorIfClosed(actId, true);
            }
          },
          getDoorOpenProgress: (actId) =>
            actId === '__main_gate__' ? gateDoorOpenProgress : getDoorOpenProgress(actId),
        })
      : null;

    if (walkStep) {
      walkVelocity = 0;
      hasUserWalked = true;
      let wx = walkStep.x;
      let wz = walkStep.z;
      if (insideMansion && activeRoomBounds) {
        const allowExit =
          allowRoomExitCrossing ||
          walkStep.targetId === `exit:${activeRoomBounds.actId}` ||
          getDoorOpenProgress(activeRoomBounds.actId) >= 0.85;
        const [clampedX, clampedZ] = clampWorldPointToRoomBounds(activeRoomBounds, wx, wz, allowExit);
        if (Math.hypot(clampedX - wx, clampedZ - wz) > 0.05) {
          wx = clampedX;
          wz = clampedZ;
          navigator?.cancel();
        }
      }
      targetPosX = wx;
      targetGroundY = walkStep.groundY;
      targetPosY = walkStep.eyeY;
      targetPosZ = wz;
      smoothPosX = wx;
      smoothPosY = walkStep.eyeY;
      smoothPosZ = wz;
      targetYaw = walkStep.yaw;
      smoothYaw = walkStep.yaw;
      targetPitch = walkStep.pitch;
      smoothPitch = walkStep.pitch;
      const prevWalkInside = insideMansion;
      insideMansion = walkStep.insideMansion;
      if (prevWalkInside !== insideMansion) {
        if (!insideMansion) {
          celebrationFiredThisVisit = false;
          floorLevel = 'exterior';
          pendingOutdoorGateAutoClose = gateOpenedByTap;
        } else {
          pendingOutdoorGateAutoClose = false;
        }
        syncExteriorGateProximity();
        emitExteriorPhase();
      } else if (!insideMansion) {
        syncExteriorGateProximity();
        emitExteriorPhase();
      }

      if (walkStep.arrived) {
        if (walkStep.targetKind === 'door' && walkStep.targetActId) {
          openDoorIfClosed(walkStep.targetActId, true);
        } else {
          focusedDoor = null;
          hallHandle?.setFocusedDoor(null);
          callbacks.onFocusedDoorChange?.(null, null);
          if (walkStep.targetKind === 'gate') {
            if (!insideMansion && !gateOpenedByTap) {
              startMainDoorTransition(true);
            } else if (insideMansion && walkStep.targetId === 'entrance-exit') {
              targetYaw = Math.PI;
              smoothYaw = Math.PI;
              openInteriorExitGate();
            }
          } else if (
            walkStep.targetId &&
            (walkStep.targetKind === 'frame' || walkStep.targetKind === 'clock')
          ) {
            callbacks.onWallTargetArrival?.(walkStep.targetId);
          }
        }
      }
    } else {
      // Smooth camera orientation BEFORE computing gaze walking vector so steering feels immediate
      const rotLerp = input.reducedMotion ? 1 : 1 - Math.exp(-dt * 14.0);
      smoothYaw += (targetYaw - smoothYaw) * rotLerp;
      smoothPitch += (targetPitch - smoothPitch) * rotLerp;

      // Gaze-aligned free-roam movement along horizontal camera direction (-sin(yaw), 0, -cos(yaw))
      // Subdivided into <= 0.14m increments so fast scroll/touch cannot tunnel through solid room walls
      if (Math.abs(walkVelocity) > 0.01) {
        const stepDist = walkVelocity * dt;
        const forwardX = -Math.sin(smoothYaw);
        const forwardZ = -Math.cos(smoothYaw);
        const subSteps = Math.max(1, Math.ceil(Math.abs(stepDist) / 0.14));
        const subDx = (forwardX * stepDist) / subSteps;
        const subDz = (forwardZ * stepDist) / subSteps;

        let curXStep = targetPosX;
        let curZStep = targetPosZ;
        let curGStep = targetGroundY;
        let hitRoomBoundary = false;

        for (let si = 0; si < subSteps; si += 1) {
          const resolved = physics.resolveMove(
            curXStep,
            curGStep,
            curZStep,
            subDx,
            subDz,
            0.78,
            1.4
          );
          let rxStep = resolved.x;
          let rzStep = resolved.z;
          if (insideMansion && activeRoomBounds) {
            const allowExit =
              allowRoomExitCrossing ||
              getDoorOpenProgress(activeRoomBounds.actId) >= 0.85;
            const [cxStep, czStep] = clampWorldPointToRoomBounds(
              activeRoomBounds,
              rxStep,
              rzStep,
              allowExit
            );
            if (Math.hypot(cxStep - rxStep, czStep - rzStep) > 0.002) {
              hitRoomBoundary = true;
            }
            rxStep = cxStep;
            rzStep = czStep;
          }
          curXStep = rxStep;
          curZStep = rzStep;
          curGStep = resolved.groundY;
          if (resolved.blocked || hitRoomBoundary) break;
        }

        // Keep outdoor explorer inside estate garden boundaries while preserving smooth freedom
        const nextX = insideMansion ? curXStep : clamp(curXStep, -46.0, 46.0);
        const nextZ = insideMansion ? curZStep : clamp(curZStep, -23.5, 74.0);
        const stepMoved = Math.hypot(nextX - targetPosX, nextZ - targetPosZ);
        if (stepMoved > 0.0005) {
          cumulativeWalkDist += stepMoved;
          gaitBobAmp = Math.min(1, gaitBobAmp + (stepMoved / dt) * 0.08);
        }

        targetPosX = nextX;
        targetPosZ = nextZ;
        targetGroundY = curGStep;
        targetPosY = targetGroundY + EYE_HEIGHT;

        walkVelocity = hitRoomBoundary ? 0 : walkVelocity * Math.exp(-dt * WALK_DAMPING_LAMBDA);
        if (Math.abs(walkVelocity) < 0.02) {
          walkVelocity = 0;
        }
      } else {
        walkVelocity = 0;
      }
    }

    // Weighted monumental main doors (1.75s open / 1.65s close; 0.65s gentle glide in reduced-motion)
    const nowWallMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (gateDoorStartMs !== null) {
      const span = Math.abs(gateDoorToT - gateDoorFromT);
      const baseDurMs = (input.reducedMotion ? 650 : gateOpenedByTap ? MAIN_DOOR_OPEN_DURATION_SEC * 1000 : MAIN_DOOR_CLOSE_DURATION_SEC * 1000) * Math.max(0.05, span);
      const frac = clamp01((nowWallMs - gateDoorStartMs) / baseDurMs);
      gateDoorLinearT = gateDoorFromT + (gateDoorToT - gateDoorFromT) * frac;
      if (frac >= 1) {
        gateDoorLinearT = gateDoorToT;
        gateDoorStartMs = null;
      }
    }
    gateDoorOpenProgress = computeWeightedMainDoorCurve(gateDoorLinearT, gateOpenedByTap);

    const interiorBaseDurMs = input.reducedMotion ? 500 : INTERIOR_DOOR_DURATION_SEC * 1000;
    for (const anchor of doorAnchors) {
      const anim = doorAnimStartMap.get(anchor.actId);
      if (!anim) continue;
      const span = Math.abs(anim.toT - anim.fromT);
      const durMs = interiorBaseDurMs * Math.max(0.05, span);
      const frac = clamp01((nowWallMs - anim.startMs) / durMs);
      const nextT = anim.fromT + (anim.toT - anim.fromT) * frac;
      doorAnimTMap.set(anchor.actId, nextT);
      const eased = nextT * nextT * (3 - 2 * nextT);
      openDoorMap.set(anchor.actId, eased);
      hallHandle?.setDoorOpenProgress(anchor.actId, eased);
      if (frac >= 1) {
        doorAnimStartMap.delete(anchor.actId);
        doorAnimTMap.set(anchor.actId, anim.toT);
        openDoorMap.set(anchor.actId, anim.toT);
        hallHandle?.setDoorOpenProgress(anchor.actId, anim.toT);
      }
    }

    if (!insideMansion) {
      syncExteriorGateProximity();
      // Presence auto-close: once user walks >= 1.35m outside main gate onto stairs/garden, swing gate smoothly closed
      if (
        pendingOutdoorGateAutoClose &&
        gateOpenedByTap &&
        targetPosZ >= portalZ + 1.35 &&
        Math.abs(targetPosX) <= 4.5
      ) {
        pendingOutdoorGateAutoClose = false;
        closeExteriorGate();
      }
      // Enter enclosed vestibule seamlessly right inside threshold (camZ <= portalZ - 0.20m)
      if (
        gateOpenedByTap &&
        targetPosZ <= portalZ - 0.2 &&
        Math.abs(targetPosX) <= 2.35 &&
        targetGroundY >= -0.45
      ) {
        insideMansion = true;
        pendingOutdoorGateAutoClose = false;
        floorLevel = targetGroundY >= BALCONY_THRESHOLD_Y ? 'balcony' : 'ground';
        entryProgress = 1;
      }
      emitExteriorPhase();
    } else {
      stairProgress = clamp01(targetGroundY / BALCONY_DECK_Y);
      onStaircase = targetGroundY > 0.14 && targetGroundY < BALCONY_DECK_Y - 0.18;
      floorLevel = targetGroundY >= BALCONY_THRESHOLD_Y ? 'balcony' : 'ground';

      if (!celebrationFiredThisVisit && targetPosZ <= 0.15 && targetGroundY < 0.85) {
        celebrationFiredThisVisit = true;
        callbacks.onEntranceCelebration?.();
      }

      if (!gateOpenedByTap || gateDoorOpenProgress <= 0.35) {
        if (targetPosZ > portalZ - 0.12 && targetGroundY < 0.85 && Math.abs(targetPosX) < 2.6) {
          targetPosZ = portalZ - 0.12;
        }
      } else if (targetPosZ > portalZ + 0.18 && targetGroundY < 0.45) {
        insideMansion = false;
        hasUserWalked = true;
        celebrationFiredThisVisit = false;
        pendingOutdoorGateAutoClose = true;
        floorLevel = 'exterior';
        syncExteriorGateProximity();
        emitExteriorPhase();
      }
    }

    const posLerp = walkStep || input.reducedMotion ? 1 : 1 - Math.exp(-dt * 12.5);
    smoothPosX += (targetPosX - smoothPosX) * posLerp;
    smoothPosY += (targetPosY - smoothPosY) * posLerp;
    smoothPosZ += (targetPosZ - smoothPosZ) * posLerp;

    gaitBobAmp *= Math.exp(-dt * 6.5);
    const stepBobY = walkStep || input.reducedMotion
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
    setNavigator,
    setCallbacks,
    setActiveRoomBounds,
    applyScrollDelta,
    applyHorizontalDelta,
    applyFppLookDelta,
    setLookPitchTarget(pitchRad: number): void {
      targetPitch = clamp(pitchRad, MIN_PITCH_RAD, MAX_PITCH_RAD);
    },
    setLookTarget(yawRad: number, pitchRad: number): void {
      const yawDelta = Math.atan2(Math.sin(yawRad - targetYaw), Math.cos(yawRad - targetYaw));
      targetYaw += yawDelta;
      targetPitch = clamp(pitchRad, MIN_PITCH_RAD, MAX_PITCH_RAD);
    },
    openDoorIfClosed,
    tapExteriorGate,
    toggleExteriorGate,
    openInteriorExitGate,
    closeExteriorGate,
    closeMainGateAfterThreshold,
    walkToWingDoor,
    walkIntoRoom,
    walkOutOfRoom,
    walkToWallTarget,
    walkToExteriorGate,
    walkOutOfExteriorGate,
    cancelAutoWalk,
    focusDoor,
    closeWingDoor,
    getDoorOpenProgress,
    forceInsideCourtyard,
    resetToExterior,
    getState,
    update,
  };
}
