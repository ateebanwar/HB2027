import type * as THREE from 'three';
import type { WingDoorAnchor } from '@core/contracts/three-stage';
import type { ThreeNamespace } from '../loader';

export interface DroneCameraRigState {
  readonly scrollProgress: number;
  readonly fppYawRad: number;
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
  setDoorAnchors(anchors: readonly WingDoorAnchor[]): void;
  applyScrollDelta(deltaNormalized: number): void;
  applyHorizontalDelta(deltaNormalized: number): void;
  focusDoor(anchor: WingDoorAnchor | null): void;
  reverseOutOfDoor(): void;
  resetToEntry(): void;
  setCallbacks(callbacks: DroneCameraRigCallbacks): void;
  getState(): DroneCameraRigState;
  update(camera: THREE.PerspectiveCamera, input: DroneRigUpdateInput): DroneCameraRigState;
}

const FPP_EYE_Y = 1.66;
const FPP_GAZE_Y = 2.42;
const MAX_YAW_RAD = 0.92;
const YAW_SENSITIVITY = 1.25;
const SCROLL_OMEGA = 5.4;
const YAW_OMEGA = 6.2;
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
 * True First-Person Eye-Level (y = 1.66) 2-axis cinema camera controller with double-damped
 * vertical spline glide, smooth horizontal head-pan + strafe, and normal-aligned staggered door focus.
 */
export function createDroneCameraRig(
  three: ThreeNamespace,
  initialAspect: number
): DroneCameraRig {
  // Stage-1 spring states
  let targetScroll = 0;
  let midScroll = 0;
  let scrollVel = 0;
  // Stage-2 exponential silk output
  let currentScroll = 0;

  let targetYaw = 0;
  let midYaw = 0;
  let yawVel = 0;
  let currentYaw = 0;
  let idleSinceHorizSec = 0;

  let doorAnchors: readonly WingDoorAnchor[] = [];
  let focusedAnchor: WingDoorAnchor | null = null;
  let focusBlend = 0;
  let targetDoorEntry = 0;
  let doorEntryProgress = 0;
  let doorEntryVel = 0;
  let activeDoorOpenProgress = 0;
  let commitFired = false;
  let focusedHorizAccum = 0;
  let focusedSwitchCooldownSec = 0;

  let bankRad = 0;
  let fovBoost = 0;
  let endPointZ = initialAspect < 1 ? -24.8 : -26.2;

  let callbacks: DroneCameraRigCallbacks = {};

  // True FPP gallery cruise spline (y = 1.66 eye-level) weaving gently beside central hauz
  const p0 = new three.Vector3(0, FPP_EYE_Y, -5.5);
  const p1 = new three.Vector3(-1.95, FPP_EYE_Y, -12.4);
  const p2 = new three.Vector3(1.95, FPP_EYE_Y, -19.8);
  const p3 = new three.Vector3(0, FPP_EYE_Y, endPointZ);
  const positionCurve = new three.CatmullRomCurve3([p0, p1, p2, p3]);

  // Architectural FPP gaze spline gently above eye-level in foreground & framing full Act III arch ahead
  const l0 = new three.Vector3(0, FPP_GAZE_Y, -19.5);
  const l1 = new three.Vector3(-0.9, 2.2, -24.8);
  const l2 = new three.Vector3(0.8, 1.92, -30.2);
  const l3 = new three.Vector3(0, 1.25, -35.6);
  const lookAtCurve = new three.CatmullRomCurve3([l0, l1, l2, l3]);

  // Pre-allocated scratch vectors (0 heap allocations per frame)
  const posTmp = new three.Vector3();
  const lookTmp = new three.Vector3();
  const dirTmp = new three.Vector3();
  const focusPosTmp = new three.Vector3();
  const focusLookTmp = new three.Vector3();
  const divePosTmp = new three.Vector3();
  const diveLookTmp = new three.Vector3();
  const smoothPos = new three.Vector3(0, FPP_EYE_Y, -5.5);
  const smoothLook = new three.Vector3(0, FPP_GAZE_Y, -19.5);
  let hasSmoothSample = false;

  let prevSplineX = 0;
  let prevScrollSample = 0;
  let prevYawSample = 0;
  let lastCamX = 0;
  let lastCamY = FPP_EYE_Y;
  let lastCamZ = -5.5;

  function rebuildEndPoints(aspect: number): void {
    const isNarrow = aspect < 1;
    endPointZ = isNarrow ? -24.8 : -26.2;
    p3.set(0, FPP_EYE_Y, endPointZ);
    if (isNarrow) {
      p1.set(-1.55, FPP_EYE_Y, -12.2);
      p2.set(1.55, FPP_EYE_Y, -19.2);
    } else {
      p1.set(-1.95, FPP_EYE_Y, -12.4);
      p2.set(1.95, FPP_EYE_Y, -19.8);
    }
    positionCurve.updateArcLengths();
  }

  rebuildEndPoints(initialAspect);

  function setCallbacks(next: DroneCameraRigCallbacks): void {
    callbacks = next;
  }

  function setDoorAnchors(anchors: readonly WingDoorAnchor[]): void {
    doorAnchors = anchors;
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

    if (prevId !== null && anchor === null && focusedAnchor !== null) {
      // Glide back into central aisle smoothly aligned with the door depth instead of snapping to z=-5.5
      const span = Math.max(1, Math.abs(endPointZ - -5.5));
      const approxT = clamp01(((-5.5 - focusedAnchor.focusTarget[2]) / span) * 0.95);
      targetScroll = approxT;
      midScroll = approxT;
      currentScroll = approxT;
      scrollVel = 0;
    }

    focusedAnchor = anchor;
    targetDoorEntry = 0;
    doorEntryProgress = 0;
    doorEntryVel = 0;
    activeDoorOpenProgress = 0;
    commitFired = false;
    focusedHorizAccum = 0;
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

  function applyHorizontalDelta(deltaNormalized: number): void {
    if (!Number.isFinite(deltaNormalized)) return;
    if (focusedAnchor !== null) {
      focusedHorizAccum += deltaNormalized;
      if (
        doorAnchors.length > 1 &&
        focusedSwitchCooldownSec <= 0 &&
        Math.abs(focusedHorizAccum) >= 0.24
      ) {
        const currentIdx = doorAnchors.findIndex((a) => a.actId === focusedAnchor?.actId);
        if (currentIdx >= 0) {
          const step = focusedHorizAccum > 0 ? 1 : -1;
          const nextIdx = (currentIdx + step + doorAnchors.length) % doorAnchors.length;
          focusedHorizAccum = 0;
          focusedSwitchCooldownSec = 0.42;
          focusDoor(doorAnchors[nextIdx] ?? null);
        }
      }
      return;
    }

    idleSinceHorizSec = 0;
    targetYaw = clamp(targetYaw - deltaNormalized * YAW_SENSITIVITY, -MAX_YAW_RAD, MAX_YAW_RAD);
  }

  function reverseOutOfDoor(): void {
    targetDoorEntry = 0;
    doorEntryProgress = Math.min(doorEntryProgress, 0.85);
    doorEntryVel = -0.8;
    commitFired = false;
  }

  function resetToEntry(): void {
    targetScroll = 0;
    midScroll = 0;
    currentScroll = 0;
    scrollVel = 0;

    targetYaw = 0;
    midYaw = 0;
    currentYaw = 0;
    yawVel = 0;
    idleSinceHorizSec = 0;

    focusBlend = 0;
    targetDoorEntry = 0;
    doorEntryProgress = 0;
    doorEntryVel = 0;
    activeDoorOpenProgress = 0;
    commitFired = false;
    focusedHorizAccum = 0;
    focusedSwitchCooldownSec = 0;
    bankRad = 0;
    fovBoost = 0;

    if (focusedAnchor !== null) {
      focusedAnchor = null;
      callbacks.onFocusedDoorChange?.(null, null);
    }

    positionCurve.getPointAt(0, posTmp);
    lookAtCurve.getPointAt(0, lookTmp);
    smoothPos.copy(posTmp);
    smoothLook.copy(lookTmp);
    hasSmoothSample = true;

    prevSplineX = posTmp.x;
    prevScrollSample = 0;
    prevYawSample = 0;
    lastCamX = posTmp.x;
    lastCamY = posTmp.y;
    lastCamZ = posTmp.z;
  }

  function getState(): DroneCameraRigState {
    return {
      scrollProgress: Number(currentScroll.toFixed(4)),
      fppYawRad: Number(currentYaw.toFixed(4)),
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

    if (focusedSwitchCooldownSec > 0) {
      focusedSwitchCooldownSec = Math.max(0, focusedSwitchCooldownSec - dt);
    }

    // 1. Double-damped cinema scroll inertia (critical spring -> exponential silk)
    const kScroll = SCROLL_OMEGA * SCROLL_OMEGA;
    const cScroll = 2 * SCROLL_OMEGA;
    for (let i = 0; i < substeps; i += 1) {
      const a = -kScroll * (midScroll - targetScroll) - cScroll * scrollVel;
      scrollVel += a * h;
      midScroll = clamp01(midScroll + scrollVel * h);
    }
    const scrollSilk = input.reducedMotion ? 1 : 1 - Math.exp(-dt * 11.5);
    currentScroll = clamp01(currentScroll + (midScroll - currentScroll) * scrollSilk);

    // Subtle center re-alignment only after sustained cruising without recent horizontal pan
    idleSinceHorizSec += dt;
    if (idleSinceHorizSec > 2.8 && Math.abs(scrollVel) > 0.18 && focusedAnchor === null) {
      targetYaw *= Math.exp(-dt * 0.45);
    }

    const kYaw = YAW_OMEGA * YAW_OMEGA;
    const cYaw = 2 * YAW_OMEGA;
    for (let i = 0; i < substeps; i += 1) {
      const aY = -kYaw * (midYaw - targetYaw) - cYaw * yawVel;
      yawVel += aY * h;
      midYaw = clamp(midYaw + yawVel * h, -MAX_YAW_RAD, MAX_YAW_RAD);
    }
    const yawSilk = input.reducedMotion ? 1 : 1 - Math.exp(-dt * 12.0);
    currentYaw = clamp(currentYaw + (midYaw - currentYaw) * yawSilk, -MAX_YAW_RAD, MAX_YAW_RAD);

    // 2. Evaluate true FPP eye-level spline + horizontal yaw + lateral hallway strafe
    positionCurve.getPointAt(currentScroll, posTmp);
    lookAtCurve.getPointAt(currentScroll, lookTmp);

    const lateralVel = (posTmp.x - prevSplineX) / dt;
    prevSplineX = posTmp.x;
    const scrollSpeed = Math.abs(currentScroll - prevScrollSample) / dt;
    prevScrollSample = currentScroll;
    const yawVelSample = (currentYaw - prevYawSample) / dt;
    prevYawSample = currentYaw;

    let targetBank = input.reducedMotion
      ? 0
      : clamp(-lateralVel * 0.032 - yawVelSample * 0.048, -0.055, 0.055);
    let targetFovBoost = input.reducedMotion ? 0 : Math.min(scrollSpeed * 5.2, 4.5);

    const focusAtten = 1 - focusBlend;
    const strafeX = -Math.sin(currentYaw) * 0.85 * focusAtten;
    posTmp.x = clamp(posTmp.x + strafeX, -2.55, 2.55);

    // Apply horizontal FPP look yaw around +Y (positive = looking left -X, negative = right +X)
    dirTmp.subVectors(lookTmp, posTmp);
    const cosY = Math.cos(currentYaw);
    const sinY = Math.sin(currentYaw);
    const rotDirX = dirTmp.x * cosY + dirTmp.z * sinY;
    const rotDirZ = -dirTmp.x * sinY + dirTmp.z * cosY;
    lookTmp.set(posTmp.x + rotDirX, lookTmp.y, posTmp.z + rotDirZ);

    // Gentle gyroscope + FPP breathing keeping eye height within 1.62..1.70
    const gyroWeight = focusAtten * 0.65;
    posTmp.x = clamp(posTmp.x + input.parallaxX * 0.52 * gyroWeight, -2.6, 2.6);
    posTmp.y =
      FPP_EYE_Y +
      input.parallaxY * 0.09 * gyroWeight +
      (input.reducedMotion || focusedAnchor !== null ? 0 : Math.sin(input.elapsedSec * 0.68) * 0.024);
    lookTmp.x += input.parallaxX * 0.55 * gyroWeight;
    lookTmp.y -= input.parallaxY * 0.28 * gyroWeight;

    // 3. Staggered Door Tap-to-Focus + Normal-Aligned Inward Entry Dive
    if (focusedAnchor !== null) {
      const blendRate = input.reducedMotion ? 16 : 6.4;
      focusBlend += (1 - focusBlend) * (1 - Math.exp(-dt * blendRate));

      const kDoor = DOOR_ENTRY_OMEGA * DOOR_ENTRY_OMEGA;
      const cDoor = 2 * DOOR_ENTRY_OMEGA;
      const clampedTargetEntry = clamp01(targetDoorEntry);
      for (let i = 0; i < substeps; i += 1) {
        const aD = -kDoor * (doorEntryProgress - clampedTargetEntry) - cDoor * doorEntryVel;
        doorEntryVel += aD * h;
        doorEntryProgress = clamp01(doorEntryProgress + doorEntryVel * h);
      }

      const [dx, dy, dz] = focusedAnchor.worldPosition;
      const [fx, fy, fz] = focusedAnchor.focusTarget;
      const invNorm = 1 / Math.max(0.001, Math.hypot(dx - fx, dz - fz));
      const inX = (dx - fx) * invNorm;
      const inZ = (dz - fz) * invNorm;

      focusPosTmp.set(fx, fy, fz);
      focusLookTmp.set(dx, dy + 0.05, dz);

      activeDoorOpenProgress = smoothstep01(doorEntryProgress / 0.55);
      const diveT = smoothstep01((doorEntryProgress - 0.15) / 0.85);

      divePosTmp.set(dx + inX * 0.72, fy, dz + inZ * 0.72);
      diveLookTmp.set(dx + inX * 5.8, Math.max(0.25, dy - 0.25), dz + inZ * 5.8);

      focusPosTmp.lerp(divePosTmp, diveT);
      focusLookTmp.lerp(diveLookTmp, diveT);

      posTmp.lerp(focusPosTmp, focusBlend);
      lookTmp.lerp(focusLookTmp, focusBlend);

      targetYaw *= Math.exp(-dt * 5.5);
      targetBank += Math.sin(diveT * Math.PI) * (dx < 0 ? 0.04 : -0.04);
      targetFovBoost = Math.max(targetFovBoost, diveT * 6.5);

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

    if (!hasSmoothSample || input.reducedMotion) {
      smoothPos.copy(posTmp);
      smoothLook.copy(lookTmp);
      hasSmoothSample = true;
    } else {
      const camFilter = 1 - Math.exp(-dt * 12.5);
      smoothPos.lerp(posTmp, camFilter);
      smoothLook.lerp(lookTmp, camFilter);
    }

    bankRad += (targetBank - bankRad) * Math.min(1, dt * 8.5);
    fovBoost += (targetFovBoost - fovBoost) * Math.min(1, dt * 7.5);

    const nextFov = input.baseFov + fovBoost;
    if (Math.abs(camera.fov - nextFov) > 0.015) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }

    camera.zoom = 1;
    camera.position.copy(smoothPos);
    camera.lookAt(smoothLook);
    camera.rotation.z += bankRad - input.parallaxX * 0.01 * focusAtten;
    camera.updateMatrixWorld();

    lastCamX = smoothPos.x;
    lastCamY = smoothPos.y;
    lastCamZ = smoothPos.z;

    return getState();
  }

  return {
    updateAspect,
    setDoorAnchors,
    applyScrollDelta,
    applyHorizontalDelta,
    focusDoor,
    reverseOutOfDoor,
    resetToEntry,
    setCallbacks,
    getState,
    update,
  };
}
