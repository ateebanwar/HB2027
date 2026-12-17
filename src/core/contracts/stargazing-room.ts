export interface CelestialStarSpec {
  readonly id: string;
  readonly label: string;
  readonly azimuthRad: number;
  readonly elevationRad: number;
  readonly magnitude: number;
  readonly colorHex: number;
}

export interface SharedMoonSkyConfig {
  readonly skyDomeHex: number;
  readonly exteriorNightHex: number;
  readonly azimuthRad: number;
  readonly elevationRad: number;
  readonly moonTintHex: number;
  readonly inscriptionOffsetAzimuthRad: number;
  readonly inscriptionOffsetElevationRad: number;
}

export const STARGAZING_ROOM_ID = 'ROOM_3' as const;
export const STARGAZING_ACT_ID = 'act-3' as const;
export const STARGAZING_TITLE_URDU = 'ستاروں کا جہاں' as const;
export const STARGAZING_GAZE_LOCK_DURATION_SEC = 4.5;
export const STARGAZING_STAR_DESCENT_DURATION_SEC = 5.5;
export const STARGAZING_INSCRIPTION_URDU =
  'آج کی رات تھی ۲۳ جنوری ۲۰۰۶ کی رات — جب آسمان سے سب سے خوبصورت ستارہ زمین پر اترا' as const;
export const STARGAZING_WISH_SAVE_LABEL_URDU = 'محفوظ کریں' as const;

export const SHARED_MOON_SKY_CONFIG: SharedMoonSkyConfig = {
  skyDomeHex: 0x02040a,
  exteriorNightHex: 0x02040b,
  // +0.22 rad east & 0.50 rad elevation sits high above the exterior right palace wing AND stays inside 360x800 portrait FOV!
  azimuthRad: 0.22,
  elevationRad: 0.50,
  moonTintHex: 0xf4f8ff,
  inscriptionOffsetAzimuthRad: -0.21,
  inscriptionOffsetElevationRad: -0.06,
};

export const UNIQUE_RUKHSAR_STAR_SPEC: CelestialStarSpec = {
  id: 'sitara-e-rukhsar',
  label: 'Sitara-e-Rukhsar',
  azimuthRad: -0.05,
  elevationRad: 0.34,
  magnitude: 0.1,
  colorHex: 0xffd780,
};

export const STAR_23_JAN_2006_CATALOG: readonly CelestialStarSpec[] = [
  // Orion constellation above the winter horizon (23 January 2006 midnight sky facing -Z)
  { id: 'betelgeuse', label: 'Betelgeuse', azimuthRad: -0.34, elevationRad: 0.43, magnitude: 0.45, colorHex: 0xffb37a },
  { id: 'bellatrix', label: 'Bellatrix', azimuthRad: -0.17, elevationRad: 0.42, magnitude: 1.64, colorHex: 0xd6e6ff },
  { id: 'alnitak', label: 'Alnitak', azimuthRad: -0.28, elevationRad: 0.31, magnitude: 1.74, colorHex: 0xcfe2ff },
  { id: 'alnilam', label: 'Alnilam', azimuthRad: -0.25, elevationRad: 0.32, magnitude: 1.69, colorHex: 0xdbeaff },
  { id: 'mintaka', label: 'Mintaka', azimuthRad: -0.22, elevationRad: 0.33, magnitude: 2.25, colorHex: 0xdcebff },
  { id: 'saiph', label: 'Saiph', azimuthRad: -0.31, elevationRad: 0.19, magnitude: 2.07, colorHex: 0xd8e8ff },
  { id: 'rigel', label: 'Rigel', azimuthRad: -0.15, elevationRad: 0.21, magnitude: 0.18, colorHex: 0xcbe4ff },
  // Sirius — brightest jewel east of Orion
  { id: 'sirius', label: 'Sirius', azimuthRad: 0.06, elevationRad: 0.21, magnitude: -1.46, colorHex: 0xe6f2ff },
];

export type StargazingLetterPhase =
  | 'on_table'
  | 'lifting'
  | 'editing'
  | 'rolling'
  | 'tying_ribbon'
  | 'door_opening'
  | 'flying'
  | 'sent';

export interface ScreenAnchorPct {
  readonly xPct: number;
  readonly yPct: number;
}

export interface StargazingHudSnapshot {
  readonly active: boolean;
  readonly roomTitleUrdu: string;
  readonly lanternLit: boolean;
  readonly letterOpen: boolean;
  readonly letterSaved: boolean;
  readonly wishLetterSent: boolean;
  readonly letterPhase: StargazingLetterPhase;
  readonly tableLetterScreenAnchor: ScreenAnchorPct | null;
  readonly wishText: string;
  readonly balconyDoorsOpen: boolean;
  readonly onBalcony: boolean;
  readonly nearTelescope: boolean;
  readonly telescopeActive: boolean;
  readonly telescopeZoom: number;
  readonly isStarInFrame: boolean;
  readonly gazeProgress01: number;
  readonly gazeElapsedSec: number;
  readonly starDescended: boolean;
  readonly starDescentProgress01: number;
  readonly skyMessageVisible: boolean;
  readonly skyMessageUrdu: string;
}

export function createInactiveStargazingHudSnapshot(): StargazingHudSnapshot {
  return {
    active: false,
    roomTitleUrdu: STARGAZING_TITLE_URDU,
    lanternLit: false,
    letterOpen: false,
    letterSaved: false,
    wishLetterSent: false,
    letterPhase: 'on_table',
    tableLetterScreenAnchor: null,
    wishText: '',
    balconyDoorsOpen: false,
    onBalcony: false,
    nearTelescope: false,
    telescopeActive: false,
    telescopeZoom: 2.0,
    isStarInFrame: false,
    gazeProgress01: 0,
    gazeElapsedSec: 0,
    starDescended: false,
    starDescentProgress01: 0,
    skyMessageVisible: false,
    skyMessageUrdu: STARGAZING_INSCRIPTION_URDU,
  };
}

/** Converts sky azimuth (0 = straight -Z, + right/+X) and elevation into a unit direction vector. */
export function celestialCoordsToDirection(
  azimuthRad: number,
  elevationRad: number
): readonly [number, number, number] {
  const cosElev = Math.cos(elevationRad);
  return [
    Math.sin(azimuthRad) * cosElev,
    Math.sin(elevationRad),
    -Math.cos(azimuthRad) * cosElev,
  ];
}
