import type { RoomSuiteZoneId } from './room-themes';

export interface LibraryAlcoveBaySpec {
  readonly bayId: string;
  readonly wallSide: 'west' | 'north' | 'east';
  readonly localCenter: readonly [number, number, number];
  readonly rotYRad: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly shelfCount: number;
  readonly shelfHeights: readonly number[];
  readonly bookCapacityPerShelf: number;
}

export interface LibraryInteractiveSlotSpec {
  readonly slotId: string;
  readonly labelUrdu: string;
  readonly labelEnglish: string;
  readonly kind: 'reading-desk' | 'novel-pedestal' | 'bookshelf-bay';
  readonly localPos: readonly [number, number, number];
  readonly standOffsetLocal: readonly [number, number, number];
  readonly rotYRad: number;
}

export interface LibraryReadingTableSpec {
  readonly localCenter: readonly [number, number, number];
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly lampLocalOffsets: readonly (readonly [number, number, number])[];
}

export interface RoyalLibraryBlueprint {
  readonly version: 1;
  readonly roomId: RoomSuiteZoneId;
  readonly actId: 'act-1';
  readonly titleUrdu: string;
  readonly titleEnglish: string;
  readonly floorYLocal: number;
  readonly alcoveBays: readonly LibraryAlcoveBaySpec[];
  readonly readingTable: LibraryReadingTableSpec;
  readonly interactiveSlots: readonly LibraryInteractiveSlotSpec[];
}

const STANDARD_SHELF_HEIGHTS: readonly number[] = [0.46, 0.98, 1.5, 2.02, 2.54];

/**
 * Pure TypeScript architectural manifest & interactive anchor registry for
 * `ROOM_1` ("شاہی کتب خانہ" / Royal Library). Zero Three.js or DOM imports so
 * future interactive 3D book & novel phases plug directly into these anchor coordinates.
 */
export const ROYAL_LIBRARY_BLUEPRINT: RoyalLibraryBlueprint = {
  version: 1,
  roomId: 'ROOM_1',
  actId: 'act-1',
  titleUrdu: 'شاہی کتب خانہ',
  titleEnglish: 'Royal Library',
  floorYLocal: 0,
  alcoveBays: [
    {
      bayId: 'bay-west-south',
      wallSide: 'west',
      localCenter: [-6.48, 0, -4.6],
      rotYRad: Math.PI * 0.5,
      width: 2.95,
      height: 3.35,
      depth: 0.48,
      shelfCount: 5,
      shelfHeights: STANDARD_SHELF_HEIGHTS,
      bookCapacityPerShelf: 14,
    },
    {
      bayId: 'bay-west-north',
      wallSide: 'west',
      localCenter: [-6.48, 0, -9.85],
      rotYRad: Math.PI * 0.5,
      width: 2.95,
      height: 3.35,
      depth: 0.48,
      shelfCount: 5,
      shelfHeights: STANDARD_SHELF_HEIGHTS,
      bookCapacityPerShelf: 14,
    },
    {
      bayId: 'bay-north-west',
      wallSide: 'north',
      localCenter: [-2.65, 0, -14.24],
      rotYRad: 0,
      width: 3.25,
      height: 3.45,
      depth: 0.5,
      shelfCount: 5,
      shelfHeights: STANDARD_SHELF_HEIGHTS,
      bookCapacityPerShelf: 16,
    },
    {
      bayId: 'bay-north-east',
      wallSide: 'north',
      localCenter: [2.65, 0, -14.24],
      rotYRad: 0,
      width: 3.25,
      height: 3.45,
      depth: 0.5,
      shelfCount: 5,
      shelfHeights: STANDARD_SHELF_HEIGHTS,
      bookCapacityPerShelf: 16,
    },
    {
      bayId: 'bay-east-south',
      wallSide: 'east',
      localCenter: [6.48, 0, -4.6],
      rotYRad: -Math.PI * 0.5,
      width: 2.95,
      height: 3.35,
      depth: 0.48,
      shelfCount: 5,
      shelfHeights: STANDARD_SHELF_HEIGHTS,
      bookCapacityPerShelf: 14,
    },
    {
      bayId: 'bay-east-north',
      wallSide: 'east',
      localCenter: [6.48, 0, -9.85],
      rotYRad: -Math.PI * 0.5,
      width: 2.95,
      height: 3.35,
      depth: 0.48,
      shelfCount: 5,
      shelfHeights: STANDARD_SHELF_HEIGHTS,
      bookCapacityPerShelf: 14,
    },
  ],
  readingTable: {
    localCenter: [0, 0, -7.25],
    width: 2.65,
    depth: 1.24,
    height: 0.78,
    lampLocalOffsets: [
      [-0.95, 0.78, -0.34],
      [0.95, 0.78, -0.34],
    ],
  },
  interactiveSlots: [
    {
      slotId: 'lib-reading-table',
      labelUrdu: 'مطالعہ کی شاہی میز',
      labelEnglish: 'Royal Reading Desk',
      kind: 'reading-desk',
      localPos: [0, 0.84, -7.25],
      standOffsetLocal: [0, 0, -1.55],
      rotYRad: Math.PI,
    },
    {
      slotId: 'lib-novel-pedestal-north',
      labelUrdu: 'نایاب ناول و مخطوطات',
      labelEnglish: 'Featured Novel Lectern',
      kind: 'novel-pedestal',
      localPos: [0, 1.06, -12.6],
      standOffsetLocal: [0, 0, 1.4],
      rotYRad: 0,
    },
    {
      slotId: 'lib-alcove-north-west',
      labelUrdu: 'مغربی الماریِ کتب',
      labelEnglish: 'West Rare Books Bay',
      kind: 'bookshelf-bay',
      localPos: [-2.65, 1.65, -14.1],
      standOffsetLocal: [0, 0, 1.8],
      rotYRad: 0,
    },
    {
      slotId: 'lib-alcove-north-east',
      labelUrdu: 'مشرقی الماریِ کتب',
      labelEnglish: 'East Rare Books Bay',
      kind: 'bookshelf-bay',
      localPos: [2.65, 1.65, -14.1],
      standOffsetLocal: [0, 0, 1.8],
      rotYRad: 0,
    },
  ],
};
