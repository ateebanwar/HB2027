import type * as THREE from 'three';
import {
  DEFAULT_MEMORY_GALLERY_MANIFEST,
  flattenMemoryFrames,
} from '@core/contracts/memory-gallery';
import { PALACE_PHOTO_FRAME_MANIFEST } from '@core/contracts/photo-frames';
import type { SpatialStreamZone, WingDoorAnchor } from '@core/contracts/three-stage';
import type { ThreeNamespace } from '../loader';
import {
  MEMORY_GALLERY_LOCAL_SLOTS,
  MEMORY_VIDEO_LOCAL_SLOT,
} from './memory-gallery-layout';

export type RoomZoneId = Exclude<SpatialStreamZone, 'EXTERIOR_ESTATE' | 'GRAND_HALL'>;

export interface HallDoorPlacement {
  readonly actId: string;
  readonly roomId: RoomZoneId;
  readonly titleUrdu: string;
  readonly x: number;
  readonly yBase: number;
  readonly z: number;
  readonly rotY: number;
  readonly scale: number;
  readonly isUpperFloor: boolean;
}

export interface MansionHallDoorSpec extends WingDoorAnchor {
  readonly roomId: RoomZoneId;
  readonly isUpperFloor: boolean;
  readonly yBase: number;
  readonly rotY: number;
  readonly slotIndex: number;
  readonly scale: number;
}

export interface SuiteNavDescriptor {
  readonly actId: string;
  readonly roomId: RoomZoneId;
  readonly hallFloorY: number;
  readonly roomFloorY: number;
  readonly doorThresholdPos: readonly [number, number, number];
  readonly foyerEndPos: readonly [number, number, number];
  readonly roomCenterPos: readonly [number, number, number];
}

export interface WallTapTargetSpec {
  readonly targetId: string;
  readonly kind: 'door' | 'frame' | 'clock' | 'gate';
  readonly actId?: string;
  readonly titleUrdu: string;
  readonly floorY: number;
  readonly standPos: readonly [number, number, number];
  readonly targetPos: readonly [number, number, number];
  readonly lookYawRad: number;
  readonly lookPitchRad: number;
  readonly roomFloorY?: number;
}

export interface RoomFramePlacementSpec {
  readonly slotId: string;
  readonly actId?: string;
  readonly pos: readonly [number, number, number];
  readonly rotY: number;
  readonly width: number;
  readonly height: number;
  readonly floorY: number;
}

export const EYE_HEIGHT_M = 1.65;
export const SUITE_WIDTH = 13.5;
export const SUITE_DEPTH = 14.5;
export const SUITE_HEIGHT = 5.0;

export const HALL_DOOR_PLACEMENTS: readonly HallDoorPlacement[] = [
  { actId: 'act-1', roomId: 'ROOM_1', titleUrdu: 'بابِ اول — طلوعِ سحر', x: -8.8, yBase: 0.0, z: -8.4, rotY: Math.PI * 0.5, scale: 0.92, isUpperFloor: false },
  { actId: 'act-2', roomId: 'ROOM_2', titleUrdu: 'بابِ دوم — کہکشاں', x: 8.8, yBase: 0.0, z: -9.8, rotY: -Math.PI * 0.5, scale: 0.92, isUpperFloor: false },
  { actId: 'act-3', roomId: 'ROOM_3', titleUrdu: 'بابِ سوم — آئینہ خانہ', x: 0.0, yBase: 0.12, z: -16.78, rotY: 0.0, scale: 1.04, isUpperFloor: false },
  { actId: 'act-4', roomId: 'ROOM_4', titleUrdu: 'بابِ چہارم — صدائے گمشدہ', x: -8.8, yBase: 0.0, z: -13.6, rotY: Math.PI * 0.5, scale: 0.92, isUpperFloor: false },
  { actId: 'act-5', roomId: 'ROOM_5', titleUrdu: 'بابِ پنجم — عرشِ نور', x: 8.8, yBase: 0.0, z: -14.4, rotY: -Math.PI * 0.5, scale: 0.92, isUpperFloor: false },
  { actId: 'upper-1', roomId: 'ROOM_6', titleUrdu: 'بالاخانہ — خلوتِ سحر', x: -8.8, yBase: 3.85, z: -9.6, rotY: Math.PI * 0.5, scale: 0.88, isUpperFloor: true },
  { actId: 'upper-2', roomId: 'ROOM_7', titleUrdu: 'بالاخانہ — ایوانِ مہتاب', x: -8.8, yBase: 3.85, z: -14.0, rotY: Math.PI * 0.5, scale: 0.88, isUpperFloor: true },
  { actId: 'upper-3', roomId: 'ROOM_8', titleUrdu: 'بالاخانہ — دیوانِ خاص', x: 8.8, yBase: 3.85, z: -9.6, rotY: -Math.PI * 0.5, scale: 0.88, isUpperFloor: true },
  { actId: 'upper-4', roomId: 'ROOM_9', titleUrdu: 'بالاخانہ — حجرۂ نور', x: 8.8, yBase: 3.85, z: -14.0, rotY: -Math.PI * 0.5, scale: 0.88, isUpperFloor: true },
];

export const ROOM_ID_BY_ACT_ID: Readonly<Record<string, RoomZoneId>> = Object.fromEntries(
  HALL_DOOR_PLACEMENTS.map((d) => [d.actId, d.roomId])
) as Record<string, RoomZoneId>;

export const ACT_ID_BY_ROOM_ID: Readonly<Record<RoomZoneId, string>> = Object.fromEntries(
  HALL_DOOR_PLACEMENTS.map((d) => [d.roomId, d.actId])
) as Record<RoomZoneId, string>;

export const SUITE_LATERAL_OFFSETS: Readonly<Record<string, number>> = {
  'act-1': -5.6,
  'act-4': 5.6,
  'act-2': 5.4,
  'act-5': -5.4,
  'act-3': 0,
  'upper-1': -5.6,
  'upper-2': 5.6,
  'upper-3': 5.6,
  'upper-4': -5.6,
};

const GROUND_DOOR_ZS = HALL_DOOR_PLACEMENTS.filter((d) => !d.isUpperFloor).map((d) => d.z);
export const DOOR_DEPTH_SPREAD_Z = Math.max(...GROUND_DOOR_ZS) - Math.min(...GROUND_DOOR_ZS);

export const HALL_FRAME_SPECS: readonly RoomFramePlacementSpec[] = [
  { slotId: 'hall-entrance-left', pos: [-4.4, 1.82, 2.48], rotY: Math.PI, width: 1.48, height: 1.2, floorY: 0 },
  { slotId: 'hall-entrance-right', pos: [4.4, 1.82, 2.48], rotY: Math.PI, width: 1.48, height: 1.2, floorY: 0 },
  { slotId: 'hall-west-1', pos: [-8.76, 1.85, -11.0], rotY: Math.PI * 0.5, width: 1.48, height: 1.2, floorY: 0 },
  { slotId: 'hall-west-2', pos: [-8.76, 5.45, -11.8], rotY: Math.PI * 0.5, width: 1.56, height: 1.24, floorY: 3.85 },
  { slotId: 'hall-east-1', pos: [8.76, 2.65, -12.1], rotY: -Math.PI * 0.5, width: 1.45, height: 1.15, floorY: 0 },
  { slotId: 'hall-east-2', pos: [8.76, 5.45, -11.8], rotY: -Math.PI * 0.5, width: 1.56, height: 1.24, floorY: 3.85 },
  { slotId: 'hall-rear-left', pos: [-4.2, 1.85, -16.75], rotY: 0, width: 1.62, height: 1.28, floorY: 0 },
  { slotId: 'hall-rear-right', pos: [5.4, 1.85, -16.75], rotY: 0, width: 1.62, height: 1.28, floorY: 0 },
];

export function computeHallDoorAnchors(floorOffsetY = 0): MansionHallDoorSpec[] {
  return HALL_DOOR_PLACEMENTS.map((p, slotIndex) => {
    const sinR = Math.sin(p.rotY);
    const cosR = Math.cos(p.rotY);
    const standOff = p.isUpperFloor ? 2.4 : 3.1 * p.scale;
    const eyeY = floorOffsetY + (p.isUpperFloor ? 5.45 : 1.65);
    return {
      actId: p.actId,
      roomId: p.roomId,
      titleUrdu: p.titleUrdu,
      isUpperFloor: p.isUpperFloor,
      yBase: p.yBase,
      rotY: p.rotY,
      slotIndex,
      scale: p.scale,
      worldPosition: [p.x, floorOffsetY + p.yBase + 1.75 * p.scale, p.z] as const,
      focusTarget: [
        Number((p.x + sinR * standOff).toFixed(2)),
        eyeY,
        Number((p.z + cosR * standOff).toFixed(2)),
      ] as const,
    };
  });
}

function applyRotYAndPos(
  x: number,
  y: number,
  z: number,
  ox: number,
  oy: number,
  oz: number,
  rotY: number
): readonly [number, number, number] {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return [ox + c * x + s * z, oy + y, oz - s * x + c * z];
}

export function computeSuiteNavDescriptor(door: HallDoorPlacement): SuiteNavDescriptor {
  const isUpper = door.yBase > 1.0;
  const isSideDoor = Math.abs(door.x) > 8.0;
  const foyerDepth = isSideDoor ? 3.0 : 0.0;
  const suiteFloorRelY = isUpper ? 1.4 : 0.0;
  const worldRoomFloorY = door.yBase + suiteFloorRelY;
  const lateralX = SUITE_LATERAL_OFFSETS[door.actId] ?? 0;

  const sinD = Math.sin(door.rotY);
  const cosD = Math.cos(door.rotY);
  const rx = door.x - sinD * 0.28;
  const ry = door.yBase;
  const rz = door.z - cosD * 0.28;

  const [sx, sy, sz] = applyRotYAndPos(lateralX, suiteFloorRelY, -foyerDepth, rx, ry, rz, door.rotY);
  const midZ = -SUITE_DEPTH * 0.5;
  const doorLocalXInSuite = -lateralX;

  return {
    actId: door.actId,
    roomId: door.roomId,
    hallFloorY: door.yBase,
    roomFloorY: worldRoomFloorY,
    doorThresholdPos: applyRotYAndPos(0, 0, -0.6, rx, ry, rz, door.rotY),
    foyerEndPos: applyRotYAndPos(doorLocalXInSuite, 0, -0.9, sx, sy, sz, door.rotY),
    roomCenterPos: applyRotYAndPos(0, 0, midZ, sx, sy, sz, door.rotY),
  };
}

export function computeAllSuiteNavDescriptors(): SuiteNavDescriptor[] {
  return HALL_DOOR_PLACEMENTS.map((d) => computeSuiteNavDescriptor(d));
}

export function computeStaticWallTapTargets(floorOffsetY = 0): WallTapTargetSpec[] {
  const manifestMap = new Map(PALACE_PHOTO_FRAME_MANIFEST.map((m) => [m.slotId, m]));
  const targets: WallTapTargetSpec[] = [];
  const clockX = 0;
  const clockY = 6.15;
  const clockZ = -16.66;
  const groundClockX = 2.8;
  const groundClockY = 2.25;
  const groundClockZ = -16.66;

  targets.push({
    targetId: 'clock',
    kind: 'clock',
    titleUrdu: 'دیوار گھڑی — اصل وقت',
    floorY: 3.85 + floorOffsetY,
    standPos: [0, 3.85 + floorOffsetY, -14.15],
    targetPos: [clockX, clockY + floorOffsetY, clockZ],
    lookYawRad: 0,
    lookPitchRad: Math.atan2(clockY - (3.85 + EYE_HEIGHT_M), Math.abs(clockZ - -14.15)),
  });

  targets.push({
    targetId: 'ground-clock',
    kind: 'clock',
    titleUrdu: 'زمینی گھڑی — اصل وقت',
    floorY: floorOffsetY,
    standPos: [groundClockX, floorOffsetY, -14.4],
    targetPos: [groundClockX, groundClockY + floorOffsetY, groundClockZ],
    lookYawRad: 0,
    lookPitchRad: Math.atan2(groundClockY - EYE_HEIGHT_M, Math.abs(groundClockZ - -14.4)),
  });

  targets.push({
    targetId: 'entrance-exit',
    kind: 'gate',
    titleUrdu: 'صدر دروازہ — واپسی',
    floorY: floorOffsetY,
    standPos: [0, floorOffsetY, 0.85],
    targetPos: [0, 1.85 + floorOffsetY, 3.15],
    lookYawRad: Math.PI,
    lookPitchRad: 0.04,
  });

  targets.push({
    targetId: 'birthday-balloon',
    kind: 'frame',
    titleUrdu: 'رُخسار — سالگرہ مبارک',
    floorY: floorOffsetY,
    standPos: [0, floorOffsetY, -0.9],
    targetPos: [0, 2.02 + floorOffsetY, -3.35],
    lookYawRad: 0,
    lookPitchRad: 0.14,
  });

  for (const spec of HALL_FRAME_SPECS) {
    const normalX = Math.sin(spec.rotY);
    const normalZ = Math.cos(spec.rotY);
    const standDist = 1.65;
    targets.push({
      targetId: spec.slotId,
      kind: 'frame',
      titleUrdu: manifestMap.get(spec.slotId)?.title ?? 'سنہری تصویر',
      floorY: spec.floorY + floorOffsetY,
      standPos: [
        spec.pos[0] + normalX * standDist,
        spec.floorY + floorOffsetY,
        spec.pos[2] + normalZ * standDist,
      ],
      targetPos: [spec.pos[0], spec.pos[1] + floorOffsetY, spec.pos[2]],
      lookYawRad: Math.atan2(normalX, normalZ),
      lookPitchRad: Math.atan2(spec.pos[1] - (spec.floorY + EYE_HEIGHT_M), standDist),
    });
  }

  for (const door of HALL_DOOR_PLACEMENTS) {
    const suite = computeSuiteNavDescriptor(door);
    const isUpper = door.yBase > 1.0;
    const isSideDoor = Math.abs(door.x) > 8.0;
    const foyerDepth = isSideDoor ? 3.0 : 0.0;
    const suiteFloorRelY = isUpper ? 1.4 : 0.0;
    const lateralX = SUITE_LATERAL_OFFSETS[door.actId] ?? 0;
    const sinD = Math.sin(door.rotY);
    const cosD = Math.cos(door.rotY);
    const rx = door.x - sinD * 0.28;
    const ry = door.yBase + floorOffsetY;
    const rz = door.z - cosD * 0.28;
    const [sx, sy, sz] = applyRotYAndPos(lateralX, suiteFloorRelY, -foyerDepth, rx, ry, rz, door.rotY);
    const midZ = -SUITE_DEPTH * 0.5;
    const halfW = SUITE_WIDTH * 0.5;

    if (door.actId === 'act-2') {
      const memEntries = flattenMemoryFrames(DEFAULT_MEMORY_GALLERY_MANIFEST);
      for (let mIdx = 0; mIdx < MEMORY_GALLERY_LOCAL_SLOTS.length; mIdx += 1) {
        const slot = MEMORY_GALLERY_LOCAL_SLOTS[mIdx]!;
        const entry = memEntries[mIdx];
        const worldPos = applyRotYAndPos(slot.lx, slot.ly, slot.lz, sx, sy, sz, door.rotY);
        const rotY = door.rotY + slot.lRotY;
        const normalX = Math.sin(rotY);
        const normalZ = Math.cos(rotY);
        const standDist = 2.02;
        targets.push({
          targetId: `room-act-2-${slot.id}`,
          kind: 'frame',
          actId: door.actId,
          titleUrdu: entry?.titleUrdu ?? 'یادوں کی تصویر',
          floorY: suite.roomFloorY + floorOffsetY,
          standPos: [
            worldPos[0] + normalX * standDist,
            suite.roomFloorY + floorOffsetY,
            worldPos[2] + normalZ * standDist,
          ],
          targetPos: worldPos,
          lookYawRad: Math.atan2(normalX, normalZ),
          lookPitchRad: Math.atan2(
            1.44 - (suite.roomFloorY + floorOffsetY + EYE_HEIGHT_M),
            standDist
          ),
          roomFloorY: suite.roomFloorY + floorOffsetY,
        });
      }

      const vPos = applyRotYAndPos(
        MEMORY_VIDEO_LOCAL_SLOT.lx,
        MEMORY_VIDEO_LOCAL_SLOT.ly,
        MEMORY_VIDEO_LOCAL_SLOT.lz,
        sx,
        sy,
        sz,
        door.rotY
      );
      const vRotY = door.rotY + MEMORY_VIDEO_LOCAL_SLOT.lRotY;
      const vNormX = Math.sin(vRotY);
      const vNormZ = Math.cos(vRotY);
      const vStandDist = 2.85;
      targets.push({
        targetId: 'room-act-2-video',
        kind: 'frame',
        actId: door.actId,
        titleUrdu: 'چلتی یادوں کا پردہ',
        floorY: suite.roomFloorY + floorOffsetY,
        standPos: [
          vPos[0] + vNormX * vStandDist,
          suite.roomFloorY + floorOffsetY,
          vPos[2] + vNormZ * vStandDist,
        ],
        targetPos: vPos,
        lookYawRad: Math.atan2(vNormX, vNormZ),
        lookPitchRad: Math.atan2(
          1.56 - (suite.roomFloorY + floorOffsetY + EYE_HEIGHT_M),
          vStandDist
        ),
        roomFloorY: suite.roomFloorY + floorOffsetY,
      });
      continue;
    }

    const frameDefs: readonly { slotId: string; lx: number; ly: number; lz: number; lRotY: number }[] = [
      { slotId: `room-${door.actId}-frame-1`, lx: 0, ly: 2.05, lz: -SUITE_DEPTH + 0.05, lRotY: 0 },
      { slotId: `room-${door.actId}-frame-2`, lx: halfW - 0.05, ly: 2.05, lz: midZ, lRotY: -Math.PI * 0.5 },
    ];
    for (const f of frameDefs) {
      const worldPos = applyRotYAndPos(f.lx, f.ly, f.lz, sx, sy, sz, door.rotY);
      const rotY = door.rotY + f.lRotY;
      const normalX = Math.sin(rotY);
      const normalZ = Math.cos(rotY);
      const standDist = 1.65;
      targets.push({
        targetId: f.slotId,
        kind: 'frame',
        actId: door.actId,
        titleUrdu: manifestMap.get(f.slotId)?.title ?? 'سنہری تصویر',
        floorY: suite.roomFloorY + floorOffsetY,
        standPos: [
          worldPos[0] + normalX * standDist,
          suite.roomFloorY + floorOffsetY,
          worldPos[2] + normalZ * standDist,
        ],
        targetPos: worldPos,
        lookYawRad: Math.atan2(normalX, normalZ),
        lookPitchRad: Math.atan2(worldPos[1] - (suite.roomFloorY + floorOffsetY + EYE_HEIGHT_M), standDist),
        roomFloorY: suite.roomFloorY + floorOffsetY,
      });
    }
  }

  return targets;
}

export interface DoorThresholdMetrics {
  readonly signedHallDist: number;
  readonly lateralDist: number;
  readonly sameFloorRange: boolean;
}

/**
 * Signed distance from a doorway plane along its outward hall-facing normal:
 * `> 0` is hall side, `< 0` is room/foyer interior side.
 */
export function evaluateDoorThreshold(
  door: HallDoorPlacement,
  camX: number,
  camGroundY: number,
  camZ: number
): DoorThresholdMetrics {
  const sinD = Math.sin(door.rotY);
  const cosD = Math.cos(door.rotY);
  const dx = camX - door.x;
  const dz = camZ - door.z;
  const signedHallDist = dx * sinD + dz * cosD;
  const lateralDist = Math.abs(dx * cosD - dz * sinD);
  const sameFloorRange = camGroundY >= door.yBase - 0.65 && camGroundY <= door.yBase + 5.75;
  return { signedHallDist, lateralDist, sameFloorRange };
}

export function createLeftStairSpline(three: ThreeNamespace): THREE.CatmullRomCurve3 {
  return new three.CatmullRomCurve3([
    new three.Vector3(-3.2, 0.0, 0.35),
    new three.Vector3(-6.0, 1.18, -1.35),
    new three.Vector3(-7.45, 2.58, -4.45),
    new three.Vector3(-7.45, 3.85, -7.8),
  ]);
}
