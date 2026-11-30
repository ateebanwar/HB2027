import type * as THREE from 'three';
import type { WingDoorAnchor } from '@core/contracts/three-stage';
import type { ThreeNamespace } from '../loader';

export interface DroneCameraRigState {
  readonly scrollProgress: number;
  readonly focusedActId: string | null;
  readonly doorEntryProgress: number;
  readonly activeDoorOpenProgress: number;
  readonly bankRad: number;
  readonly cameraX: number;
  readonly cameraY: number;
  readonly cameraZ: number;
}

export interface DroneRigUpdateInput {
  readonly dtSec: number;
  readonly elapsedSec: number;
  readonly parallaxX: number;
  readonly parallaxY: number;
  readonly baseFov: number;
  readonly reducedMotion: boolean;
}

export interface DroneCameraRigCallbacks {
  readonly onFocusedDoorChange?: (actId: string | null, titleUrdu: string | null) => void;
  readonly onWingDoorEnterCommit?: (actId: string) => void;
}

export interface DroneCameraRig {
  updateAspect(aspect: number): void;
  applyScrollDelta(deltaNormalized: number): void;
  focusDoor(anchor: WingDoorAnchor | null): void;
  reverseOutOfDoor(): void;
  resetToEntry(): void;
  setCallbacks(callbacks: DroneCameraRigCallbacks): void;
  getState(): DroneCameraRigState;
  update(camera: THREE.PerspectiveCamera, input: DroneRigUpdateInput): DroneCameraRigState;
}

const SCROLL_OMEGA = 5.2;
const DOOR_ENTRY_OMEGA = 6.0;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

/**
 * Cinema-grade scroll-scrubbed CatmullRomCurve3 drone camera controller with critically damped
 * momentum, aerodynamic banking, dynamic FOV breathing, tap-to-focus orbit, and door entry flight.
 */
export function createDroneCameraRig(
  three: ThreeNamespace,
  initialAspect: number
): DroneCameraRig {
  let targetScroll = 0;
  let currentScroll = 0;
  let scrollVel = 0;

  let focusedAnchor: WingDoorAnchor | null = null;
  let focusBlend = 0;
  let targetDoorEntry = 0;
  let doorEntryProgress = 0;
  let doorEntryVel = 0;
  let activeDoorOpenProgress = 0;
  let commitFired = false;

  let bankRad = 0;
  let fovBoost = 0;
  let endPointZ = initialAspect < 1 ? -11.0 : -16.8;
  let endPointY = initialAspect < 1 ? 2.1 : 2.25;

  let callbacks: DroneCameraRigCallbacks = {};

  const p0 = new three.Vector3(0, 2.35, -5.8);
  const p1 = new three.Vector3(-1.35, 2.05, -10.8);
  const p2 = new three.Vector3(1.15, 2.15, -14.6);
  const p3 = new three.Vector3(0, endPointY, endPointZ);
  const positionCurve = new three.CatmullRomCurve3([p0, p1, p2, p3]);

  const l0 = new three.Vector3(0, 1.15, -21.0);
  const l1 = new three.Vector3(-0.4, 1.0, -23.0);
  const l2 = new three.Vector3(0.3, 1.05, -24.5);
  const l3 = new three.Vector3(0, 1.05, -25.6);
  const lookAtCurve = new three.CatmullRomCurve3([l0, l1, l2, l3]);

  // Pre-allocated scratch vectors (0 heap allocations per frame)
  const posTmp = new three.Vector3();
  const lookTmp = new three.Vector3();
  const focusPosTmp = new three.Vector3();
  const focusLookTmp = new three.Vector3();
  const divePosTmp = new three.Vector3();
  const diveLookTmp = new three.Vector3();

  let prevSplineX = 0;
  let prevScrollSample = 0;
  let lastCamX = 0;
  let lastCamY = 2.35;
  let lastCamZ = -5.8;

  function rebuildEndPoints(aspect: number): void {
    const isNarrow = aspect < 1;
    const narrowFactor = isNarrow ? clamp(1 - aspect, 0, 1) : 0;
    endPointZ = isNarrow ? -10.6 - (1 - narrowFactor) * 3.0 : -16.8;
    endPointY = isNarrow ? 2.08 : 2.25;
    p3.set(0, endPointY, endPointZ);
    // Shift mid-waypoints slightly forward on narrow portrait viewports so spline stays monotonic
    if (isNarrow) {
      p1.set(-0.95, 2.15, -8.2);
      p2.set(0.85, 2.12, -9.6);
    } else {
      p1.set(-1.35, 2.05, -10.8);
      p2.set(1.15, 2.15, -14.6);
    }
    positionCurve.updateArcLengths();
  }

  rebuildEndPoints(initialAspect);

  function setCallbacks(next: DroneCameraRigCallbacks): void {
    callbacks = next;
  }

  function updateAspect(aspect: number): void {
    rebuildEndPoints(Math.max(0.35, aspect));
  }

  function focusDoor(anchor: WingDoorAnchor | null): void {
    const prevId = focusedAnchor?.actId ?? null;
    const nextId = anchor?.actId ?? null;
    if (prevId === nextId) {
      return;
    }
    focusedAnchor = anchor;
    targetDoorEntry = 0;
    doorEntryProgress = 0;
    doorEntryVel = 0;
    activeDoorOpenProgress = 0;
    commitFired = false;
    if (anchor === null) {
      focusBlend = 0;
    }
    callbacks.onFocusedDoorChange?.(anchor?.actId ?? null, anchor?.titleUrdu ?? null);
  }

  function applyScrollDelta(deltaNormalized: number): void {
    if (!Number.isFinite(deltaNormalized)) return;
    if (focusedAnchor !== null) {
      targetDoorEntry = clamp(targetDoorEntry + deltaNormalized, -0.18, 1.0);
      if (targetDoorEntry < -0.12 && doorEntryProgress < 0.04) {
        focusDoor(null);
      }
      return;
    }
    targetScroll = clamp01(targetScroll + deltaNormalized);
  }

  function reverseOutOfDoor(): void {
    targetDoorEntry = 0;
    doorEntryProgress = Math.min(doorEntryProgress, 0.85);
    doorEntryVel = -0.8;
    commitFired = false;
  }

  function resetToEntry(): void {
    targetScroll = 0;
    currentScroll = 0;
    scrollVel = 0;
    focusBlend = 0;
    targetDoorEntry = 0;
    doorEntryProgress = 0;
    doorEntryVel = 0;
    activeDoorOpenProgress = 0;
    commitFired = false;
    bankRad = 0;
    fovBoost = 0;
    if (focusedAnchor !== null) {
      focusedAnchor = null;
      callbacks.onFocusedDoorChange?.(null, null);
    }
    positionCurve.getPointAt(0, posTmp);
    prevSplineX = posTmp.x;
    prevScrollSample = 0;
    lastCamX = posTmp.x;
    lastCamY = posTmp.y;
    lastCamZ = posTmp.z;
  }

  function getState(): DroneCameraRigState {
    return {
      scrollProgress: Number(currentScroll.toFixed(4)),
      focusedActId: focusedAnchor?.actId ?? null,
      doorEntryProgress: Number(doorEntryProgress.toFixed(4)),
      activeDoorOpenProgress: Number(activeDoorOpenProgress.toFixed(4)),
      bankRad: Number(bankRad.toFixed(4)),
      cameraX: Number(lastCamX.toFixed(3)),
      cameraY: Number(lastCamY.toFixed(3)),
      cameraZ: Number(lastCamZ.toFixed(3)),
    };
  }

  function update(camera: THREE.PerspectiveCamera, input: DroneRigUpdateInput): DroneCameraRigState {
    const dt = Math.min(0.05, Math.max(0.001, input.dtSec));
    const substeps = dt > 0.022 ? 2 : 1;
    const h = dt / substeps;

    // 1. Step critically damped scroll momentum spring
    const kScroll = SCROLL_OMEGA * SCROLL_OMEGA;
    const cScroll = 2 * SCROLL_OMEGA;
    for (let i = 0; i < substeps; i += 1) {
      const a = -kScroll * (currentScroll - targetScroll) - cScroll * scrollVel;
      scrollVel += a * h;
      currentScroll = clamp01(currentScroll + scrollVel * h);
    }

    // 2. Evaluate base Catmull-Rom mansion cruise spline
    positionCurve.getPointAt(currentScroll, posTmp);
    lookAtCurve.getPointAt(currentScroll, lookTmp);

    const lateralVel = (posTmp.x - prevSplineX) / dt;
    prevSplineX = posTmp.x;
    const scrollSpeed = Math.abs(currentScroll - prevScrollSample) / dt;
    prevScrollSample = currentScroll;

    let targetBank = input.reducedMotion
      ? 0
      : clamp(-lateralVel * 0.042, -0.065, 0.065);
    let targetFovBoost = input.reducedMotion ? 0 : Math.min(scrollSpeed * 6.5, 5.5);

    // Subtle gyroscope micro-parallax when cruising open courtyard
    const focusAtten = 1 - focusBlend;
    const gyroWeight = focusAtten * 0.72;
    posTmp.x += input.parallaxX * gyroWeight;
    posTmp.y += input.parallaxY * 0.34 * gyroWeight;
    lookTmp.x += input.parallaxX * 0.45 * gyroWeight;
    lookTmp.y -= input.parallaxY * 0.24 * gyroWeight;

    if (!input.reducedMotion && focusedAnchor === null) {
      posTmp.y += Math.sin(input.elapsedSec * 0.65) * 0.032;
    }

    // 3. Tap-to-Focus Arc + Scroll-to-Enter Door Spline
    if (focusedAnchor !== null) {
      const blendRate = input.reducedMotion ? 16 : 6.2;
      focusBlend += (1 - focusBlend) * (1 - Math.exp(-dt * blendRate));

      const kDoor = DOOR_ENTRY_OMEGA * DOOR_ENTRY_OMEGA;
      const cDoor = 2 * DOOR_ENTRY_OMEGA;
      const clampedTargetEntry = clamp01(targetDoorEntry);
      for (let i = 0; i < substeps; i += 1) {
        const aD = -kDoor * (doorEntryProgress - clampedTargetEntry) - cDoor * doorEntryVel;
        doorEntryVel += aD * h;
        doorEntryProgress = clamp01(doorEntryProgress + doorEntryVel * h);
      }

      // Hero framing point in front of the focused wing door along its facing direction
      const [dx, dy, dz] = focusedAnchor.worldPosition;
      const [fx, fy, fz] = focusedAnchor.focusTarget;
      const invNorm = 1 / Math.max(0.001, Math.hypot(dx - fx, dz - fz));
      const inX = (dx - fx) * invNorm;
      const inZ = (dz - fz) * invNorm;

      focusPosTmp.set(fx, fy - 0.05, fz);
      focusLookTmp.set(dx, dy + 0.15, dz);

      // Door shutter opening (0 -> 0.55) + inward dive along door's inward normal (0.15 -> 1.0)
      activeDoorOpenProgress = smoothstep01(doorEntryProgress / 0.55);
      const diveT = smoothstep01((doorEntryProgress - 0.15) / 0.85);

      divePosTmp.set(dx + inX * 0.75, dy + 0.05, dz + inZ * 0.75);
      diveLookTmp.set(dx + inX * 5.8, dy + 0.1, dz + inZ * 5.8);

      focusPosTmp.lerp(divePosTmp, diveT);
      focusLookTmp.lerp(diveLookTmp, diveT);

      // Blend smoothly from spline vantage into focused / diving door vantage
      posTmp.lerp(focusPosTmp, focusBlend);
      lookTmp.lerp(focusLookTmp, focusBlend);

      targetBank += Math.sin(diveT * Math.PI) * (dx < 0 ? 0.042 : -0.042);
      targetFovBoost = Math.max(targetFovBoost, diveT * 7.0);

      if (targetDoorEntry >= 0.75 && doorEntryProgress >= 0.96 && !commitFired) {
        commitFired = true;
        callbacks.onWingDoorEnterCommit?.(focusedAnchor.actId);
      }
    } else {
      focusBlend = 0;
      targetDoorEntry = 0;
      doorEntryProgress = 0;
      activeDoorOpenProgress = 0;
    }

    bankRad += (targetBank - bankRad) * Math.min(1, dt * 8.0);
    fovBoost += (targetFovBoost - fovBoost) * Math.min(1, dt * 7.0);

    const nextFov = input.baseFov + fovBoost;
    if (Math.abs(camera.fov - nextFov) > 0.015) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }

    camera.zoom = 1;
    camera.position.copy(posTmp);
    camera.lookAt(lookTmp);
    camera.rotation.z += bankRad - input.parallaxX * 0.012 * focusAtten;
    camera.updateMatrixWorld();

    lastCamX = posTmp.x;
    lastCamY = posTmp.y;
    lastCamZ = posTmp.z;

    return getState();
  }

  return {
    updateAspect,
    applyScrollDelta,
    focusDoor,
    reverseOutOfDoor,
    resetToEntry,
    setCallbacks,
    getState,
    update,
  };
}
