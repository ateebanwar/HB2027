import type { SpatialStreamZone } from './three-stage';

export type RoomSuiteZoneId = Exclude<SpatialStreamZone, 'EXTERIOR_ESTATE' | 'GRAND_HALL'>;

export type RoomFurniturePreset = 'library' | 'lounge' | 'parlor';

export interface RoomPropSlotSpec {
  readonly slotId: string;
  readonly kind: 'centerpiece' | 'wall-bay' | 'seating' | 'interactive-pedestal';
  readonly localPosition: readonly [number, number, number];
  readonly rotYRad: number;
}

export interface RoomSuiteBlueprint {
  readonly roomId: RoomSuiteZoneId;
  readonly actId: string;
  readonly themeKey:
    | 'interactive-library'
    | 'yaadon-ki-gallery'
    | 'mehfil-e-ghazal'
    | 'jashn-e-salgirah'
    | 'stargazing-23-jan-2006'
    | 'rose-conservatory'
    | 'khaton-ka-sandook'
    | 'mini-royal-cinema'
    | 'fanoos-duaon-ka-kamra';
  readonly titleUrdu: string;
  readonly titleEnglish: string;
  readonly accentHex: string;
  readonly furniturePreset: RoomFurniturePreset;
  readonly centerpieceAnchorLocal: readonly [number, number, number];
  readonly wallDisplayZones: readonly RoomPropSlotSpec[];
  readonly interactivePropSlots: readonly RoomPropSlotSpec[];
}

export const ROOM_THEME_BLUEPRINTS: Readonly<Record<RoomSuiteZoneId, RoomSuiteBlueprint>> = {
  ROOM_1: {
    roomId: 'ROOM_1',
    actId: 'act-1',
    themeKey: 'interactive-library',
    titleUrdu: 'شاہی کتب خانہ',
    titleEnglish: 'Royal Library',
    accentHex: '#1e437a',
    furniturePreset: 'library',
    centerpieceAnchorLocal: [0, 0, -7.25],
    wallDisplayZones: [
      { slotId: 'lib-west-shelving', kind: 'wall-bay', localPosition: [-6.45, 0, -7.25], rotYRad: Math.PI * 0.5 },
      { slotId: 'lib-east-shelving', kind: 'wall-bay', localPosition: [6.45, 0, -7.25], rotYRad: -Math.PI * 0.5 },
      { slotId: 'lib-rear-arch-bay', kind: 'wall-bay', localPosition: [0, 0, -14.1], rotYRad: 0 },
    ],
    interactivePropSlots: [
      { slotId: 'lib-reading-desk', kind: 'centerpiece', localPosition: [0, 0, -7.65], rotYRad: 0 },
      { slotId: 'lib-novel-pedestal', kind: 'interactive-pedestal', localPosition: [2.8, 0, -10.8], rotYRad: 0 },
    ],
  },
  ROOM_2: {
    roomId: 'ROOM_2',
    actId: 'act-2',
    themeKey: 'yaadon-ki-gallery',
    titleUrdu: 'یادوں کی گیلری',
    titleEnglish: 'Memory Gallery',
    accentHex: '#b8862d',
    furniturePreset: 'lounge',
    centerpieceAnchorLocal: [0, 0, -7.25],
    wallDisplayZones: [
      { slotId: 'gallery-north-wall', kind: 'wall-bay', localPosition: [0, 0, -14.1], rotYRad: 0 },
      { slotId: 'gallery-west-wall', kind: 'wall-bay', localPosition: [-6.45, 0, -7.25], rotYRad: Math.PI * 0.5 },
      { slotId: 'gallery-east-wall', kind: 'wall-bay', localPosition: [6.45, 0, -7.25], rotYRad: -Math.PI * 0.5 },
    ],
    interactivePropSlots: [
      { slotId: 'gallery-center-bench', kind: 'seating', localPosition: [0, 0, -7.25], rotYRad: 0 },
    ],
  },
  ROOM_3: {
    roomId: 'ROOM_3',
    actId: 'act-3',
    themeKey: 'stargazing-23-jan-2006',
    titleUrdu: 'ستاروں کا جہاں',
    titleEnglish: '23 Jan 2006 Stargazing',
    accentHex: '#183f6b',
    furniturePreset: 'library',
    centerpieceAnchorLocal: [-1.15, 0, -2.90],
    wallDisplayZones: [
      { slotId: 'constellation-dome-bay', kind: 'wall-bay', localPosition: [3.0, 0, -3.15], rotYRad: -Math.PI * 0.5 },
    ],
    interactivePropSlots: [
      { slotId: 'study-lantern', kind: 'interactive-pedestal', localPosition: [-1.42, 0.78, -2.65], rotYRad: 0.28 },
      { slotId: 'study-wish-letter', kind: 'centerpiece', localPosition: [-0.82, 0.78, -2.78], rotYRad: 0.28 },
      { slotId: 'balcony-telescope', kind: 'interactive-pedestal', localPosition: [5.35, 0, -4.20], rotYRad: -0.18 },
    ],
  },
  ROOM_4: {
    roomId: 'ROOM_4',
    actId: 'act-4',
    themeKey: 'jashn-e-salgirah',
    titleUrdu: 'جشنِ سالگرہ',
    titleEnglish: 'Birthday Celebration',
    accentHex: '#c8102e',
    furniturePreset: 'parlor',
    centerpieceAnchorLocal: [0, 0, -7.6],
    wallDisplayZones: [
      { slotId: 'birthday-banner-wall', kind: 'wall-bay', localPosition: [0, 0, -14.1], rotYRad: 0 },
    ],
    interactivePropSlots: [
      { slotId: 'birthday-cake-pedestal', kind: 'centerpiece', localPosition: [0, 0, -8.05], rotYRad: 0 },
    ],
  },
  ROOM_5: {
    roomId: 'ROOM_5',
    actId: 'act-5',
    themeKey: 'mehfil-e-ghazal',
    titleUrdu: 'محفلِ غزل',
    titleEnglish: 'Ghazal Lounge',
    accentHex: '#7b2830',
    furniturePreset: 'lounge',
    centerpieceAnchorLocal: [0, 0, -7.25],
    wallDisplayZones: [
      { slotId: 'ghazal-stage-wall', kind: 'wall-bay', localPosition: [0, 0, -14.1], rotYRad: 0 },
    ],
    interactivePropSlots: [
      { slotId: 'ghazal-vinyl-pedestal', kind: 'interactive-pedestal', localPosition: [-2.4, 0, -7.25], rotYRad: 0 },
    ],
  },
  ROOM_6: {
    roomId: 'ROOM_6',
    actId: 'upper-1',
    themeKey: 'rose-conservatory',
    titleUrdu: 'گلشنِ گلاب',
    titleEnglish: 'Rose Conservatory',
    accentHex: '#164c50',
    furniturePreset: 'parlor',
    centerpieceAnchorLocal: [0, 0, -7.25],
    wallDisplayZones: [
      { slotId: 'rose-trellis-north', kind: 'wall-bay', localPosition: [0, 0, -14.1], rotYRad: 0 },
      { slotId: 'rose-trellis-east', kind: 'wall-bay', localPosition: [6.45, 0, -7.25], rotYRad: -Math.PI * 0.5 },
    ],
    interactivePropSlots: [
      { slotId: 'rose-fountain-pedestal', kind: 'centerpiece', localPosition: [0, 0, -8.05], rotYRad: 0 },
    ],
  },
  ROOM_7: {
    roomId: 'ROOM_7',
    actId: 'upper-2',
    themeKey: 'khaton-ka-sandook',
    titleUrdu: 'خطوں کا صندوق',
    titleEnglish: 'Love Notes Archive',
    accentHex: '#8d1527',
    furniturePreset: 'lounge',
    centerpieceAnchorLocal: [0, 0, -7.25],
    wallDisplayZones: [
      { slotId: 'letters-showcase-wall', kind: 'wall-bay', localPosition: [0, 0, -14.1], rotYRad: 0 },
    ],
    interactivePropSlots: [
      { slotId: 'keepsake-chest-slot', kind: 'interactive-pedestal', localPosition: [-0.65, 0, -7.25], rotYRad: 0 },
    ],
  },
  ROOM_8: {
    roomId: 'ROOM_8',
    actId: 'upper-3',
    themeKey: 'mini-royal-cinema',
    titleUrdu: 'شاہی سنیما',
    titleEnglish: 'Mini Royal Cinema',
    accentHex: '#7b2830',
    furniturePreset: 'library',
    centerpieceAnchorLocal: [0, 0, -7.25],
    wallDisplayZones: [
      { slotId: 'cinema-screen-wall', kind: 'wall-bay', localPosition: [0, 0, -14.1], rotYRad: 0 },
    ],
    interactivePropSlots: [
      { slotId: 'cinema-projector-pedestal', kind: 'interactive-pedestal', localPosition: [0, 0, -7.65], rotYRad: 0 },
    ],
  },
  ROOM_9: {
    roomId: 'ROOM_9',
    actId: 'upper-4',
    themeKey: 'fanoos-duaon-ka-kamra',
    titleUrdu: 'فانوس اور دعائیں',
    titleEnglish: 'Lanterns & Wishes',
    accentHex: '#d4af37',
    furniturePreset: 'parlor',
    centerpieceAnchorLocal: [0, 0, -7.25],
    wallDisplayZones: [
      { slotId: 'lantern-sanctuary-wall', kind: 'wall-bay', localPosition: [0, 0, -14.1], rotYRad: 0 },
    ],
    interactivePropSlots: [
      { slotId: 'wish-lantern-pedestal', kind: 'centerpiece', localPosition: [0, 0, -8.05], rotYRad: 0 },
    ],
  },
};

export function getRoomThemeBlueprint(roomId: RoomSuiteZoneId): RoomSuiteBlueprint {
  return ROOM_THEME_BLUEPRINTS[roomId];
}
