import type * as THREE from 'three';
import type { ThreeNamespace } from '../loader';

export interface WalkMoveResult {
  readonly x: number;
  readonly z: number;
  readonly groundY: number;
  readonly eyeY: number;
  readonly climbedDeltaY: number;
  readonly blocked: boolean;
}

export interface WalkableSurfacePhysics {
  addWalkable(obj: THREE.Object3D): void;
  removeWalkable(obj: THREE.Object3D): void;
  addObstacle(obj: THREE.Object3D): void;
  removeObstacle(obj: THREE.Object3D): void;
  sampleGroundY(x: number, refFloorY: number, z: number): number | null;
  hasClearSegment(
    x1: number,
    floorY1: number,
    z1: number,
    x2: number,
    floorY2: number,
    z2: number
  ): boolean;
  computeClearanceDistance(
    originX: number,
    floorY: number,
    originZ: number,
    dirX: number,
    dirZ: number,
    maxDist: number
  ): number;
  resolveMove(
    curX: number,
    curFloorY: number,
    curZ: number,
    dx: number,
    dz: number,
    maxStepUp?: number,
    maxStepDown?: number
  ): WalkMoveResult;
  dispose(): void;
}

const EYE_HEIGHT_METERS = 1.72;
const WAIST_RAY_HEIGHT = 0.95;
const BODY_RADIUS = 0.42;

/**
 * Spatial FPP physics & surface-raycast stair-climbing solver using THREE.Raycaster
 * (zero per-frame heap allocations). Handles GLB exterior steps, curved marble staircases,
 * upper balcony decks, balustrade barriers, and closed door blockers.
 */
export function createWalkableSurfacePhysics(three: ThreeNamespace): WalkableSurfacePhysics {
  interface BoundedCollider {
    readonly obj: THREE.Object3D;
    readonly box: THREE.Box3;
  }

  const walkableList: THREE.Object3D[] = [];
  const obstacleList: THREE.Object3D[] = [];
  const walkableBounded: BoundedCollider[] = [];
  const obstacleBounded: BoundedCollider[] = [];

  const downRay = new three.Raycaster();
  const wallRay = new three.Raycaster();
  const downDir = new three.Vector3(0, -1, 0);
  const originTmp = new three.Vector3();
  const dirTmp = new three.Vector3();
  const sideDirTmp = new three.Vector3();
  const normalWorldTmp = new three.Vector3();
  const normalMatTmp = new three.Matrix3();
  const boxTmp = new three.Box3();
  const rayTmp = new three.Ray();
  const whiskerAngles = [0, -0.45, 0.45] as const;

  function addUnique(
    list: THREE.Object3D[],
    bounded: BoundedCollider[],
    obj: THREE.Object3D
  ): void {
    if (!list.includes(obj)) {
      list.push(obj);
      obj.updateMatrixWorld(true);
      boxTmp.setFromObject(obj);
      if (!boxTmp.isEmpty()) {
        boxTmp.expandByScalar(0.35);
      }
      bounded.push({ obj, box: boxTmp.clone() });
    }
  }

  function removeItem(
    list: THREE.Object3D[],
    bounded: BoundedCollider[],
    obj: THREE.Object3D
  ): void {
    const idx = list.indexOf(obj);
    if (idx >= 0) {
      list.splice(idx, 1);
      bounded.splice(idx, 1);
    }
  }

  function getWorldNormalY(hit: THREE.Intersection): number {
    if (!hit.face) return 1;
    normalMatTmp.getNormalMatrix(hit.object.matrixWorld);
    normalWorldTmp.copy(hit.face.normal).applyMatrix3(normalMatTmp).normalize();
    return normalWorldTmp.y;
  }

  function sampleGroundY(
    x: number,
    refFloorY: number,
    z: number,
    maxStepUp = 0.72,
    maxStepDown = 1.15
  ): number | null {
    if (walkableBounded.length === 0) return null;

    originTmp.set(x, refFloorY + 1.2, z);
    downRay.set(originTmp, downDir);
    downRay.near = 0.01;
    downRay.far = 3.2;

    let bestY: number | null = null;
    for (const entry of walkableBounded) {
      const b = entry.box;
      if (
        !b.isEmpty() &&
        (x < b.min.x ||
          x > b.max.x ||
          z < b.min.z ||
          z > b.max.z ||
          refFloorY + maxStepUp < b.min.y ||
          refFloorY - maxStepDown > b.max.y)
      ) {
        continue;
      }

      const hits = downRay.intersectObject(entry.obj, true);
      for (const hit of hits) {
        if (getWorldNormalY(hit) < 0.35) continue;
        const hy = hit.point.y;
        if (hy > refFloorY + maxStepUp || hy < refFloorY - maxStepDown) continue;
        if (bestY === null || hy > bestY) {
          bestY = hy;
        }
      }
    }

    return bestY;
  }

  function hasClearSegment(
    x1: number,
    floorY1: number,
    z1: number,
    x2: number,
    floorY2: number,
    z2: number
  ): boolean {
    const dist = Math.hypot(x2 - x1, z2 - z1);
    if (dist < 0.05) return true;
    const steps = Math.max(2, Math.min(18, Math.ceil(dist / 0.65)));
    let px = x1;
    let py = floorY1;
    let pz = z1;
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const nx = x1 + (x2 - x1) * t;
      const ny = floorY1 + (floorY2 - floorY1) * t;
      const nz = z1 + (z2 - z1) * t;
      const hit = checkObstacleHit(px, py, pz, nx - px, nz - pz);
      if (hit) return false;
      const g = sampleGroundY(nx, py, nz, 0.72, 1.15);
      if (g === null || Math.abs(g - ny) > 0.75) return false;
      px = nx;
      py = g;
      pz = nz;
    }
    return true;
  }

  function checkObstacleHit(
    x: number,
    floorY: number,
    z: number,
    moveX: number,
    moveZ: number
  ): THREE.Intersection | null {
    if (obstacleBounded.length === 0) return null;
    const moveLen = Math.hypot(moveX, moveZ);
    if (moveLen < 1e-5) return null;

    const baseAngle = Math.atan2(moveX, moveZ);
    const checkDist = BODY_RADIUS + moveLen;
    originTmp.set(x, floorY + WAIST_RAY_HEIGHT, z);

    let closest: THREE.Intersection | null = null;
    for (const offsetAng of whiskerAngles) {
      const a = baseAngle + offsetAng;
      dirTmp.set(Math.sin(a), 0, Math.cos(a)).normalize();
      wallRay.set(originTmp, dirTmp);
      wallRay.near = 0.01;
      wallRay.far = checkDist;
      rayTmp.set(originTmp, dirTmp);

      for (const entry of obstacleBounded) {
        if (entry.obj.userData?.obstacleDisabled) {
          continue;
        }
        if (!entry.box.isEmpty() && !rayTmp.intersectsBox(entry.box)) {
          continue;
        }
        const hits = wallRay.intersectObject(entry.obj, true);
        for (const h of hits) {
          if (!closest || h.distance < closest.distance) {
            closest = h;
          }
        }
      }
    }
    return closest;
  }

  function stepMoveOnce(
    curX: number,
    curFloorY: number,
    curZ: number,
    dx: number,
    dz: number,
    maxStepUp: number,
    maxStepDown: number
  ): WalkMoveResult {
    let tryDx = dx;
    let tryDz = dz;
    let blocked = false;

    const firstHit = checkObstacleHit(curX, curFloorY, curZ, tryDx, tryDz);
    if (firstHit && firstHit.face) {
      normalMatTmp.getNormalMatrix(firstHit.object.matrixWorld);
      normalWorldTmp.copy(firstHit.face.normal).applyMatrix3(normalMatTmp);
      normalWorldTmp.y = 0;
      if (normalWorldTmp.lengthSq() > 0.001) {
        normalWorldTmp.normalize();
        const dotIntoWall = tryDx * normalWorldTmp.x + tryDz * normalWorldTmp.z;
        if (dotIntoWall < 0) {
          // Project velocity cleanly onto wall tangent for smooth wall sliding
          sideDirTmp.set(
            tryDx - normalWorldTmp.x * dotIntoWall,
            0,
            tryDz - normalWorldTmp.z * dotIntoWall
          );
          tryDx = sideDirTmp.x;
          tryDz = sideDirTmp.z;
        }
      }

      const secondHit = checkObstacleHit(curX, curFloorY, curZ, tryDx, tryDz);
      if (secondHit) {
        tryDx = 0;
        tryDz = 0;
        blocked = true;
      }
    }

    const candX = curX + tryDx;
    const candZ = curZ + tryDz;
    const nextFloorY = sampleGroundY(candX, curFloorY, candZ, maxStepUp, maxStepDown);

    if (nextFloorY === null) {
      return {
        x: curX,
        z: curZ,
        groundY: curFloorY,
        eyeY: curFloorY + EYE_HEIGHT_METERS,
        climbedDeltaY: 0,
        blocked: true,
      };
    }

    return {
      x: candX,
      z: candZ,
      groundY: nextFloorY,
      eyeY: nextFloorY + EYE_HEIGHT_METERS,
      climbedDeltaY: nextFloorY - curFloorY,
      blocked,
    };
  }

  function resolveMove(
    curX: number,
    curFloorY: number,
    curZ: number,
    dx: number,
    dz: number,
    maxStepUp = 0.72,
    maxStepDown = 1.15
  ): WalkMoveResult {
    const totalDist = Math.hypot(dx, dz);
    const substeps = Math.max(1, Math.min(36, Math.ceil(totalDist / 0.35)));
    const stepDx = dx / substeps;
    const stepDz = dz / substeps;

    let x = curX;
    let y = curFloorY;
    let z = curZ;
    let anyBlocked = false;

    for (let i = 0; i < substeps; i += 1) {
      const step = stepMoveOnce(x, y, z, stepDx, stepDz, maxStepUp, maxStepDown);
      x = step.x;
      y = step.groundY;
      z = step.z;
      if (step.blocked) {
        anyBlocked = true;
        break;
      }
    }

    return {
      x,
      z,
      groundY: y,
      eyeY: y + EYE_HEIGHT_METERS,
      climbedDeltaY: y - curFloorY,
      blocked: anyBlocked,
    };
  }

  function computeClearanceDistance(
    originX: number,
    floorY: number,
    originZ: number,
    dirX: number,
    dirZ: number,
    maxDist: number
  ): number {
    const len = Math.hypot(dirX, dirZ);
    if (len < 1e-5 || obstacleBounded.length === 0) return maxDist;
    const nx = dirX / len;
    const nz = dirZ / len;
    originTmp.set(originX + nx * 0.45, floorY + WAIST_RAY_HEIGHT, originZ + nz * 0.45);
    dirTmp.set(nx, 0, nz);
    wallRay.set(originTmp, dirTmp);
    wallRay.near = 0.01;
    wallRay.far = maxDist + 0.65;
    rayTmp.set(originTmp, dirTmp);

    let closestDist = maxDist;
    for (const entry of obstacleBounded) {
      if (!entry.box.isEmpty() && !rayTmp.intersectsBox(entry.box)) {
        continue;
      }
      const hits = wallRay.intersectObject(entry.obj, true);
      for (const h of hits) {
        const safeDist = Math.max(0.95, 0.45 + h.distance - 0.58);
        if (safeDist < closestDist) {
          closestDist = safeDist;
        }
      }
    }
    return closestDist;
  }

  return {
    addWalkable: (obj) => addUnique(walkableList, walkableBounded, obj),
    removeWalkable: (obj) => removeItem(walkableList, walkableBounded, obj),
    addObstacle: (obj) => addUnique(obstacleList, obstacleBounded, obj),
    removeObstacle: (obj) => removeItem(obstacleList, obstacleBounded, obj),
    sampleGroundY: (x, y, z) => sampleGroundY(x, y, z),
    hasClearSegment,
    computeClearanceDistance,
    resolveMove,
    dispose(): void {
      walkableList.length = 0;
      obstacleList.length = 0;
      walkableBounded.length = 0;
      obstacleBounded.length = 0;
    },
  };
}
