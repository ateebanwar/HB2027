import type { ThreeNamespace } from '../loader';
import type { WalkableSurfacePhysics } from '../physics/WalkableSurfacePhysics';
import {
  computeAllSuiteNavDescriptors,
  computeHallDoorAnchors,
  computeStaticWallTapTargets,
  createLeftStairSpline,
  type WallTapTargetSpec,
} from '../scenes/mansion-layout';

const EYE_HEIGHT = 1.65;
const WALK_SPEED_MPS = 5.35;

interface NavEdge {
  readonly to: string;
  readonly cost: number;
  readonly requiresExteriorGateOpen?: boolean;
}

interface NavNode {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly zone: string;
  readonly doorActId?: string;
  readonly edges: NavEdge[];
}

export interface AutoWalkStartState {
  readonly x: number;
  readonly groundY: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly insideMansion: boolean;
  readonly gateOpenedByTap: boolean;
}

export interface AutoWalkStepResult {
  readonly active: boolean;
  readonly arrived: boolean;
  readonly targetId: string | null;
  readonly targetKind: 'door' | 'frame' | 'clock' | 'gate' | null;
  readonly targetActId: string | null;
  readonly x: number;
  readonly groundY: number;
  readonly eyeY: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly insideMansion: boolean;
}

export interface TapToWalkNavigator {
  startWalkToDoor(actId: string, start: AutoWalkStartState): boolean;
  startWalkIntoRoom(actId: string, start: AutoWalkStartState): boolean;
  startWalkOutOfRoom(actId: string, start: AutoWalkStartState): boolean;
  startWalkToWallTarget(targetId: string, start: AutoWalkStartState): WallTapTargetSpec | null;
  startWalkToExteriorGate(start: AutoWalkStartState): boolean;
  cancel(): void;
  isActive(): boolean;
  getTargetId(): string | null;
  getLastEscortPlan(): {
    readonly waypoints: readonly (readonly [number, number, number])[];
    readonly finalStandPos: readonly [number, number, number];
    readonly userStandPos: readonly [number, number, number];
  } | null;
  step(
    dtSec: number,
    options: {
      readonly onRequireDoorOpen: (actId: string) => void;
    }
  ): AutoWalkStepResult | null;
}

function normalizeAngleDelta(fromRad: number, toRad: number): number {
  return Math.atan2(Math.sin(toRad - fromRad), Math.cos(toRad - fromRad));
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function createTapToWalkNavigator(
  three: ThreeNamespace,
  physics: WalkableSurfacePhysics,
  portalZ: number,
  groundForecourtY: number,
  onEscortPlan?: (
    waypoints: readonly (readonly [number, number, number])[],
    finalStandPos: readonly [number, number, number],
    userStandPos: readonly [number, number, number]
  ) => void
): TapToWalkNavigator {
  const nodes = new Map<string, NavNode>();
  const wallTargetMap = new Map<string, WallTapTargetSpec>();
  const doorTargetYawMap = new Map<string, { yaw: number; pitch: number; nodeId: string }>();
  const suiteDescriptors = computeAllSuiteNavDescriptors();
  const doorAnchors = computeHallDoorAnchors(0);
  const leftStairCurve = createLeftStairSpline(three);

  function addNode(
    id: string,
    x: number,
    y: number,
    z: number,
    zone: string,
    doorActId?: string
  ): NavNode {
    const existing = nodes.get(id);
    if (existing) return existing;
    const node: NavNode = { id, x, y, z, zone, doorActId, edges: [] };
    nodes.set(id, node);
    return node;
  }

  function link(
    aId: string,
    bId: string,
    opts?: { readonly requiresExteriorGateOpen?: boolean; readonly costMult?: number }
  ): void {
    const a = nodes.get(aId);
    const b = nodes.get(bId);
    if (!a || !b || aId === bId) return;
    const dist = Math.hypot(b.x - a.x, (b.y - a.y) * 1.35, b.z - a.z) * (opts?.costMult ?? 1);
    if (!a.edges.some((e) => e.to === bId)) {
      a.edges.push({ to: bId, cost: dist, requiresExteriorGateOpen: opts?.requiresExteriorGateOpen });
    }
    if (!b.edges.some((e) => e.to === aId)) {
      b.edges.push({ to: aId, cost: dist, requiresExteriorGateOpen: opts?.requiresExteriorGateOpen });
    }
  }

  // -------------------------------------------------------------------------
  // 1. Exterior Approach & Rebuilt Entrance Stairs
  // -------------------------------------------------------------------------
  addNode('ext-far', 0, groundForecourtY, 24.0, 'exterior');
  addNode('ext-mid', 0, groundForecourtY, 15.0, 'exterior');
  addNode('ext-stair-base', 0, groundForecourtY, 13.15, 'exterior');
  addNode('ext-stair-mid', 0, groundForecourtY * 0.5, 9.95, 'exterior');
  addNode('ext-stair-top', 0, 0, 6.75, 'exterior');
  addNode('ext-landing', 0, 0, portalZ + 2.02, 'exterior');
  addNode('ext-threshold', 0, 0, portalZ, 'ground');

  link('ext-far', 'ext-mid');
  link('ext-mid', 'ext-stair-base');
  link('ext-stair-base', 'ext-stair-mid');
  link('ext-stair-mid', 'ext-stair-top');
  link('ext-stair-top', 'ext-landing');
  link('ext-landing', 'ext-threshold', { requiresExteriorGateOpen: true });

  // -------------------------------------------------------------------------
  // 2. Ground Hall Spine, Side Galleries & Stair Approaches
  // -------------------------------------------------------------------------
  addNode('g-vestibule', 0, 0, -1.2, 'ground');
  addNode('g-south', 0, 0, -4.6, 'ground');
  addNode('g-mid', 0, 0, -10.6, 'ground');
  addNode('g-center', 0, 0, -15.0, 'ground');
  addNode('g-north', 0, 0, -20.2, 'ground');

  link('ext-threshold', 'g-vestibule');
  link('g-vestibule', 'g-south');
  link('g-south', 'g-mid');
  link('g-mid', 'g-center');
  link('g-center', 'g-north');

  // Safe ground side passages avoiding columns at x=+-7.45, z=-9.0 / -14.2 / -19.2
  addNode('g-w-north', -5.4, 0, -11.8, 'ground');
  addNode('g-w-mid', -5.4, 0, -16.8, 'ground');
  addNode('g-w-aisle-m', -9.65, 0, -15.0, 'ground');
  addNode('g-w-aisle-s', -9.65, 0, -16.8, 'ground');

  addNode('g-e-north', 5.4, 0, -16.6, 'ground');
  addNode('g-e-south', 5.4, 0, -21.2, 'ground');
  addNode('g-e-aisle-n', 9.65, 0, -16.6, 'ground');
  addNode('g-e-aisle-m', 9.65, 0, -17.3, 'ground');
  addNode('g-e-aisle-s', 9.65, 0, -21.2, 'ground');

  link('g-mid', 'g-w-north');
  link('g-center', 'g-w-mid');
  link('g-w-mid', 'g-w-aisle-s');
  link('g-w-aisle-s', 'g-w-aisle-m');

  link('g-center', 'g-e-north');
  link('g-north', 'g-e-south');
  link('g-e-north', 'g-e-aisle-n');
  link('g-e-aisle-n', 'g-e-aisle-m');
  link('g-e-south', 'g-e-aisle-s');
  link('g-e-aisle-m', 'g-e-aisle-s');

  // -------------------------------------------------------------------------
  // 3. Curved Left & Right Carrara Staircases (10 samples each, 0 -> 3.85m)
  // -------------------------------------------------------------------------
  addNode('g-stair-lead-l', -2.9, 0, -1.0, 'ground');
  addNode('g-stair-lead-r', 2.9, 0, -1.0, 'ground');
  link('g-vestibule', 'g-stair-lead-l');
  link('g-vestibule', 'g-stair-lead-r');

  const tmpPos = new three.Vector3();
  const stairSampleCount = 10;

  let prevLeft = 'g-stair-lead-l';
  let prevRight = 'g-stair-lead-r';
  for (let i = 0; i <= stairSampleCount; i += 1) {
    const t = i / stairSampleCount;
    leftStairCurve.getPointAt(t, tmpPos);
    const lId = `stair-l-${i}`;
    addNode(lId, tmpPos.x, tmpPos.y, tmpPos.z, i === 0 ? 'ground' : i === stairSampleCount ? 'balcony' : 'left-stair');
    link(prevLeft, lId);
    prevLeft = lId;

    const rId = `stair-r-${i}`;
    addNode(rId, -tmpPos.x, tmpPos.y, tmpPos.z, i === 0 ? 'ground' : i === stairSampleCount ? 'balcony' : 'right-stair');
    link(prevRight, rId);
    prevRight = rId;
  }

  // -------------------------------------------------------------------------
  // 4. Upper Mezzanine Balcony U-Corridor (y = 3.85m)
  // -------------------------------------------------------------------------
  addNode('b-w-mid', -9.75, 3.85, -16.0, 'balcony');
  addNode('b-w-nw', -9.75, 3.85, -21.5, 'balcony');
  addNode('b-n-west', -4.8, 3.85, -21.5, 'balcony');
  addNode('b-clock', 0, 3.85, -20.2, 'balcony');
  addNode('b-n-east', 4.8, 3.85, -21.5, 'balcony');
  addNode('b-e-ne', 9.75, 3.85, -21.5, 'balcony');
  addNode('b-e-mid', 9.75, 3.85, -16.0, 'balcony');

  link('b-w-nw', 'b-n-west');
  link('b-n-west', 'b-clock');
  link('b-clock', 'b-n-east');
  link('b-n-east', 'b-e-ne');

  // -------------------------------------------------------------------------
  // 5. All 9 Wing Doors & Expanded 9.6m x 10.8m Suite Nav Graphs
  // -------------------------------------------------------------------------
  const doorAnchorMap = new Map(doorAnchors.map((a) => [a.actId, a]));

  for (const anchor of doorAnchors) {
    const [ax, ay, az] = anchor.worldPosition;
    const nx = Math.sin(anchor.rotY);
    const nz = Math.cos(anchor.rotY);
    const standX = ax + nx * 2.05;
    const standZ = az + nz * 2.05;
    const doorNodeId = `door-${anchor.actId}`;
    const zone = anchor.isUpperFloor ? 'balcony' : 'ground';

    addNode(doorNodeId, standX, anchor.yBase, standZ, zone);
    doorTargetYawMap.set(anchor.actId, {
      yaw: Math.atan2(nx, nz),
      pitch: Math.atan2(ay - (anchor.yBase + EYE_HEIGHT), 2.05),
      nodeId: doorNodeId,
    });

    if (anchor.actId === 'act-1') {
      link('g-w-north', doorNodeId);
      link(doorNodeId, 'g-w-aisle-m');
    } else if (anchor.actId === 'act-2') {
      link('g-e-aisle-n', doorNodeId);
      link(doorNodeId, 'g-e-aisle-m');
    } else if (anchor.actId === 'act-3') {
      link('g-north', doorNodeId);
    } else if (anchor.actId === 'act-4') {
      link('g-w-aisle-s', doorNodeId);
    } else if (anchor.actId === 'act-5') {
      link('g-e-aisle-m', doorNodeId);
      link(doorNodeId, 'g-e-aisle-s');
    } else if (anchor.actId === 'upper-1') {
      link(prevLeft, doorNodeId);
      link(doorNodeId, 'b-w-mid');
    } else if (anchor.actId === 'upper-2') {
      link('b-w-mid', doorNodeId);
      link(doorNodeId, 'b-w-nw');
    } else if (anchor.actId === 'upper-3') {
      link(prevRight, doorNodeId);
      link(doorNodeId, 'b-e-mid');
    } else if (anchor.actId === 'upper-4') {
      link('b-e-mid', doorNodeId);
      link(doorNodeId, 'b-e-ne');
    }
  }

  const suiteSideHubMap = new Map<
    string,
    { entryId: string; frontRightId: string; midRightId: string; backRightId: string; backCenterId: string }
  >();

  for (const suite of suiteDescriptors) {
    const anchor = doorAnchorMap.get(suite.actId);
    if (!anchor) continue;

    const rZone = `room:${suite.actId}`;
    const doorNodeId = `door-${suite.actId}`;
    const threshId = `thresh-${suite.actId}`;
    const foyerEndId = `foyer-${suite.actId}`;
    const entryId = `room-entry-${suite.actId}`;

    addNode(
      threshId,
      suite.doorThresholdPos[0],
      suite.doorThresholdPos[1],
      suite.doorThresholdPos[2],
      rZone,
      suite.actId
    );
    addNode(
      foyerEndId,
      suite.foyerEndPos[0],
      suite.foyerEndPos[1],
      suite.foyerEndPos[2],
      rZone,
      suite.actId
    );

    const rotY = anchor.rotY;
    const rightX = Math.cos(rotY);
    const rightZ = -Math.sin(rotY);
    const fwdX = -Math.sin(rotY);
    const fwdZ = -Math.cos(rotY);

    addNode(
      entryId,
      suite.foyerEndPos[0] + fwdX * 1.15,
      suite.roomFloorY,
      suite.foyerEndPos[2] + fwdZ * 1.15,
      rZone
    );

    const [cx, , cz] = suite.roomCenterPos;
    const frontRightId = `room-fr-${suite.actId}`;
    const midRightId = `room-mr-${suite.actId}`;
    const backRightId = `room-br-${suite.actId}`;
    const backCenterId = `room-bc-${suite.actId}`;

    // Clear right-side corridor inside each 13.5m x 14.5m chamber (bypasses central sofas/desks)
    addNode(frontRightId, cx + rightX * 4.4 - fwdX * 4.6, suite.roomFloorY, cz + rightZ * 4.4 - fwdZ * 4.6, rZone);
    addNode(midRightId, cx + rightX * 4.4, suite.roomFloorY, cz + rightZ * 4.4, rZone);
    addNode(backRightId, cx + rightX * 4.4 + fwdX * 5.2, suite.roomFloorY, cz + rightZ * 4.4 + fwdZ * 5.2, rZone);
    addNode(backCenterId, cx + fwdX * 5.2, suite.roomFloorY, cz + fwdZ * 5.2, rZone);

    link(doorNodeId, threshId);
    link(threshId, foyerEndId);
    link(foyerEndId, entryId);
    link(entryId, frontRightId);
    link(frontRightId, midRightId);
    link(midRightId, backRightId);
    link(backRightId, backCenterId);

    suiteSideHubMap.set(suite.actId, {
      entryId,
      frontRightId,
      midRightId,
      backRightId,
      backCenterId,
    });
  }

  // -------------------------------------------------------------------------
  // 6. All Wall Tap Targets (Frames, Real-Time Clock, Inner Main Gate)
  // -------------------------------------------------------------------------
  const wallTargets = computeStaticWallTapTargets(0);
  for (const wt of wallTargets) {
    wallTargetMap.set(wt.targetId, wt);

    if (wt.targetId === 'clock') {
      wallTargetMap.set(wt.targetId, { ...wt, standPos: [0, 3.85, -20.2] });
      continue;
    }
    if (wt.targetId === 'entrance-exit') {
      const nodeId = `wt-${wt.targetId}`;
      addNode(nodeId, wt.standPos[0], wt.standPos[1], wt.standPos[2], 'ground');
      link(nodeId, 'g-vestibule');
      link(nodeId, 'ext-threshold', { requiresExteriorGateOpen: true });
      continue;
    }

    const nodeId = `wt-${wt.targetId}`;
    const zone = wt.actId ? `room:${wt.actId}` : wt.floorY >= 3.2 ? 'balcony' : 'ground';
    addNode(nodeId, wt.standPos[0], wt.standPos[1], wt.standPos[2], zone, wt.actId);

    if (wt.actId) {
      const hubs = suiteSideHubMap.get(wt.actId);
      if (hubs) {
        if (wt.targetId.endsWith('-frame-1')) {
          link(hubs.backCenterId, nodeId);
        } else {
          link(hubs.midRightId, nodeId);
        }
      }
    } else if (wt.targetId === 'hall-entrance-left') {
      link('g-stair-lead-l', nodeId);
      link('g-vestibule', nodeId);
    } else if (wt.targetId === 'hall-entrance-right') {
      link('g-stair-lead-r', nodeId);
      link('g-vestibule', nodeId);
    } else if (wt.targetId === 'hall-west-1') {
      link('g-w-aisle-m', nodeId);
      link('g-w-aisle-s', nodeId);
    } else if (wt.targetId === 'hall-east-1') {
      link('g-e-aisle-m', nodeId);
      link('g-e-aisle-s', nodeId);
    } else if (wt.targetId === 'hall-west-2') {
      link('b-w-mid', nodeId);
    } else if (wt.targetId === 'hall-east-2') {
      link('b-e-mid', nodeId);
    } else if (wt.targetId === 'ground-clock') {
      link('g-north', nodeId);
      link('door-act-3', nodeId);
    } else if (wt.targetId === 'hall-rear-left') {
      link('g-north', nodeId);
      link('door-act-3', nodeId);
    } else if (wt.targetId === 'hall-rear-right') {
      link('g-north', nodeId);
      link('g-e-south', nodeId);
      if (nodes.has('wt-ground-clock')) link('wt-ground-clock', nodeId);
    }
  }

  // -------------------------------------------------------------------------
  // 7. Shortest-Path Dijkstra + Polyline Smooth Human Walker
  // -------------------------------------------------------------------------
  interface Waypoint {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly doorActId?: string;
  }

  let active = false;
  let activeTargetId: string | null = null;
  let activeTargetKind: 'door' | 'frame' | 'clock' | 'gate' | null = null;
  let activeTargetActId: string | null = null;
  let waypoints: Waypoint[] = [];
  let segCumDist: number[] = [0];
  let totalDist = 0;
  let walkedDist = 0;
  let dwellElapsed = 0;
  let curX = 0;
  let curGroundY = 0;
  let curZ = 0;
  let curYaw = 0;
  let curPitch = 0;
  let finalYawRad = 0;
  let finalPitchRad = 0;
  let inMansion = false;
  let gateOpen = false;
  const openedDoorsSent = new Set<string>();
  let lastEscortPlan: {
    readonly waypoints: readonly (readonly [number, number, number])[];
    readonly finalStandPos: readonly [number, number, number];
    readonly userStandPos: readonly [number, number, number];
  } | null = null;

  function inferZoneAtPosition(state: AutoWalkStartState): string {
    if (!state.insideMansion) return 'exterior';
    for (const suite of suiteDescriptors) {
      const anchor = doorAnchorMap.get(suite.actId);
      if (!anchor) continue;
      const distCenter = Math.hypot(
        state.x - suite.roomCenterPos[0],
        state.z - suite.roomCenterPos[2]
      );
      const distThresh = Math.hypot(
        state.x - suite.doorThresholdPos[0],
        state.z - suite.doorThresholdPos[2]
      );
      const distFoyer = Math.hypot(
        state.x - suite.foyerEndPos[0],
        state.z - suite.foyerEndPos[2]
      );
      if (
        (distCenter <= 8.5 || distThresh <= 3.6 || distFoyer <= 2.4) &&
        (Math.abs(state.groundY - suite.roomFloorY) <= 1.85 ||
          Math.abs(state.groundY - suite.hallFloorY) <= 1.85)
      ) {
        return `room:${suite.actId}`;
      }
    }
    if (state.groundY >= 3.1) return 'balcony';
    if (state.groundY >= 0.35) {
      return state.x < 0 ? 'left-stair' : 'right-stair';
    }
    return 'ground';
  }

  function findBestStartNode(state: AutoWalkStartState): NavNode | null {
    const curZone = inferZoneAtPosition(state);
    let best: NavNode | null = null;
    let bestScore = Infinity;

    for (const node of nodes.values()) {
      const sameZone = node.zone === curZone;
      const adjacentFloorOk =
        (curZone === 'left-stair' && (node.zone === 'left-stair' || node.zone === 'ground' || node.zone === 'balcony')) ||
        (curZone === 'right-stair' && (node.zone === 'right-stair' || node.zone === 'ground' || node.zone === 'balcony')) ||
        (curZone === 'ground' && (node.zone === 'ground' || node.zone === 'left-stair' || node.zone === 'right-stair')) ||
        (curZone === 'balcony' && (node.zone === 'balcony' || node.zone === 'left-stair' || node.zone === 'right-stair'));

      if (!sameZone && !adjacentFloorOk) continue;

      const dHoriz = Math.hypot(node.x - state.x, node.z - state.z);
      const dy = Math.abs(node.y - state.groundY);
      if (!sameZone && dy > 1.3) continue;

      const zoneBias = sameZone ? 0 : 2.5;
      const score = dHoriz + dy * 1.8 + zoneBias;
      if (score < bestScore) {
        bestScore = score;
        best = node;
      }
    }

    if (best) return best;

    for (const node of nodes.values()) {
      const score = Math.hypot(node.x - state.x, (node.y - state.groundY) * 2.2, node.z - state.z);
      if (score < bestScore) {
        bestScore = score;
        best = node;
      }
    }
    return best;
  }

  function solveShortestPath(startNodeId: string, goalNodeId: string, allowExtCross: boolean): NavNode[] | null {
    const distMap = new Map<string, number>();
    const prevMap = new Map<string, string>();
    const unvisited = new Set<string>(nodes.keys());

    distMap.set(startNodeId, 0);

    while (unvisited.size > 0) {
      let currentId: string | null = null;
      let currentDist = Infinity;
      for (const id of unvisited) {
        const d = distMap.get(id) ?? Infinity;
        if (d < currentDist) {
          currentDist = d;
          currentId = id;
        }
      }
      if (!currentId || currentDist === Infinity) break;
      if (currentId === goalNodeId) break;

      unvisited.delete(currentId);
      const curNode = nodes.get(currentId);
      if (!curNode) continue;

      for (const edge of curNode.edges) {
        if (edge.requiresExteriorGateOpen && !allowExtCross) continue;
        if (!unvisited.has(edge.to)) continue;
        const alt = currentDist + edge.cost;
        if (alt < (distMap.get(edge.to) ?? Infinity)) {
          distMap.set(edge.to, alt);
          prevMap.set(edge.to, currentId);
        }
      }
    }

    if (!distMap.has(goalNodeId)) return null;

    const path: NavNode[] = [];
    let walkBack: string | undefined = goalNodeId;
    while (walkBack) {
      const n = nodes.get(walkBack);
      if (!n) break;
      path.push(n);
      if (walkBack === startNodeId) break;
      walkBack = prevMap.get(walkBack);
    }
    path.reverse();
    return path;
  }

  function activatePath(
    nodePath: NavNode[],
    start: AutoWalkStartState,
    goalYaw: number,
    goalPitch: number,
    targetId: string,
    targetKind: 'door' | 'frame' | 'clock' | 'gate',
    targetActId: string | null
  ): boolean {
    if (nodePath.length === 0) return false;

    const built: Waypoint[] = [
      { x: start.x, y: start.groundY, z: start.z },
    ];
    for (const n of nodePath) {
      const last = built[built.length - 1]!;
      const d = Math.hypot(n.x - last.x, n.y - last.y, n.z - last.z);
      if (d > 0.08 || built.length === 1) {
        built.push({ x: n.x, y: n.y, z: n.z, doorActId: n.doorActId });
      }
    }

    const cum: number[] = [0];
    let sum = 0;
    for (let i = 1; i < built.length; i += 1) {
      const p0 = built[i - 1]!;
      const p1 = built[i]!;
      sum += Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z);
      cum.push(sum);
    }

    waypoints = built;
    segCumDist = cum;
    totalDist = sum;
    walkedDist = 0;
    dwellElapsed = 0;
    curX = start.x;
    curGroundY = start.groundY;
    curZ = start.z;
    curYaw = start.yaw;
    curPitch = start.pitch;
    finalYawRad = goalYaw;
    finalPitchRad = goalPitch;
    inMansion = start.insideMansion;
    gateOpen = start.gateOpenedByTap;
    activeTargetId = targetId;
    activeTargetKind = targetKind;
    activeTargetActId = targetActId;
    openedDoorsSent.clear();
    active = true;
    if (start.insideMansion && built.length > 0) {
      const lastWp = built[built.length - 1]!;
      const wpTuples: Array<readonly [number, number, number]> = built.map((w) => [w.x, w.y, w.z]);
      const userStand: readonly [number, number, number] = [lastWp.x, lastWp.y, lastWp.z];
      const escortTarget: readonly [number, number, number] = [
        lastWp.x - Math.sin(goalYaw) * 0.45,
        lastWp.y,
        lastWp.z - Math.cos(goalYaw) * 0.45,
      ];
      lastEscortPlan = {
        waypoints: wpTuples,
        finalStandPos: escortTarget,
        userStandPos: userStand,
      };
      onEscortPlan?.(wpTuples, escortTarget, userStand);
    }
    return true;
  }

  function startWalkToDoor(actId: string, start: AutoWalkStartState): boolean {
    const info = doorTargetYawMap.get(actId);
    if (!info) return false;
    const startNode = findBestStartNode(start);
    if (!startNode) return false;
    const nodePath = solveShortestPath(startNode.id, info.nodeId, start.gateOpenedByTap);
    if (!nodePath) return false;
    return activatePath(nodePath, start, info.yaw, info.pitch, actId, 'door', actId);
  }

  function startWalkIntoRoom(actId: string, start: AutoWalkStartState): boolean {
    const suite = suiteDescriptors.find((s) => s.actId === actId);
    const anchor = doorAnchorMap.get(actId);
    if (!suite || !anchor) return false;
    const startNode = findBestStartNode(start);
    if (!startNode) return false;
    const entryNodeId = `room-entry-${actId}`;
    const nodePath = solveShortestPath(startNode.id, entryNodeId, start.gateOpenedByTap);
    if (!nodePath) return false;
    const yawInward = Math.atan2(Math.sin(anchor.rotY), Math.cos(anchor.rotY));
    return activatePath(nodePath, start, yawInward, 0.02, `enter:${actId}`, 'door', actId);
  }

  function startWalkOutOfRoom(actId: string, start: AutoWalkStartState): boolean {
    const info = doorTargetYawMap.get(actId);
    const anchor = doorAnchorMap.get(actId);
    if (!info || !anchor) return false;
    const startNode = findBestStartNode(start);
    if (!startNode) return false;
    const nodePath = solveShortestPath(startNode.id, info.nodeId, start.gateOpenedByTap);
    if (!nodePath) return false;
    const outwardYaw = Math.atan2(-Math.sin(anchor.rotY), -Math.cos(anchor.rotY));
    return activatePath(nodePath, start, outwardYaw, 0.04, `exit:${actId}`, 'gate', actId);
  }

  function startWalkToWallTarget(targetId: string, start: AutoWalkStartState): WallTapTargetSpec | null {
    const target = wallTargetMap.get(targetId);
    if (!target) return null;
    const goalNodeId = targetId === 'clock' ? 'b-clock' : `wt-${targetId}`;
    const startNode = findBestStartNode(start);
    if (!startNode) return null;
    const nodePath = solveShortestPath(startNode.id, goalNodeId, start.gateOpenedByTap);
    if (!nodePath) return null;
    const ok = activatePath(
      nodePath,
      start,
      target.lookYawRad,
      target.lookPitchRad,
      target.targetId,
      target.kind,
      target.actId ?? null
    );
    return ok ? target : null;
  }

  function startWalkToExteriorGate(start: AutoWalkStartState): boolean {
    if (start.insideMansion) return false;
    const startNode = findBestStartNode(start);
    if (!startNode) return false;
    const nodePath = solveShortestPath(startNode.id, 'ext-landing', false);
    if (!nodePath) return false;
    return activatePath(nodePath, start, 0, 0.08, '__gate__', 'gate', null);
  }

  function cancel(): void {
    active = false;
    activeTargetId = null;
    activeTargetKind = null;
    activeTargetActId = null;
    waypoints = [];
  }

  function samplePolyline(distMeters: number): {
    x: number;
    y: number;
    z: number;
    dirX: number;
    dirZ: number;
  } {
    if (waypoints.length <= 1 || totalDist <= 0.001) {
      const p = waypoints[waypoints.length - 1] ?? { x: curX, y: curGroundY, z: curZ };
      return { x: p.x, y: p.y, z: p.z, dirX: 0, dirZ: -1 };
    }
    const clampedD = clamp(distMeters, 0, totalDist);
    let segIdx = 0;
    for (let i = 1; i < segCumDist.length; i += 1) {
      if (clampedD <= segCumDist[i]! || i === segCumDist.length - 1) {
        segIdx = i - 1;
        break;
      }
    }
    const a = waypoints[segIdx]!;
    const b = waypoints[segIdx + 1]!;
    const d0 = segCumDist[segIdx]!;
    const d1 = segCumDist[segIdx + 1]!;
    const segLen = Math.max(0.0001, d1 - d0);
    const localT = clamp((clampedD - d0) / segLen, 0, 1);

    const lookAheadD = clamp(clampedD + 1.1, 0, totalDist);
    let aheadIdx = segIdx;
    for (let i = segIdx + 1; i < segCumDist.length; i += 1) {
      if (lookAheadD <= segCumDist[i]! || i === segCumDist.length - 1) {
        aheadIdx = i - 1;
        break;
      }
    }
    const ahA = waypoints[aheadIdx]!;
    const ahB = waypoints[aheadIdx + 1]!;
    const ahLen = Math.max(0.0001, segCumDist[aheadIdx + 1]! - segCumDist[aheadIdx]!);
    const ahT = clamp((lookAheadD - segCumDist[aheadIdx]!) / ahLen, 0, 1);
    const ax = ahA.x + (ahB.x - ahA.x) * ahT;
    const az = ahA.z + (ahB.z - ahA.z) * ahT;

    const px = a.x + (b.x - a.x) * localT;
    const py = a.y + (b.y - a.y) * localT;
    const pz = a.z + (b.z - a.z) * localT;
    const dx = ax - px;
    const dz = az - pz;
    const len = Math.hypot(dx, dz);

    return {
      x: px,
      y: py,
      z: pz,
      dirX: len > 0.01 ? dx / len : (b.x - a.x) / segLen,
      dirZ: len > 0.01 ? dz / len : (b.z - a.z) / segLen,
    };
  }

  function step(
    dtSec: number,
    options: {
      readonly onRequireDoorOpen: (actId: string) => void;
    }
  ): AutoWalkStepResult | null {
    if (!active) return null;

    const dt = clamp(dtSec, 0.001, 0.05);

    if (activeTargetKind === 'door' && activeTargetActId && totalDist - walkedDist < 4.5) {
      if (!openedDoorsSent.has(activeTargetActId)) {
        openedDoorsSent.add(activeTargetActId);
        options.onRequireDoorOpen(activeTargetActId);
      }
    }

    for (const wp of waypoints) {
      if (wp.doorActId && !openedDoorsSent.has(wp.doorActId)) {
        if (Math.hypot(wp.x - curX, wp.z - curZ) <= 3.6) {
          openedDoorsSent.add(wp.doorActId);
          options.onRequireDoorOpen(wp.doorActId);
        }
      }
    }

    let speedScale = 1;
    if (totalDist > 0.35) {
      const rem = totalDist - walkedDist;
      const startEase = clamp(walkedDist / 0.55, 0.38, 1);
      const endEase = clamp(rem / 0.85, 0.25, 1);
      speedScale = Math.min(startEase, endEase);
    }

    const movingPos = walkedDist < totalDist - 0.015;
    if (movingPos) {
      walkedDist = Math.min(totalDist, walkedDist + WALK_SPEED_MPS * speedScale * dt);
    } else {
      dwellElapsed += dt;
    }

    const sampled = samplePolyline(walkedDist);
    curX = sampled.x;
    curZ = sampled.z;

    const sampledFloorY = physics.sampleGroundY(curX, sampled.y, curZ);
    const groundLerp = 1 - Math.exp(-dt * 14.0);
    const targetFloor = sampledFloorY !== null && Math.abs(sampledFloorY - sampled.y) <= 1.2 ? sampledFloorY : sampled.y;
    curGroundY += (targetFloor - curGroundY) * groundLerp;

    if (!inMansion && gateOpen && curZ <= portalZ - 0.2 && curGroundY >= -0.45) {
      inMansion = true;
    }

    const remainingDist = Math.max(0, totalDist - walkedDist);
    const travelYaw = Math.hypot(sampled.dirX, sampled.dirZ) > 0.05 ? Math.atan2(-sampled.dirX, -sampled.dirZ) : curYaw;
    const blendToFinal = totalDist <= 0.35 ? 1 : clamp(1 - remainingDist / 1.55, 0, 1);
    const desiredYaw =
      blendToFinal < 0.35
        ? travelYaw
        : travelYaw + normalizeAngleDelta(travelYaw, finalYawRad) * Math.min(1, (blendToFinal - 0.35) / 0.65);
    const desiredPitch = finalPitchRad * Math.min(1, blendToFinal * 1.15);

    const yawDelta = normalizeAngleDelta(curYaw, desiredYaw);
    const pitchDelta = desiredPitch - curPitch;
    const rotRate = 1 - Math.exp(-dt * 11.5);
    curYaw += yawDelta * rotRate;
    curPitch += pitchDelta * rotRate;

    const headBob = movingPos ? Math.sin(walkedDist * 3.8) * 0.015 * speedScale : 0;
    const yawAligned = Math.abs(normalizeAngleDelta(curYaw, finalYawRad)) < 0.045;
    const pitchAligned = Math.abs(curPitch - finalPitchRad) < 0.045;
    const arrived = !movingPos && ((yawAligned && pitchAligned) || dwellElapsed >= 0.42);

    const result: AutoWalkStepResult = {
      active: !arrived,
      arrived,
      targetId: activeTargetId,
      targetKind: activeTargetKind,
      targetActId: activeTargetActId,
      x: curX,
      groundY: curGroundY,
      eyeY: curGroundY + EYE_HEIGHT + headBob,
      z: curZ,
      yaw: curYaw,
      pitch: curPitch,
      insideMansion: inMansion,
    };

    if (arrived) {
      curYaw = finalYawRad;
      curPitch = finalPitchRad;
      active = false;
    }

    return result;
  }

  return {
    startWalkToDoor,
    startWalkIntoRoom,
    startWalkOutOfRoom,
    startWalkToWallTarget,
    startWalkToExteriorGate,
    cancel,
    isActive: () => active,
    getTargetId: () => activeTargetId,
    getLastEscortPlan: () => lastEscortPlan,
    step,
  };
}
