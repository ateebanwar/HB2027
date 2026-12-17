import type * as THREE from 'three';
import type { ThreeNamespace } from '../loader';
import type { WalkableSurfacePhysics } from '../physics/WalkableSurfacePhysics';
import {
  clampWorldPointToRoomBounds,
  computeAllSuiteNavDescriptors,
  computeHallDoorAnchors,
  computeStaticWallTapTargets,
  createLeftStairSpline,
  type RoomWalkBoundsSpec,
  type WallTapTargetSpec,
} from '../scenes/mansion-layout';

const EYE_HEIGHT = 1.72;
const WALK_SPEED_MPS = 4.6;
const ACCEL_RAMP_SEC = 0.3;
const VERTICAL_SPRING_OMEGA = 16.0;
const GAZE_LOOKAHEAD_LAMBDA = 5.5;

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
  startWalkToWallTarget(
    targetId: string,
    start: AutoWalkStartState,
    viewport?: { readonly fovDeg: number; readonly aspect: number; readonly outerWidth?: number; readonly outerHeight?: number }
  ): WallTapTargetSpec | null;
  startWalkToExteriorGate(start: AutoWalkStartState): boolean;
  startWalkOutOfExteriorGate(start: AutoWalkStartState): boolean;
  cancel(): void;
  setActiveRoomBounds(bounds: RoomWalkBoundsSpec | null, allowExitCrossing: boolean): void;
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
      readonly getDoorOpenProgress?: (actId: string) => number;
    }
  ): AutoWalkStepResult | null;
}

export function wrapAngleRad(rad: number): number {
  let a = (rad + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

export function shortestAngleDelta(fromRad: number, toRad: number): number {
  let delta = (toRad - fromRad) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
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
  // 2. Ground Hall Spine, Side Galleries & Stair Approaches (Compact ~17.6m x 19.5m Hall)
  // -------------------------------------------------------------------------
  addNode('g-vestibule', 0, 0, -1.2, 'ground');
  addNode('g-south', 0, 0, -4.1, 'ground');
  addNode('g-mid', 0, 0, -8.4, 'ground');
  addNode('g-center', 0, 0, -11.8, 'ground');
  addNode('g-north', 0, 0, -14.8, 'ground');

  link('ext-threshold', 'g-vestibule');
  link('g-vestibule', 'g-south');
  link('g-south', 'g-mid');
  link('g-mid', 'g-center');
  link('g-center', 'g-north');

  // Clear ground side & front-bay passages avoiding columns (x=+-5.56, z=-7.9/-12.25/-16.1) & lounges (x=+-3.2..5.0, z=-7.8..-12.2)
  addNode('g-w-front', -3.0, 0, -0.1, 'ground');
  addNode('g-e-front', 3.0, 0, -0.1, 'ground');
  link('g-vestibule', 'g-w-front');
  link('g-vestibule', 'g-e-front');

  addNode('g-w-north', -2.0, 0, -8.0, 'ground');
  addNode('g-w-mid', -2.0, 0, -12.8, 'ground');
  addNode('g-w-aisle-s', -3.75, 0, -13.6, 'ground');
  addNode('g-w-aisle-m', -6.9, 0, -12.1, 'ground');

  addNode('g-e-north', 2.0, 0, -8.0, 'ground');
  addNode('g-e-south', 2.0, 0, -12.8, 'ground');
  addNode('g-e-aisle-s', 3.75, 0, -13.6, 'ground');
  addNode('g-e-aisle-n', 6.9, 0, -14.0, 'ground');
  addNode('g-e-aisle-m', 6.9, 0, -12.1, 'ground');

  link('g-mid', 'g-w-north');
  link('g-center', 'g-w-mid');
  link('g-w-mid', 'g-w-aisle-s');
  link('g-north', 'g-w-aisle-s');
  link('g-w-aisle-s', 'g-w-aisle-m');

  link('g-mid', 'g-e-north');
  link('g-center', 'g-e-south');
  link('g-e-south', 'g-e-aisle-s');
  link('g-north', 'g-e-aisle-s');
  link('g-e-aisle-s', 'g-e-aisle-n');
  link('g-e-aisle-n', 'g-e-aisle-m');

  // -------------------------------------------------------------------------
  // 3. Curved Left & Right Pearl-Marble Staircases (10 samples each, 0 -> 3.85m)
  // -------------------------------------------------------------------------
  addNode('g-stair-lead-l', -2.2, 0, -4.18, 'ground');
  addNode('g-stair-lead-r', 2.2, 0, -4.18, 'ground');
  link('g-south', 'g-stair-lead-l');
  link('g-south', 'g-stair-lead-r');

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
  addNode('b-w-mid', -7.05, 3.85, -12.25, 'balcony');
  addNode('b-w-nw', -7.05, 3.85, -15.3, 'balcony');
  addNode('b-n-west', -3.6, 3.85, -15.3, 'balcony');
  addNode('b-clock', 0, 3.85, -14.15, 'balcony');
  addNode('b-n-east', 3.6, 3.85, -15.3, 'balcony');
  addNode('b-e-ne', 7.05, 3.85, -15.3, 'balcony');
  addNode('b-e-mid', 7.05, 3.85, -12.25, 'balcony');

  link('b-w-nw', 'b-n-west');
  link('b-n-west', 'b-clock');
  link('b-clock', 'b-n-east');
  link('b-n-east', 'b-e-ne');

  // -------------------------------------------------------------------------
  // 5. All 9 Wing Doors & Unchanged 13.5m x 14.5m Suite Nav Graphs
  // -------------------------------------------------------------------------
  const doorAnchorMap = new Map(doorAnchors.map((a) => [a.actId, a]));

  for (const anchor of doorAnchors) {
    const [ax, , az] = anchor.worldPosition;
    const nx = Math.sin(anchor.rotY);
    const nz = Math.cos(anchor.rotY);
    const standOffDist = anchor.isUpperFloor ? 1.85 : 1.95;
    const standX = ax + nx * standOffDist;
    const standZ = az + nz * standOffDist;
    const doorNodeId = `door-${anchor.actId}`;
    const zone = anchor.isUpperFloor ? 'balcony' : 'ground';

    addNode(doorNodeId, standX, anchor.yBase, standZ, zone);
    doorTargetYawMap.set(anchor.actId, {
      yaw: Math.atan2(nx, nz),
      pitch: 0,
      nodeId: doorNodeId,
    });

    if (anchor.actId === 'act-1') {
      link('g-w-front', doorNodeId);
    } else if (anchor.actId === 'act-2') {
      link('g-e-aisle-s', doorNodeId);
      link('g-north', doorNodeId);
    } else if (anchor.actId === 'act-3') {
      link('b-n-east', doorNodeId);
      link('b-e-ne', doorNodeId);
      link('b-clock', doorNodeId);
    } else if (anchor.actId === 'act-4') {
      link('g-w-aisle-s', doorNodeId);
      link('g-north', doorNodeId);
    } else if (anchor.actId === 'act-5') {
      link('g-e-front', doorNodeId);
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

    if (suite.actId === 'act-3') {
      // Spacious 6.0m x 5.8m non-linear Study Room + offset right-side balcony (`+X` face) anchored to foyerEndPos
      const [fx, , fz] = suite.foyerEndPos;
      const studyClear = 'room-act3-sr';
      const studyBalDoor = 'room-act3-bal-door';
      const studyBalMid = 'room-act3-bal-mid';
      addNode(studyClear, fx + rightX * 0.65 + fwdX * 1.35, suite.roomFloorY, fz + rightZ * 0.65 + fwdZ * 1.35, rZone);
      addNode(studyBalDoor, fx + rightX * 2.05 + fwdX * 2.25, suite.roomFloorY, fz + rightZ * 2.05 + fwdZ * 2.25, rZone);
      addNode(studyBalMid, fx + rightX * 5.05 + fwdX * 2.55, suite.roomFloorY, fz + rightZ * 5.05 + fwdZ * 2.55, rZone);

      link(doorNodeId, threshId);
      link(threshId, foyerEndId);
      link(foyerEndId, entryId);
      link(entryId, studyClear);
      link(studyClear, studyBalDoor);
      link(studyBalDoor, studyBalMid);

      suiteSideHubMap.set(suite.actId, {
        entryId,
        frontRightId: studyClear,
        midRightId: studyBalDoor,
        backRightId: studyBalMid,
        backCenterId: studyBalMid,
      });
      continue;
    }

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

    if (suite.actId === 'act-2') {
      const swId = 'mem-ring-sw';
      const nwId = 'mem-ring-nw';
      const nMidId = 'mem-ring-n';
      const neId = 'mem-ring-ne';
      const eMidId = 'mem-ring-e';
      const seId = 'mem-ring-se';
      const sMidId = 'mem-ring-s';
      const addRing = (nid: string, rOff: number, fOff: number) => {
        addNode(
          nid,
          cx + rightX * rOff + fwdX * fOff,
          suite.roomFloorY,
          cz + rightZ * rOff + fwdZ * fOff,
          rZone
        );
      };
      addRing(swId, -4.5, -5.05);
      addRing(nwId, -4.5, 4.95);
      addRing(nMidId, 0, 4.95);
      addRing(neId, 4.05, 4.95);
      addRing(eMidId, 4.05, 0);
      addRing(seId, 4.05, -5.05);
      addRing(sMidId, 0, -5.05);

      link(entryId, swId);
      link(swId, nwId);
      link(nwId, nMidId);
      link(nMidId, neId);
      link(neId, eMidId);
      link(eMidId, seId);
      link(seId, sMidId);
      link(sMidId, swId);
    }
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
    if (wt.targetId === 'birthday-balloon') {
      const nodeId = `wt-${wt.targetId}`;
      addNode(nodeId, wt.standPos[0], wt.standPos[1], wt.standPos[2], 'ground');
      link(nodeId, 'g-vestibule');
      link(nodeId, 'g-south');
      continue;
    }

    const nodeId = `wt-${wt.targetId}`;
    const zone = wt.actId ? `room:${wt.actId}` : wt.floorY >= 3.2 ? 'balcony' : 'ground';
    addNode(nodeId, wt.standPos[0], wt.standPos[1], wt.standPos[2], zone);

    if (wt.actId) {
      if (wt.actId === 'act-3') {
        if (wt.targetId === 'room-act-3-lantern' || wt.targetId === 'room-act-3-letter') {
          link('room-entry-act-3', nodeId);
          link('room-act3-sr', nodeId);
        } else {
          link('room-act3-bal-door', nodeId);
          link('room-act3-bal-mid', nodeId);
        }
        continue;
      }

      if (wt.actId === 'act-2') {
        if (wt.targetId === 'room-act-2-video') {
          link('mem-ring-e', nodeId);
          link('mem-ring-se', nodeId);
          link('mem-ring-ne', nodeId);
        } else if (wt.targetId.endsWith('-mem-01') || wt.targetId.endsWith('-mem-02')) {
          link('mem-ring-sw', nodeId);
          link('mem-ring-nw', nodeId);
        } else if (wt.targetId.endsWith('-mem-03') || wt.targetId.endsWith('-mem-04')) {
          link('mem-ring-nw', nodeId);
          link('mem-ring-n', nodeId);
        } else if (wt.targetId.endsWith('-mem-05') || wt.targetId.endsWith('-mem-06')) {
          link('mem-ring-nw', nodeId);
          link('mem-ring-n', nodeId);
        } else if (wt.targetId.endsWith('-mem-07') || wt.targetId.endsWith('-mem-08')) {
          link('mem-ring-n', nodeId);
          link('mem-ring-ne', nodeId);
        } else if (wt.targetId.endsWith('-mem-09') || wt.targetId.endsWith('-mem-10')) {
          link('mem-ring-se', nodeId);
          link('mem-ring-s', nodeId);
        } else {
          link('mem-ring-s', nodeId);
          link('mem-ring-sw', nodeId);
          link('room-entry-act-2', nodeId);
        }
        continue;
      }
      const hubs = suiteSideHubMap.get(wt.actId);
      if (hubs) {
        if (wt.actId === 'act-1') {
          if (wt.targetId.endsWith('lib-reading-table')) {
            link(hubs.frontRightId, nodeId);
            link(hubs.midRightId, nodeId);
          } else {
            link(hubs.backRightId, nodeId);
            link(hubs.backCenterId, nodeId);
          }
        } else if (wt.targetId.endsWith('-frame-1')) {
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
      link('door-act-2', nodeId);
      link('door-act-4', nodeId);
    } else if (wt.targetId === 'hall-rear-left') {
      link('g-north', nodeId);
      link('door-act-4', nodeId);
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
  let activeCurve: THREE.CatmullRomCurve3 | null = null;
  let totalDist = 0;
  let walkedDist = 0;
  let walkElapsedSec = 0;
  let dwellElapsed = 0;
  let curX = 0;
  let curGroundY = 0;
  let groundVelY = 0;
  let curZ = 0;
  let curYaw = 0;
  let curPitch = 0;
  let finalYawRad = 0;
  let finalPitchRad = 0;
  let inMansion = false;
  let gateOpen = false;
  let activeDoorGate: {
    readonly actId: string;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly requiresCrossing: boolean;
    cleared: boolean;
  } | null = null;
  const openedDoorsSent = new Set<string>();
  const curvePosTmp = new three.Vector3();
  const curveTanTmp = new three.Vector3();
  let activeRoomBounds: RoomWalkBoundsSpec | null = null;
  let allowRoomExitCrossing = false;
  let lastEscortPlan: {
    readonly waypoints: readonly (readonly [number, number, number])[];
    readonly finalStandPos: readonly [number, number, number];
    readonly userStandPos: readonly [number, number, number];
  } | null = null;

  function inferZoneAtPosition(state: AutoWalkStartState): string {
    if (!state.insideMansion) return 'exterior';
    let bestSuiteActId: string | null = null;
    let bestSuiteDist = Infinity;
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
      const bestForThisSuite = Math.min(distCenter, distThresh, distFoyer);
      const floorMatched =
        Math.abs(state.groundY - suite.roomFloorY) <= 1.85 ||
        Math.abs(state.groundY - suite.hallFloorY) <= 1.85;
      if (
        (distCenter <= 8.5 || distThresh <= 3.6 || distFoyer <= 2.4) &&
        floorMatched &&
        bestForThisSuite < bestSuiteDist
      ) {
        bestSuiteDist = bestForThisSuite;
        bestSuiteActId = suite.actId;
      }
    }
    if (bestSuiteActId) {
      return `room:${bestSuiteActId}`;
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

  function solveShortestPath(
    startNodeId: string,
    goalNodeId: string,
    allowExtCross: boolean,
    restrictToZone?: string | null
  ): NavNode[] | null {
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
        const targetNode = nodes.get(edge.to);
        if (restrictToZone && targetNode && targetNode.zone !== restrictToZone && edge.to !== goalNodeId) {
          continue;
        }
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

  function pruneBackwardStartNodes(
    rawPath: NavNode[],
    start: AutoWalkStartState
  ): NavNode[] {
    const pruned = [...rawPath];
    while (pruned.length >= 2) {
      const n0 = pruned[0]!;
      const n1 = pruned[1]!;
      if (
        n0.zone === 'left-stair' ||
        n0.zone === 'right-stair' ||
        n0.id.startsWith('ext-stair-') ||
        n0.id.startsWith('thresh-')
      ) {
        break;
      }
      const dx0 = n0.x - start.x;
      const dz0 = n0.z - start.z;
      const d0 = Math.hypot(dx0, dz0);
      const dx1 = n1.x - start.x;
      const dz1 = n1.z - start.z;
      const d1 = Math.hypot(dx1, dz1);
      const dy0 = Math.abs(n0.y - start.groundY);
      if (dy0 > 0.55 || d1 < 0.05) break;

      const dot = d0 > 1e-4 ? (dx0 * dx1 + dz0 * dz1) / (d0 * d1) : -1;
      const isCloseRedundant = d0 < 0.65;
      const isBackwardLoop = d0 <= 2.65 && dot < 0.15;
      if (!isCloseRedundant && !isBackwardLoop) break;

      if (!physics.hasClearSegment(start.x, start.groundY, start.z, n1.x, n1.y, n1.z)) {
        break;
      }
      pruned.shift();
    }
    return pruned;
  }

  function resolveDoorGate(
    prunedPath: readonly NavNode[],
    targetKind: 'door' | 'frame' | 'clock' | 'gate',
    targetId: string,
    targetActId: string | null
  ) {
    // Check if path crosses a wing door threshold (`thresh-<actId>`) or approaches a wing door
    const crossedThresholdNode = prunedPath.find((n) => n.id.startsWith('thresh-') && n.doorActId);
    const gateActId = crossedThresholdNode?.doorActId ?? (targetKind === 'door' ? targetActId : null);
    if (gateActId) {
      const anchor = doorAnchorMap.get(gateActId);
      if (anchor) {
        return {
          actId: gateActId,
          x: anchor.worldPosition[0],
          y: anchor.yBase,
          z: anchor.worldPosition[2],
          requiresCrossing: Boolean(crossedThresholdNode) || targetId.startsWith('enter:') || targetId.startsWith('exit:'),
          cleared: false,
        };
      }
    }
    if (
      targetId === '__exit_to_garden__' ||
      prunedPath.some((n) => n.id === 'ext-threshold')
    ) {
      return {
        actId: '__main_gate__',
        x: 0,
        y: 0,
        z: portalZ,
        requiresCrossing: targetId === '__exit_to_garden__' || prunedPath.some((n) => n.id === 'ext-threshold'),
        cleared: false,
      };
    }
    return null;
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

    const cleanPath = pruneBackwardStartNodes(nodePath, start);
    const built: Waypoint[] = [
      { x: start.x, y: start.groundY, z: start.z },
    ];
    for (let idx = 0; idx < cleanPath.length; idx += 1) {
      const n = cleanPath[idx]!;
      const isLast = idx === cleanPath.length - 1;
      const last = built[built.length - 1]!;
      const d = Math.hypot(n.x - last.x, n.y - last.y, n.z - last.z);
      if (d > 0.24 || isLast) {
        if (isLast && d <= 0.12 && built.length > 1) {
          built[built.length - 1] = { x: n.x, y: n.y, z: n.z, doorActId: n.doorActId };
        } else {
          built.push({ x: n.x, y: n.y, z: n.z, doorActId: n.doorActId });
        }
      }
    }

    const curvePts = built.map((w) => new three.Vector3(w.x, w.y, w.z));
    if (curvePts.length >= 2) {
      activeCurve = new three.CatmullRomCurve3(curvePts, false, 'centripetal', 0.5);
      totalDist = Math.max(0.01, activeCurve.getLength());
    } else {
      activeCurve = null;
      totalDist = 0;
    }

    waypoints = built;
    walkedDist = 0;
    walkElapsedSec = 0;
    dwellElapsed = 0;
    curX = start.x;
    curGroundY = start.groundY;
    groundVelY = 0;
    curZ = start.z;
    // Start smoothly from the current camera angle without jumps, turning via shortestAngleDelta
    curYaw = start.yaw;
    curPitch = start.pitch;
    finalYawRad = wrapAngleRad(goalYaw);
    finalPitchRad = goalPitch;
    inMansion = start.insideMansion;
    gateOpen = start.gateOpenedByTap;
    activeTargetId = targetId;
    activeTargetKind = targetKind;
    activeTargetActId = targetActId;
    activeDoorGate = resolveDoorGate(cleanPath, targetKind, targetId, targetActId);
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
    return activatePath(nodePath, start, yawInward, 0, `enter:${actId}`, 'door', actId);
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
    return activatePath(nodePath, start, outwardYaw, 0, `exit:${actId}`, 'gate', actId);
  }

  function computeViewportFrameStandPos(
    target: WallTapTargetSpec,
    viewport?: { readonly fovDeg: number; readonly aspect: number; readonly outerWidth?: number; readonly outerHeight?: number }
  ): { readonly standPos: readonly [number, number, number]; readonly standDist: number } {
    const origDx = target.standPos[0] - target.targetPos[0];
    const origDz = target.standPos[2] - target.targetPos[2];
    const origDist = Math.max(0.5, Math.hypot(origDx, origDz));
    const nx = origDx / origDist;
    const nz = origDz / origDist;
    const effW = viewport?.outerWidth ?? target.outerWidth;
    const effH = viewport?.outerHeight ?? target.outerHeight;
    if (
      !viewport ||
      target.kind !== 'frame' ||
      target.targetId === 'birthday-balloon' ||
      !effW ||
      !effH
    ) {
      return { standPos: target.standPos, standDist: origDist };
    }
    const vFovRad = three.MathUtils.degToRad(Math.max(30, Math.min(95, viewport.fovDeg)));
    const halfTanV = Math.tan(vFovRad * 0.5);
    const halfTanH = halfTanV * Math.max(0.35, viewport.aspect);
    const totalW = effW + 0.28;
    const totalH = effH + 0.28;
    const distForWidth = (totalW * 0.5) / (halfTanH * 0.82);
    const distForHeight = (totalH * 0.5) / (halfTanV * 0.78);
    const desired = Math.max(1.65, distForWidth, distForHeight);
    const maxSafeClearance = physics.computeClearanceDistance(
      target.targetPos[0],
      target.floorY,
      target.targetPos[2],
      nx,
      nz,
      Math.max(origDist, 4.8)
    );
    const clampedDist = clamp(desired, 1.65, Math.max(1.65, maxSafeClearance));
    return {
      standDist: clampedDist,
      standPos: [
        target.targetPos[0] + nx * clampedDist,
        target.floorY,
        target.targetPos[2] + nz * clampedDist,
      ],
    };
  }

  function startWalkToWallTarget(
    targetId: string,
    start: AutoWalkStartState,
    viewport?: { readonly fovDeg: number; readonly aspect: number; readonly outerWidth?: number; readonly outerHeight?: number }
  ): WallTapTargetSpec | null {
    const target = wallTargetMap.get(targetId);
    if (!target) return null;
    const goalNodeId = targetId === 'clock' ? 'b-clock' : `wt-${targetId}`;
    const goalNode = nodes.get(goalNodeId);
    const dynamicStand = computeViewportFrameStandPos(target, viewport);
    if (goalNode && targetId !== 'clock') {
      const mutableNode = goalNode as { x: number; z: number };
      mutableNode.x = dynamicStand.standPos[0];
      mutableNode.z = dynamicStand.standPos[2];
    }
    const startNode = findBestStartNode(start);
    if (!startNode) return null;
    const restrictZone =
      activeRoomBounds && target.actId === activeRoomBounds.actId
        ? `room:${activeRoomBounds.actId}`
        : null;
    const nodePath = solveShortestPath(startNode.id, goalNodeId, start.gateOpenedByTap, restrictZone);
    if (!nodePath) return null;
    const finalPitch = target.kind === 'frame' && target.targetId !== 'birthday-balloon'
      ? 0
      : target.lookPitchRad;
    const resolvedTarget: WallTapTargetSpec = {
      ...target,
      standPos: dynamicStand.standPos,
      lookPitchRad: finalPitch,
    };
    const ok = activatePath(
      nodePath,
      start,
      resolvedTarget.lookYawRad,
      finalPitch,
      resolvedTarget.targetId,
      resolvedTarget.kind,
      resolvedTarget.actId ?? null
    );
    return ok ? resolvedTarget : null;
  }

  function startWalkToExteriorGate(start: AutoWalkStartState): boolean {
    if (start.insideMansion) return false;
    const startNode = findBestStartNode(start);
    if (!startNode) return false;
    const nodePath = solveShortestPath(startNode.id, 'ext-landing', false);
    if (!nodePath) return false;
    return activatePath(nodePath, start, 0, 0, '__gate__', 'gate', null);
  }

  function startWalkOutOfExteriorGate(start: AutoWalkStartState): boolean {
    const startNode = findBestStartNode(start);
    if (!startNode) return false;
    const nodePath = solveShortestPath(startNode.id, 'ext-stair-base', true);
    if (!nodePath) return false;
    return activatePath(nodePath, start, Math.PI, 0, '__exit_to_garden__', 'gate', null);
  }

  function setActiveRoomBounds(bounds: RoomWalkBoundsSpec | null, allowExitCrossing: boolean): void {
    activeRoomBounds = bounds;
    allowRoomExitCrossing = allowExitCrossing;
  }

  function cancel(): void {
    active = false;
    activeCurve = null;
    activeTargetId = null;
    activeTargetKind = null;
    activeTargetActId = null;
    activeDoorGate = null;
    waypoints = [];
  }

  function sampleCurve(distMeters: number): {
    x: number;
    y: number;
    z: number;
    dirX: number;
    dirZ: number;
  } {
    if (!activeCurve || totalDist <= 0.02) {
      const p = waypoints[waypoints.length - 1] ?? { x: curX, y: curGroundY, z: curZ };
      return { x: p.x, y: p.y, z: p.z, dirX: 0, dirZ: -1 };
    }
    const u = clamp(distMeters / totalDist, 0, 1);
    const lookU = clamp((distMeters + Math.min(1.15, totalDist * 0.15)) / totalDist, 0, 1);
    activeCurve.getPointAt(u, curvePosTmp);
    activeCurve.getTangentAt(lookU, curveTanTmp);
    const horizLen = Math.hypot(curveTanTmp.x, curveTanTmp.z);
    if (horizLen < 0.01) {
      activeCurve.getTangentAt(u, curveTanTmp);
    }
    const tanLen = Math.max(0.0001, Math.hypot(curveTanTmp.x, curveTanTmp.z));
    return {
      x: curvePosTmp.x,
      y: curvePosTmp.y,
      z: curvePosTmp.z,
      dirX: curveTanTmp.x / tanLen,
      dirZ: curveTanTmp.z / tanLen,
    };
  }

  function step(
    dtSec: number,
    options: {
      readonly onRequireDoorOpen: (actId: string) => void;
      readonly getDoorOpenProgress?: (actId: string) => number;
    }
  ): AutoWalkStepResult | null {
    if (!active) return null;

    const dt = clamp(dtSec, 0.001, 0.05);
    walkElapsedSec += dt;

    // Trigger door open automatically once within <= 2.8m of threshold (wing doors & main gate)
    if (activeDoorGate) {
      const distGateNow = Math.hypot(curX - activeDoorGate.x, curZ - activeDoorGate.z);
      if (
        !openedDoorsSent.has(activeDoorGate.actId) &&
        distGateNow <= 2.8 &&
        Math.abs(curGroundY - activeDoorGate.y) <= 1.35
      ) {
        openedDoorsSent.add(activeDoorGate.actId);
        options.onRequireDoorOpen(activeDoorGate.actId);
      }
    }

    for (const wp of waypoints) {
      if (wp.doorActId && !openedDoorsSent.has(wp.doorActId)) {
        if (Math.hypot(wp.x - curX, wp.z - curZ) <= 2.8) {
          openedDoorsSent.add(wp.doorActId);
          options.onRequireDoorOpen(wp.doorActId);
        }
      }
    }

    let speedScale = 1;
    if (totalDist > 0.35) {
      const accelT = clamp(walkElapsedSec / ACCEL_RAMP_SEC, 0, 1);
      const startEase = 0.22 + 0.78 * (accelT * accelT * (3 - 2 * accelT));
      const rem = totalDist - walkedDist;
      const decelZone = Math.min(1.85, totalDist * 0.35);
      const decelT = clamp(rem / Math.max(0.45, decelZone), 0, 1);
      const endEase = 0.16 + 0.84 * (decelT * decelT * (3 - 2 * decelT));
      speedScale = Math.min(startEase, endEase);
    }

    // Door-Clearance Gate: hold at ~1.25m standoff until doorOpenProgress >= 0.85 before crossing threshold
    let waitingForDoor = false;
    let nextWalkedDist = walkedDist;
    const movingRaw = walkedDist < totalDist - 0.015;
    if (movingRaw) {
      nextWalkedDist = Math.min(totalDist, walkedDist + WALK_SPEED_MPS * speedScale * dt);
      if (activeDoorGate && activeDoorGate.requiresCrossing && !activeDoorGate.cleared) {
        const doorProgress = options.getDoorOpenProgress?.(activeDoorGate.actId) ?? 1;
        if (doorProgress >= 0.85) {
          activeDoorGate.cleared = true;
        } else {
          const curGateDist = Math.hypot(curX - activeDoorGate.x, curZ - activeDoorGate.z);
          const candSample = sampleCurve(nextWalkedDist);
          const candGateDist = Math.hypot(candSample.x - activeDoorGate.x, candSample.z - activeDoorGate.z);
          if (Math.abs(curGroundY - activeDoorGate.y) <= 1.35 && (candGateDist <= 1.25 || curGateDist <= 1.28) && candGateDist <= curGateDist + 0.05) {
            waitingForDoor = true;
            if (!openedDoorsSent.has(activeDoorGate.actId)) {
              openedDoorsSent.add(activeDoorGate.actId);
              options.onRequireDoorOpen(activeDoorGate.actId);
            }
          }
        }
      }
    }

    const movingPos = movingRaw && !waitingForDoor;
    if (movingPos) {
      walkedDist = nextWalkedDist;
    } else if (!waitingForDoor) {
      dwellElapsed += dt;
    }

    const sampled = sampleCurve(walkedDist);
    let nextSampleX = sampled.x;
    let nextSampleZ = sampled.z;
    if (activeRoomBounds && activeTargetActId === activeRoomBounds.actId) {
      const allowExit =
        allowRoomExitCrossing ||
        activeTargetId === `exit:${activeRoomBounds.actId}` ||
        (options.getDoorOpenProgress?.(activeRoomBounds.actId) ?? 0) >= 0.85;
      const [clampedX, clampedZ] = clampWorldPointToRoomBounds(
        activeRoomBounds,
        nextSampleX,
        nextSampleZ,
        allowExit
      );
      if (Math.hypot(clampedX - nextSampleX, clampedZ - nextSampleZ) > 0.04) {
        nextSampleX = clampedX;
        nextSampleZ = clampedZ;
        // Stop cleanly at wall/door barrier instead of tunneling past
        walkedDist = totalDist;
      }
    }
    curX = nextSampleX;
    curZ = nextSampleZ;

    const sampledFloorY = physics.sampleGroundY(curX, sampled.y, curZ);
    const targetFloor =
      sampledFloorY !== null && Math.abs(sampledFloorY - sampled.y) <= 0.85
        ? sampledFloorY
        : sampled.y;

    // Critically damped vertical eye-height follower eliminates stair step-edge pop
    const kVert = VERTICAL_SPRING_OMEGA * VERTICAL_SPRING_OMEGA;
    const cVert = 2 * VERTICAL_SPRING_OMEGA;
    const ay = -kVert * (curGroundY - targetFloor) - cVert * groundVelY;
    groundVelY += ay * dt;
    curGroundY += groundVelY * dt;

    if (!inMansion && gateOpen && curZ <= portalZ - 0.2 && curGroundY >= -0.45) {
      inMansion = true;
    } else if (inMansion && gateOpen && curZ > portalZ + 0.18 && curGroundY < 0.45) {
      inMansion = false;
    }

    const remainingDist = Math.max(0, totalDist - walkedDist);
    const travelYaw = waitingForDoor && activeDoorGate
      ? Math.atan2(-(activeDoorGate.x - curX), -(activeDoorGate.z - curZ))
      : Math.hypot(sampled.dirX, sampled.dirZ) > 0.05
        ? Math.atan2(-sampled.dirX, -sampled.dirZ)
        : curYaw;
    const blendT = waitingForDoor
      ? 0
      : totalDist <= 0.35
        ? 1
        : clamp(1 - remainingDist / 2.0, 0, 1);
    const blendEase = blendT * blendT * (3 - 2 * blendT);
    const desiredYaw = travelYaw + shortestAngleDelta(travelYaw, finalYawRad) * blendEase;
    const desiredPitch = finalPitchRad === 0 ? 0 : finalPitchRad * Math.min(1, blendEase * 1.15);

    const yawDelta = shortestAngleDelta(curYaw, desiredYaw);
    const pitchDelta = desiredPitch - curPitch;
    const yawRate = 1 - Math.exp(-dt * (blendT > 0.65 ? 8.5 : GAZE_LOOKAHEAD_LAMBDA));
    const pitchRate = 1 - Math.exp(-dt * 8.0);
    curYaw += yawDelta * yawRate;
    curPitch += pitchDelta * pitchRate;

    const headBob = movingPos ? Math.sin(walkedDist * 3.8) * 0.014 * speedScale : 0;
    const yawAligned = Math.abs(shortestAngleDelta(curYaw, finalYawRad)) < 0.045;
    const pitchAligned = Math.abs(curPitch - finalPitchRad) < 0.045;
    const arrived = !movingRaw && !waitingForDoor && ((yawAligned && pitchAligned) || dwellElapsed >= 0.42);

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
      curYaw += shortestAngleDelta(curYaw, finalYawRad);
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
    startWalkOutOfExteriorGate,
    cancel,
    setActiveRoomBounds,
    isActive: () => active,
    getTargetId: () => activeTargetId,
    getLastEscortPlan: () => lastEscortPlan,
    step,
  };
}
