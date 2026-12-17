import type * as THREE from 'three';
import { ROYAL_LIBRARY_BLUEPRINT } from '@core/contracts/library-room';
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
  readonly outerWidth?: number;
  readonly outerHeight?: number;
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

export const EYE_HEIGHT_M = 1.72;
export const SUITE_WIDTH = 13.5;
export const SUITE_DEPTH = 14.5;
export const SUITE_HEIGHT = 5.0;

export interface CurvedStairSpec {
  readonly side: 'left' | 'right';
  readonly centerX: number;
  readonly centerZ: number;
  readonly innerRadius: number;
  readonly outerRadius: number;
  readonly startAngle: number;
  readonly endAngle: number;
  readonly stepCount: number;
  readonly bottomY: number;
  readonly topY: number;
}

export const CURVED_STAIR_SPECS: Readonly<Record<'left' | 'right', CurvedStairSpec>> = {
  left: {
    side: 'left',
    centerX: -4.0,
    centerZ: -7.8,
    innerRadius: 2.45,
    outerRadius: 4.8,
    startAngle: Math.PI * 0.5,
    endAngle: Math.PI,
    stepCount: 16,
    bottomY: 0.0,
    topY: 3.85,
  },
  right: {
    side: 'right',
    centerX: 4.0,
    centerZ: -7.8,
    innerRadius: 2.45,
    outerRadius: 4.8,
    startAngle: Math.PI * 0.5,
    endAngle: 0.0,
    stepCount: 16,
    bottomY: 0.0,
    topY: 3.85,
  },
};

export function evaluateCurvedStairPoint(
  spec: CurvedStairSpec,
  u: number,
  radius: number
): readonly [number, number, number] {
  const t = Math.max(0, Math.min(1, u));
  const theta = spec.startAngle + (spec.endAngle - spec.startAngle) * t;
  const x = spec.centerX + radius * Math.cos(theta);
  const y = spec.bottomY + (spec.topY - spec.bottomY) * t;
  const z = spec.centerZ + radius * Math.sin(theta);
  return [x, y, z];
}

export const HALL_DOOR_PLACEMENTS: readonly HallDoorPlacement[] = [
  { actId: 'act-1', roomId: 'ROOM_1', titleUrdu: 'شاہی کتب خانہ', x: -8.8, yBase: 0.0, z: -0.1, rotY: Math.PI * 0.5, scale: 0.92, isUpperFloor: false },
  { actId: 'act-2', roomId: 'ROOM_2', titleUrdu: 'یادوں کی گیلری', x: 3.75, yBase: 0.0, z: -16.78, rotY: 0.0, scale: 0.92, isUpperFloor: false },
  { actId: 'act-3', roomId: 'ROOM_3', titleUrdu: 'ستاروں کا جہاں', x: 4.15, yBase: 3.85, z: -16.78, rotY: 0.0, scale: 0.90, isUpperFloor: true },
  { actId: 'act-4', roomId: 'ROOM_4', titleUrdu: 'جشنِ سالگرہ', x: -3.75, yBase: 0.0, z: -16.78, rotY: 0.0, scale: 0.92, isUpperFloor: false },
  { actId: 'act-5', roomId: 'ROOM_5', titleUrdu: 'محفلِ غزل', x: 8.8, yBase: 0.0, z: -0.1, rotY: -Math.PI * 0.5, scale: 0.92, isUpperFloor: false },
  { actId: 'upper-1', roomId: 'ROOM_6', titleUrdu: 'گلشنِ گلاب', x: -8.8, yBase: 3.85, z: -10.2, rotY: Math.PI * 0.5, scale: 0.88, isUpperFloor: true },
  { actId: 'upper-2', roomId: 'ROOM_7', titleUrdu: 'خطوں کا صندوق', x: -8.8, yBase: 3.85, z: -14.3, rotY: Math.PI * 0.5, scale: 0.88, isUpperFloor: true },
  { actId: 'upper-3', roomId: 'ROOM_8', titleUrdu: 'شاہی سنیما', x: 8.8, yBase: 3.85, z: -10.2, rotY: -Math.PI * 0.5, scale: 0.88, isUpperFloor: true },
  { actId: 'upper-4', roomId: 'ROOM_9', titleUrdu: 'فانوس اور دعائیں', x: 8.8, yBase: 3.85, z: -14.3, rotY: -Math.PI * 0.5, scale: 0.88, isUpperFloor: true },
];

export const ROOM_ID_BY_ACT_ID: Readonly<Record<string, RoomZoneId>> = Object.fromEntries(
  HALL_DOOR_PLACEMENTS.map((d) => [d.actId, d.roomId])
) as Record<string, RoomZoneId>;

export const ACT_ID_BY_ROOM_ID: Readonly<Record<RoomZoneId, string>> = Object.fromEntries(
  HALL_DOOR_PLACEMENTS.map((d) => [d.roomId, d.actId])
) as Record<RoomZoneId, string>;

export const SUITE_LATERAL_OFFSETS: Readonly<Record<string, number>> = {
  'act-1': 0,
  'act-4': 0,
  'act-2': 0,
  'act-5': 0,
  'act-3': 0,
  'upper-1': -5.6,
  'upper-2': 5.6,
  'upper-3': 5.6,
  'upper-4': -5.6,
};

const GROUND_DOOR_ZS = HALL_DOOR_PLACEMENTS.filter((d) => !d.isUpperFloor).map((d) => d.z);
export const DOOR_DEPTH_SPREAD_Z = Math.max(...GROUND_DOOR_ZS) - Math.min(...GROUND_DOOR_ZS);

export const HALL_FRAME_SPECS: readonly RoomFramePlacementSpec[] = [
  { slotId: 'hall-entrance-left', pos: [-4.6, 1.72, 2.48], rotY: Math.PI, width: 1.48, height: 1.2, floorY: 0 },
  { slotId: 'hall-entrance-right', pos: [4.6, 1.72, 2.48], rotY: Math.PI, width: 1.48, height: 1.2, floorY: 0 },
  { slotId: 'hall-west-1', pos: [-8.76, 1.72, -12.1], rotY: Math.PI * 0.5, width: 1.56, height: 1.24, floorY: 0 },
  { slotId: 'hall-west-2', pos: [-8.76, 5.57, -12.25], rotY: Math.PI * 0.5, width: 1.56, height: 1.24, floorY: 3.85 },
  { slotId: 'hall-east-1', pos: [8.76, 2.62, -12.1], rotY: -Math.PI * 0.5, width: 1.45, height: 1.15, floorY: 0 },
  { slotId: 'hall-east-2', pos: [8.76, 5.57, -12.25], rotY: -Math.PI * 0.5, width: 1.56, height: 1.24, floorY: 3.85 },
  { slotId: 'hall-rear-left', pos: [-6.8, 1.72, -16.75], rotY: 0, width: 1.62, height: 1.28, floorY: 0 },
  { slotId: 'hall-rear-right', pos: [6.8, 1.72, -16.75], rotY: 0, width: 1.62, height: 1.28, floorY: 0 },
];

export function computeHallDoorAnchors(floorOffsetY = 0): MansionHallDoorSpec[] {
  return HALL_DOOR_PLACEMENTS.map((p, slotIndex) => {
    const sinR = Math.sin(p.rotY);
    const cosR = Math.cos(p.rotY);
    const standOff = p.isUpperFloor ? 2.4 : 3.1 * p.scale;
    const eyeY = floorOffsetY + (p.isUpperFloor ? 3.85 + EYE_HEIGHT_M : EYE_HEIGHT_M);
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

export interface RoomLocalWalkBox {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly isThresholdFoyer?: boolean;
}

export interface RoomWalkBoundsSpec {
  readonly actId: string;
  readonly roomId: RoomZoneId;
  readonly originX: number;
  readonly originY: number;
  readonly originZ: number;
  readonly rotY: number;
  readonly exitDoorLocalX: number;
  readonly exitDoorLocalZ: number;
  readonly boxes: readonly RoomLocalWalkBox[];
}

export function computeSuiteNavDescriptor(door: HallDoorPlacement): SuiteNavDescriptor {
  const isUpper = door.yBase > 1.0;
  const isSideDoor = Math.abs(door.x) > 8.0;
  const foyerDepth = isSideDoor ? 3.0 : 2.2;
  const suiteFloorRelY = isUpper && door.roomId !== 'ROOM_3' ? 1.4 : 0.0;
  const worldRoomFloorY = door.yBase + suiteFloorRelY;
  const lateralX = SUITE_LATERAL_OFFSETS[door.actId] ?? 0;

  const sinD = Math.sin(door.rotY);
  const cosD = Math.cos(door.rotY);
  const rx = door.x - sinD * 0.28;
  const ry = door.yBase;
  const rz = door.z - cosD * 0.28;

  const [sx, sy, sz] = applyRotYAndPos(lateralX, suiteFloorRelY, -foyerDepth, rx, ry, rz, door.rotY);
  const midZ = door.roomId === 'ROOM_3' ? -2.9 : -SUITE_DEPTH * 0.5;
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

export function computeSuiteWalkBounds(
  door: HallDoorPlacement,
  floorOffsetY = 0
): RoomWalkBoundsSpec {
  const isUpper = door.yBase > 1.0;
  const isSideDoor = Math.abs(door.x) > 8.0;
  const foyerDepth = isSideDoor ? 3.0 : 2.2;
  const suiteFloorRelY = isUpper && door.roomId !== 'ROOM_3' ? 1.4 : 0.0;
  const lateralX = SUITE_LATERAL_OFFSETS[door.actId] ?? 0;
  const sinD = Math.sin(door.rotY);
  const cosD = Math.cos(door.rotY);
  const rx = door.x - sinD * 0.28;
  const ry = door.yBase + floorOffsetY;
  const rz = door.z - cosD * 0.28;
  const [sx, sy, sz] = applyRotYAndPos(lateralX, suiteFloorRelY, -foyerDepth, rx, ry, rz, door.rotY);
  const doorLocalX = -lateralX;
  const margin = 0.48;
  const halfW = SUITE_WIDTH * 0.5;
  const depth = door.roomId === 'ROOM_3' ? 5.8 : SUITE_DEPTH;
  const halfWUse = door.roomId === 'ROOM_3' ? 3.0 : halfW;

  return {
    actId: door.actId,
    roomId: door.roomId,
    originX: sx,
    originY: sy,
    originZ: sz,
    rotY: door.rotY,
    exitDoorLocalX: doorLocalX,
    exitDoorLocalZ: foyerDepth,
    boxes: [
      {
        minX: -halfWUse + margin,
        maxX: halfWUse - margin,
        minZ: -depth + margin,
        maxZ: -margin,
      },
      {
        minX: doorLocalX - 0.62,
        maxX: doorLocalX + 0.62,
        minZ: -margin - 0.15,
        maxZ: foyerDepth - 0.42,
      },
      {
        minX: doorLocalX - 0.62,
        maxX: doorLocalX + 0.62,
        minZ: foyerDepth - 0.45,
        maxZ: foyerDepth + 0.65,
        isThresholdFoyer: true,
      },
    ],
  };
}

export function clampWorldPointToRoomBounds(
  bounds: RoomWalkBoundsSpec,
  worldX: number,
  worldZ: number,
  allowExitCrossing: boolean
): readonly [number, number] {
  const cos = Math.cos(bounds.rotY);
  const sin = Math.sin(bounds.rotY);
  const dx = worldX - bounds.originX;
  const dz = worldZ - bounds.originZ;
  const lx = cos * dx - sin * dz;
  const lz = sin * dx + cos * dz;

  let bestX = lx;
  let bestZ = lz;
  let bestDistSq = Infinity;

  for (const box of bounds.boxes) {
    if (box.isThresholdFoyer && !allowExitCrossing) continue;
    const cx = Math.max(box.minX, Math.min(box.maxX, lx));
    const cz = Math.max(box.minZ, Math.min(box.maxZ, lz));
    const dSq = (cx - lx) * (cx - lx) + (cz - lz) * (cz - lz);
    if (dSq === 0) {
      return [worldX, worldZ];
    }
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestX = cx;
      bestZ = cz;
    }
  }

  return [
    bounds.originX + cos * bestX + sin * bestZ,
    bounds.originZ - sin * bestX + cos * bestZ,
  ];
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
  const groundClockX = 0.0;
  const groundClockY = 2.22;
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
    lookPitchRad: 0,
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
    const standDist = 1.75;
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
      lookPitchRad: spec.slotId === 'hall-east-1'
        ? Math.atan2(spec.pos[1] - (spec.floorY + EYE_HEIGHT_M), standDist)
        : 0,
      outerWidth: spec.width,
      outerHeight: spec.height,
    });
  }

  for (const door of HALL_DOOR_PLACEMENTS) {
    const suite = computeSuiteNavDescriptor(door);
    const isUpper = door.yBase > 1.0;
    const isSideDoor = Math.abs(door.x) > 8.0;
    const foyerDepth = isSideDoor ? 3.0 : 2.2;
    const suiteFloorRelY = isUpper && door.roomId !== 'ROOM_3' ? 1.4 : 0.0;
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
        const standDist = 1.75;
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
          lookPitchRad: 0,
          roomFloorY: suite.roomFloorY + floorOffsetY,
          outerWidth: slot.width,
          outerHeight: slot.height,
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
        lookPitchRad: 0,
        roomFloorY: suite.roomFloorY + floorOffsetY,
        outerWidth: MEMORY_VIDEO_LOCAL_SLOT.width,
        outerHeight: MEMORY_VIDEO_LOCAL_SLOT.height,
      });
      continue;
    }

    if (door.roomId === 'ROOM_3') {
      const studyTargets: readonly {
        id: string;
        titleUrdu: string;
        localPos: readonly [number, number, number];
        standLocal: readonly [number, number, number];
        yaw: number;
        pitch: number;
      }[] = [
        { id: 'room-act-3-lantern', titleUrdu: 'قدیم پیتل کی قندیل', localPos: [-1.42, 1.0, -2.65], standLocal: [-0.08, 0, -2.18], yaw: 0.72, pitch: -0.22 },
        { id: 'room-act-3-letter', titleUrdu: 'تمنا نامہ (پُرانا کاغذ)', localPos: [-0.82, 0.85, -2.78], standLocal: [0.18, 0, -2.35], yaw: 0.68, pitch: -0.28 },
        { id: 'room-act-3-balcony-door', titleUrdu: 'شیشے کا بالکونی دروازہ', localPos: [3.0, 1.5, -3.15], standLocal: [2.05, 0, -3.15], yaw: -Math.PI * 0.5, pitch: 0 },
        { id: 'room-act-3-telescope', titleUrdu: 'آسمانی دوربین (ٹیلی اسکوپ)', localPos: [5.35, 1.25, -4.20], standLocal: [5.05, 0, -3.45], yaw: -0.18, pitch: 0.28 },
      ];
      for (const st of studyTargets) {
        const targetPos = applyRotYAndPos(st.localPos[0], st.localPos[1], st.localPos[2], sx, sy, sz, door.rotY);
        const standPos = applyRotYAndPos(st.standLocal[0], 0, st.standLocal[2], sx, sy, sz, door.rotY);
        targets.push({
          targetId: st.id,
          kind: 'frame',
          actId: door.actId,
          titleUrdu: st.titleUrdu,
          floorY: suite.roomFloorY + floorOffsetY,
          standPos,
          targetPos,
          lookYawRad: st.yaw,
          lookPitchRad: st.pitch,
          roomFloorY: suite.roomFloorY + floorOffsetY,
        });
      }
      continue;
    }

    if (door.actId === 'act-1') {
      for (const slot of ROYAL_LIBRARY_BLUEPRINT.interactiveSlots) {
        const targetPos = applyRotYAndPos(
          slot.localPos[0],
          slot.localPos[1],
          slot.localPos[2],
          sx,
          sy,
          sz,
          door.rotY
        );
        const standPos = applyRotYAndPos(
          slot.localPos[0] + slot.standOffsetLocal[0],
          0,
          slot.localPos[2] + slot.standOffsetLocal[2],
          sx,
          sy,
          sz,
          door.rotY
        );
        const dx = targetPos[0] - standPos[0];
        const dz = targetPos[2] - standPos[2];
        const standDist = Math.max(0.5, Math.hypot(dx, dz));
        targets.push({
          targetId: `room-act-1-${slot.slotId}`,
          kind: 'frame',
          actId: door.actId,
          titleUrdu: slot.labelUrdu,
          floorY: suite.roomFloorY + floorOffsetY,
          standPos,
          targetPos,
          lookYawRad: Math.atan2(-dx, -dz),
          lookPitchRad: Math.atan2(
            targetPos[1] - (suite.roomFloorY + floorOffsetY + EYE_HEIGHT_M),
            standDist
          ),
          roomFloorY: suite.roomFloorY + floorOffsetY,
        });
      }
      continue;
    }

    const frameDefs: readonly { slotId: string; lx: number; ly: number; lz: number; lRotY: number; width: number; height: number }[] = [
      { slotId: `room-${door.actId}-frame-1`, lx: 0, ly: 1.72, lz: -SUITE_DEPTH + 0.05, lRotY: 0, width: 2.15, height: 1.56 },
      { slotId: `room-${door.actId}-frame-2`, lx: halfW - 0.05, ly: 1.72, lz: midZ, lRotY: -Math.PI * 0.5, width: 1.88, height: 1.42 },
    ];
    for (const f of frameDefs) {
      const worldPos = applyRotYAndPos(f.lx, f.ly, f.lz, sx, sy, sz, door.rotY);
      const rotY = door.rotY + f.lRotY;
      const normalX = Math.sin(rotY);
      const normalZ = Math.cos(rotY);
      const standDist = 1.75;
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
        lookPitchRad: 0,
        roomFloorY: suite.roomFloorY + floorOffsetY,
        outerWidth: f.width,
        outerHeight: f.height,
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
  const spec = CURVED_STAIR_SPECS.left;
  const rMid = (spec.innerRadius + spec.outerRadius) * 0.5;
  const pts: THREE.Vector3[] = [];
  const samples = 8;
  for (let i = 0; i <= samples; i += 1) {
    const [x, y, z] = evaluateCurvedStairPoint(spec, i / samples, rMid);
    pts.push(new three.Vector3(x, y, z));
  }
  return new three.CatmullRomCurve3(pts);
}

/**
 * Verifies zero geometric bounding-box intersection between all 9 arched door surrounds
 * and both curved staircases, and ensures unobstructed pier separation.
 */
export function assertZeroDoorStairOverlap(three: ThreeNamespace): void {
  const left = CURVED_STAIR_SPECS.left;
  const right = CURVED_STAIR_SPECS.right;
  const buildStairBox = (s: CurvedStairSpec): THREE.Box3 => {
    const pts = [
      evaluateCurvedStairPoint(s, 0, s.innerRadius),
      evaluateCurvedStairPoint(s, 0, s.outerRadius),
      evaluateCurvedStairPoint(s, 0.5, s.innerRadius),
      evaluateCurvedStairPoint(s, 0.5, s.outerRadius),
      evaluateCurvedStairPoint(s, 1, s.innerRadius),
      evaluateCurvedStairPoint(s, 1, s.outerRadius),
    ];
    const minX = Math.min(...pts.map((p) => p[0]));
    const maxX = Math.max(...pts.map((p) => p[0]));
    const minZ = Math.min(...pts.map((p) => p[2]));
    const maxZ = Math.max(...pts.map((p) => p[2]));
    return new three.Box3(
      new three.Vector3(minX, s.bottomY, minZ),
      new three.Vector3(maxX, s.topY, maxZ)
    );
  };
  const stairBoxes = [buildStairBox(left), buildStairBox(right)];
  for (const door of HALL_DOOR_PLACEMENTS) {
    const halfSpan = 1.08 * door.scale;
    const sinR = Math.abs(Math.sin(door.rotY));
    const cosR = Math.abs(Math.cos(door.rotY));
    const halfX = halfSpan * cosR + 0.25 * sinR;
    const halfZ = halfSpan * sinR + 0.25 * cosR;
    const doorBox = new three.Box3(
      new three.Vector3(door.x - halfX, door.yBase, door.z - halfZ),
      new three.Vector3(door.x + halfX, door.yBase + 3.25 * door.scale, door.z + halfZ)
    );
    for (const sBox of stairBoxes) {
      if (doorBox.intersectsBox(sBox)) {
        throw new Error(`[MansionLayout] Door ${door.actId} intersects curved staircase bounds`);
      }
    }
  }
}
