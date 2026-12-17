import type * as THREE from 'three';
import type {
  BirthdayMomentStage,
  PalaceAvatarAnchorSnapshot,
  WingDoorPlaqueCanvasEntry,
} from '@core/contracts/three-stage';
import type { ReflectorConstructor, ThreeNamespace } from '../loader';
import type { MansionInteriorMaterialBundle } from '../materials/mansion-interior-materials';
import type { PbrMaterialLibrary } from '../materials/PbrMaterialLibrary';
import type { WalkableSurfacePhysics } from '../physics/WalkableSurfacePhysics';
import { createBirthdayBalloonAndLetter } from '../effects/BirthdayBalloonAndLetter';
import { createCelebrationBurstEffect } from '../effects/CelebrationBurstEffect';
import {
  createCarvedDoorLeafGeometry,
  createDoorHardwareGeometry,
} from '../utils/carved-door-geometry';
import { mergeStaticGeometries, type MergeGeometryPart } from '../utils/geometry-merge';
import {
  CURVED_STAIR_SPECS,
  DOOR_DEPTH_SPREAD_Z,
  HALL_DOOR_PLACEMENTS,
  assertZeroDoorStairOverlap,
  computeHallDoorAnchors,
  createLeftStairSpline,
  evaluateCurvedStairPoint,
  type CurvedStairSpec,
  type HallDoorPlacement,
  type MansionHallDoorSpec,
} from './mansion-layout';
import {
  buildHallClocksAndFrames,
  type MansionHallDecorHandle,
  type SuiteNavDescriptor,
  type WallTapTargetSpec,
} from './mansion-rooms-builder';

export type { MansionHallDoorSpec };

export interface MansionPropAnchors {
  readonly sofaLoungeAnchor: THREE.Group;
  readonly fireplaceAnchor: THREE.Group;
  readonly chandelierAnchor: THREE.Group;
  readonly entranceGreetingAnchor: THREE.Group;
  readonly companionGuideSlot: THREE.Group;
  readonly ceilingBlastEmitterAnchor: THREE.Group;
}

export interface MansionHallHandle {
  readonly group: THREE.Group;
  readonly interiorLightsGroup: THREE.Group;
  readonly centralChandelierLight: THREE.Light;
  readonly propAnchors: MansionPropAnchors;
  getWingDoorWorldAnchors(): readonly MansionHallDoorSpec[];
  getRaycastHitMeshes(): THREE.Object3D[];
  getWallTapHitMeshes(): THREE.Object3D[];
  getBirthdayHitMeshes(): THREE.Object3D[];
  tapBirthdayBalloon(camera: THREE.PerspectiveCamera): boolean;
  tapBirthdayLetter(camera: THREE.PerspectiveCamera): boolean;
  closeBirthdayLetter(): boolean;
  getBirthdayStage(): BirthdayMomentStage;
  getWallTapTargets(): readonly WallTapTargetSpec[];
  getSuiteNavDescriptors(): readonly SuiteNavDescriptor[];
  getAvatarAnchorSnapshot(): PalaceAvatarAnchorSnapshot;
  getWalkableObjects(): THREE.Object3D[];
  getObstacleObjects(): THREE.Object3D[];
  syncDoorBlockers(physics: WalkableSurfacePhysics): void;
  uninstallDoorBlockers(physics: WalkableSurfacePhysics): void;
  getDoorDepthSpreadZ(): number;
  getLeftStairSample(t: number, outPos: THREE.Vector3, outTangent: THREE.Vector3): void;
  getRightStairSample(t: number, outPos: THREE.Vector3, outTangent: THREE.Vector3): void;
  getLeftStairBaseWorld(): readonly [number, number, number];
  getLeftStairTopWorld(): readonly [number, number, number];
  countVisibleWingDoors(camera: THREE.Camera): number;
  setWingDoorNamesCanvases(entries: readonly WingDoorPlaqueCanvasEntry[]): void;
  setDoorOpenProgress(actId: string, progress: number): void;
  setDoorBackingVisible(actId: string, visible: boolean): void;
  setFocusedDoor(actId: string | null): void;
  setInteriorExitDoorVisible(visible: boolean): void;
  setExitDoorOpenProgress(progress: number): void;
  setPlanarReflectionActive(active: boolean): void;
  resizePlanarReflection(width: number, height: number, dpr: number): void;
  setStencilMasked(enabled: boolean): void;
  triggerEntranceCelebration(): void;
  setCelebrationWarmupVisible(visible: boolean): void;
  resetEntranceCelebration(): void;
  isEntranceCelebrationActive(): boolean;
  update(elapsedSec: number, dtSec?: number, camera?: THREE.PerspectiveCamera): void;
  dispose(): void;
}

function composeMatrix(
  three: ThreeNamespace,
  x: number,
  y: number,
  z: number,
  rotY = 0,
  rotX = 0,
  rotZ = 0,
  sx = 1,
  sy = 1,
  sz = 1
): THREE.Matrix4 {
  const m = new three.Matrix4();
  const q = new three.Quaternion().setFromEuler(new three.Euler(rotX, rotY, rotZ, 'YXZ'));
  m.compose(new three.Vector3(x, y, z), q, new three.Vector3(sx, sy, sz));
  return m;
}

function createArchPath(
  three: ThreeNamespace,
  halfSpan: number,
  springY: number,
  apexY: number,
  baseY: number,
  centerX = 0
): THREE.Path {
  const path = new three.Path();
  path.moveTo(centerX - halfSpan, baseY);
  path.lineTo(centerX - halfSpan, springY);
  path.bezierCurveTo(
    centerX - halfSpan,
    springY + (apexY - springY) * 0.56,
    centerX - halfSpan * 0.42,
    apexY - 0.08,
    centerX,
    apexY
  );
  path.bezierCurveTo(
    centerX + halfSpan * 0.42,
    apexY - 0.08,
    centerX + halfSpan,
    springY + (apexY - springY) * 0.56,
    centerX + halfSpan,
    springY
  );
  path.lineTo(centerX + halfSpan, baseY);
  path.closePath();
  return path;
}

/** Builds a classical Carrara marble fluted column shaft + stepped plinth & capital. */
function createFlutedColumnGeometry(three: ThreeNamespace): THREE.BufferGeometry {
  const parts: MergeGeometryPart[] = [];

  parts.push({
    geometry: new three.BoxGeometry(0.86, 0.18, 0.86),
    matrix: composeMatrix(three, 0, 0.09, 0),
  });
  parts.push({
    geometry: new three.CylinderGeometry(0.32, 0.38, 0.16, 12, 1),
    matrix: composeMatrix(three, 0, 0.26, 0),
  });

  const shaft = new three.CylinderGeometry(0.24, 0.28, 2.94, 24, 1, true);
  const pos = shaft.getAttribute('position');
  for (let i = 0; i < pos.count; i += 1) {
    const px = pos.getX(i);
    const pz = pos.getZ(i);
    const ang = Math.atan2(pz, px);
    const fluteIdx = Math.round((ang / (Math.PI * 2)) * 24);
    const scale = (fluteIdx & 1) === 0 ? 1.0 : 0.91;
    pos.setX(i, px * scale);
    pos.setZ(i, pz * scale);
  }
  shaft.computeVertexNormals();
  parts.push({
    geometry: shaft,
    matrix: composeMatrix(three, 0, 1.81, 0),
  });

  parts.push({
    geometry: new three.CylinderGeometry(0.35, 0.24, 0.18, 12, 1),
    matrix: composeMatrix(three, 0, 3.37, 0),
  });
  parts.push({
    geometry: new three.BoxGeometry(0.82, 0.12, 0.82),
    matrix: composeMatrix(three, 0, 3.52, 0),
  });

  return mergeStaticGeometries(three, parts);
}

/** Sleek mirror-gold architectural glass balustrade stanchion post with twin glass clamps. */
function createGlassPostGeometry(three: ThreeNamespace): THREE.BufferGeometry {
  return mergeStaticGeometries(three, [
    {
      geometry: new three.CylinderGeometry(0.022, 0.024, 0.9, 8),
      matrix: composeMatrix(three, 0, 0, 0),
    },
    {
      geometry: new three.BoxGeometry(0.056, 0.048, 0.056),
      matrix: composeMatrix(three, 0, 0.24, 0),
    },
    {
      geometry: new three.BoxGeometry(0.056, 0.048, 0.056),
      matrix: composeMatrix(three, 0, -0.24, 0),
    },
  ]);
}

function createPlaquesGeo(
  three: ThreeNamespace,
  placements: readonly HallDoorPlacement[]
): THREE.BufferGeometry {
  const quadW = 1.66;
  const quadH = 0.415;
  const count = placements.length;
  const positions = new Float32Array(count * 6 * 3);
  const normals = new Float32Array(count * 6 * 3);
  const uvs = new Float32Array(count * 6 * 2);
  const slots = new Float32Array(count * 6);

  const corners: readonly (readonly [number, number, number, number])[] = [
    [-quadW * 0.5, quadH * 0.5, 0, 1],
    [-quadW * 0.5, -quadH * 0.5, 0, 0],
    [quadW * 0.5, -quadH * 0.5, 1, 0],
    [-quadW * 0.5, quadH * 0.5, 0, 1],
    [quadW * 0.5, -quadH * 0.5, 1, 0],
    [quadW * 0.5, quadH * 0.5, 1, 1],
  ];

  const vTmp = new three.Vector3();
  const nTmp = new three.Vector3();
  const cols = 3;
  const rows = 3;

  for (let slot = 0; slot < count; slot += 1) {
    const p = placements[slot]!;
    const s = p.scale;
    const sinR = Math.sin(p.rotY);
    const cosR = Math.cos(p.rotY);
    const col = slot % cols;
    const rowTop = Math.floor(slot / cols);
    const uMin = col / cols;
    const uSpan = 1 / cols;
    // Note: Canvas2D Y=0 maps to WebGL V=1 (top row = rowTop 0 -> vMax 1.0)
    const vMax = 1 - rowTop / rows;
    const vSpan = 1 / rows;
    const vMin = vMax - vSpan;
    const mat = composeMatrix(
      three,
      p.x + sinR * (0.31 * s),
      p.yBase + 3.33 * s,
      p.z + cosR * (0.31 * s),
      p.rotY,
      0,
      0,
      s,
      s,
      s
    );

    for (let k = 0; k < 6; k += 1) {
      const [lx, ly, lu, lv] = corners[k]!;
      const idx = slot * 6 + k;
      vTmp.set(lx, ly, 0).applyMatrix4(mat);
      nTmp.set(0, 0, 1).transformDirection(mat);

      positions[idx * 3] = vTmp.x;
      positions[idx * 3 + 1] = vTmp.y;
      positions[idx * 3 + 2] = vTmp.z;
      normals[idx * 3] = nTmp.x;
      normals[idx * 3 + 1] = nTmp.y;
      normals[idx * 3 + 2] = nTmp.z;
      uvs[idx * 2] = uMin + lu * uSpan;
      uvs[idx * 2 + 1] = vMin + lv * vSpan;
      slots[idx] = slot;
    }
  }

  const geo = new three.BufferGeometry();
  geo.setAttribute('position', new three.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new three.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new three.BufferAttribute(uvs, 2));
  geo.setAttribute('aSlot', new three.BufferAttribute(slots, 1));
  return geo;
}

interface ContactShadowSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
  readonly d: number;
  readonly rotY: number;
  readonly isRect: number;
  readonly opacity: number;
}

function createBatchedContactShadowsGeo(
  three: ThreeNamespace,
  shadows: readonly ContactShadowSpec[]
): THREE.BufferGeometry {
  const count = shadows.length;
  const positions = new Float32Array(count * 6 * 3);
  const uvs = new Float32Array(count * 6 * 2);
  const meta = new Float32Array(count * 6 * 2);

  const corners: readonly (readonly [number, number, number, number])[] = [
    [-0.5, -0.5, 0, 0],
    [-0.5, 0.5, 0, 1],
    [0.5, 0.5, 1, 1],
    [-0.5, -0.5, 0, 0],
    [0.5, 0.5, 1, 1],
    [0.5, -0.5, 1, 0],
  ];

  const vTmp = new three.Vector3();
  for (let i = 0; i < count; i += 1) {
    const sh = shadows[i]!;
    const mat = composeMatrix(three, sh.x, sh.y, sh.z, sh.rotY, 0, 0, sh.w, 1, sh.d);
    for (let k = 0; k < 6; k += 1) {
      const [lx, lz, lu, lv] = corners[k]!;
      const idx = i * 6 + k;
      vTmp.set(lx, 0, lz).applyMatrix4(mat);
      positions[idx * 3] = vTmp.x;
      positions[idx * 3 + 1] = vTmp.y;
      positions[idx * 3 + 2] = vTmp.z;
      uvs[idx * 2] = lu;
      uvs[idx * 2 + 1] = lv;
      meta[idx * 2] = sh.isRect;
      meta[idx * 2 + 1] = sh.opacity;
    }
  }

  const geo = new three.BufferGeometry();
  geo.setAttribute('position', new three.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new three.BufferAttribute(uvs, 2));
  geo.setAttribute('aShadowMeta', new three.BufferAttribute(meta, 2));
  return geo;
}

function pushWallPanelMolding(
  three: ThreeNamespace,
  parts: MergeGeometryPart[],
  normalDir: 'x+' | 'x-' | 'z+',
  wallFaceCoord: number,
  c1: number,
  c2: number,
  y1: number,
  y2: number,
  recessParts?: MergeGeometryPart[]
): void {
  const thick = 0.04;
  const barW = 0.055;
  const midC = (c1 + c2) * 0.5;
  const spanC = Math.abs(c2 - c1);
  const midY = (y1 + y2) * 0.5;
  const spanY = Math.abs(y2 - y1);
  const inward = normalDir === 'x+' || normalDir === 'z+' ? 0.01 : -0.01;

  if (normalDir === 'z+') {
    const z = wallFaceCoord;
    parts.push(
      { geometry: new three.BoxGeometry(spanC, barW, thick), matrix: composeMatrix(three, midC, y2, z) },
      { geometry: new three.BoxGeometry(spanC, barW, thick), matrix: composeMatrix(three, midC, y1, z) },
      { geometry: new three.BoxGeometry(barW, spanY, thick), matrix: composeMatrix(three, c1, midY, z) },
      { geometry: new three.BoxGeometry(barW, spanY, thick), matrix: composeMatrix(three, c2, midY, z) }
    );
    if (recessParts && spanC > barW * 2 && spanY > barW * 2) {
      recessParts.push({
        geometry: new three.BoxGeometry(spanC - barW, spanY - barW, 0.016),
        matrix: composeMatrix(three, midC, midY, z + inward * 0.4),
      });
    }
  } else {
    const x = wallFaceCoord;
    parts.push(
      { geometry: new three.BoxGeometry(thick, barW, spanC), matrix: composeMatrix(three, x, y2, midC) },
      { geometry: new three.BoxGeometry(thick, barW, spanC), matrix: composeMatrix(three, x, y1, midC) },
      { geometry: new three.BoxGeometry(thick, spanY, barW), matrix: composeMatrix(three, x, midY, c1) },
      { geometry: new three.BoxGeometry(thick, spanY, barW), matrix: composeMatrix(three, x, midY, c2) }
    );
    if (recessParts && spanC > barW * 2 && spanY > barW * 2) {
      recessParts.push({
        geometry: new three.BoxGeometry(0.016, spanY - barW, spanC - barW),
        matrix: composeMatrix(three, x + inward * 0.4, midY, midC),
      });
    }
  }
}

/**
 * Builds the Phase 15 Royal Mansion Interior:
 * - Full-archway vestibule aligned to `exterior.glb`'s full curved main portal (0..6.76m)
 * - Moody warm sandstone walls (`#8a7d6c`) amplifying chandelier golden light & sconces
 * - Luxury honed Carrara marble staircases with gold nosing & 0.00m wall-flush skirting
 * - Symmetrical left & right lounges, flickering fireplace & 8 hammered-brass palm planters (gamle)
 * - Live real-time 3D analog wall clock, golden photo frames from `public/images/frames/`
 * - 9 real enclosed walkable furnished rooms directly behind all 9 arched doors.
 */
export function buildMansionHall(
  three: ThreeNamespace,
  materials: MansionInteriorMaterialBundle,
  pbrLib: PbrMaterialLibrary,
  options?: {
    readonly floorOffsetY?: number;
    readonly maxAnisotropy?: number;
    readonly Reflector?: ReflectorConstructor;
    readonly viewportWidth?: number;
    readonly viewportHeight?: number;
    readonly appliedDpr?: number;
    readonly shadowMapSize?: number;
  }
): MansionHallHandle {
  const floorOffsetY = options?.floorOffsetY ?? 0;
  const maxAniso = options?.maxAnisotropy ?? 4;
  const initW = Math.max(256, options?.viewportWidth ?? 390);
  const initH = Math.max(256, options?.viewportHeight ?? 844);
  const group = new three.Group();
  group.name = 'photorealistic-mansion-hall';
  group.position.y = floorOffsetY;
  const interiorLightsGroup = new three.Group();
  interiorLightsGroup.name = 'mansion-interior-lights';
  group.add(interiorLightsGroup);

  const sofaLoungeAnchor = new three.Group();
  sofaLoungeAnchor.name = 'sofaLoungeAnchor';
  const fireplaceAnchor = new three.Group();
  fireplaceAnchor.name = 'fireplaceAnchor';
  const chandelierAnchor = new three.Group();
  chandelierAnchor.name = 'chandelierAnchor';
  const entranceGreetingAnchor = new three.Group();
  entranceGreetingAnchor.name = 'entranceGreetingAnchor';
  entranceGreetingAnchor.position.set(0, 0, -1.8);
  const companionGuideSlot = new three.Group();
  companionGuideSlot.name = 'companionGuideSlot';
  companionGuideSlot.position.set(1.1, 0, -2.1);
  const ceilingBlastEmitterAnchor = new three.Group();
  ceilingBlastEmitterAnchor.name = 'ceilingBlastEmitterAnchor';
  ceilingBlastEmitterAnchor.position.set(0, 6.2, -0.4);
  group.add(
    sofaLoungeAnchor,
    fireplaceAnchor,
    chandelierAnchor,
    entranceGreetingAnchor,
    companionGuideSlot,
    ceilingBlastEmitterAnchor
  );

  const wallParts: MergeGeometryPart[] = [];
  const ceilingParts: MergeGeometryPart[] = [];
  const wainscotPanelParts: MergeGeometryPart[] = [];
  const moldingParts: MergeGeometryPart[] = [];
  const carraraParts: MergeGeometryPart[] = [];
  const stairMarbleParts: MergeGeometryPart[] = [];
  const glassPanelParts: MergeGeometryPart[] = [];
  const mirrorBrassParts: MergeGeometryPart[] = [];
  const coveParts: MergeGeometryPart[] = [];
  const walnutParts: MergeGeometryPart[] = [];
  const leatherParts: MergeGeometryPart[] = [];
  const brassParts: MergeGeometryPart[] = [];
  const roseParts: MergeGeometryPart[] = [];
  const emeraldParts: MergeGeometryPart[] = [];
  const palmParts: MergeGeometryPart[] = [];
  const ironParts: MergeGeometryPart[] = [];
  const walkableColliderParts: MergeGeometryPart[] = [];
  const obstacleColliderParts: MergeGeometryPart[] = [];
  const contactShadows: ContactShadowSpec[] = [];

  // 1. Luminous Polished Calacatta Pearl-Ivory Floor + 0.35x Planar Reflection (desktop only; mobile relies on marble clearcoat + IBL)
  const floorLength = 20.0;
  const floorCenterZ = -7.1;
  const floorGeo = new three.PlaneGeometry(18, floorLength, 1, 1);
  let reflectorGeo: THREE.PlaneGeometry | null = null;
  const enableDesktopReflector = Boolean(options?.Reflector) && initW > 768;
  const initReflScale = 0.35;
  const reflectorMesh = enableDesktopReflector && options?.Reflector
    ? (() => {
        reflectorGeo = new three.PlaneGeometry(18, floorLength);
        const refl = new options.Reflector(reflectorGeo, {
          clipBias: 0.003,
          textureWidth: Math.max(96, Math.floor(initW * initReflScale)),
          textureHeight: Math.max(96, Math.floor(initH * initReflScale)),
          color: 0x5c5243,
        });
        const origOnBeforeRender = refl.onBeforeRender.bind(refl);
        let reflFrameSeq = 0;
        refl.onBeforeRender = (rnd, scn, cam, geo, mat, grp) => {
          // Render 0.5x planar marble reflection on alternating frames (30Hz target refresh -> 60fps main loop)
          if ((reflFrameSeq & 1) === 0) {
            origOnBeforeRender(rnd, scn, cam, geo, mat, grp);
          }
          reflFrameSeq += 1;
        };
        refl.rotation.x = -Math.PI * 0.5;
        refl.position.set(0, -0.004, floorCenterZ);
        refl.renderOrder = -1;
        refl.visible = false;
        refl.frustumCulled = false;
        return refl;
      })()
    : null;
  if (reflectorMesh) {
    group.add(reflectorMesh);
  }

  const floorMesh = new three.Mesh(floorGeo, materials.inlaidFloorMarble);
  floorMesh.rotation.x = -Math.PI * 0.5;
  floorMesh.position.set(0, 0.0, floorCenterZ);
  floorMesh.receiveShadow = true;
  floorMesh.frustumCulled = false;
  group.add(floorMesh);

  const carpetsMesh = new three.Mesh(
    mergeStaticGeometries(three, [
      { geometry: new three.BoxGeometry(3.2, 0.016, 15.2), matrix: composeMatrix(three, 0, 0.008, -8.6) },
      { geometry: new three.BoxGeometry(3.3, 0.016, 5.4), matrix: composeMatrix(three, 3.85, 0.008, -10.0) },
      { geometry: new three.BoxGeometry(3.3, 0.016, 5.4), matrix: composeMatrix(three, -3.85, 0.008, -10.0) },
    ]),
    materials.persianCarpet
  );
  carpetsMesh.receiveShadow = true;
  carpetsMesh.frustumCulled = false;

  group.add(carpetsMesh);

  // 2. Full-Arch Entrance Wall (0..6.76m apex) & Tall Enclosed Marble Vestibule (Z = +3.35 -> +1.00m)
  const frontWallShape = new three.Shape();
  frontWallShape.moveTo(-9.0, 0);
  frontWallShape.lineTo(9.0, 0);
  frontWallShape.lineTo(9.0, 8.45);
  frontWallShape.lineTo(-9.0, 8.45);
  frontWallShape.closePath();
  frontWallShape.holes.push(createArchPath(three, 1.94, 4.6, 6.76, 0));

  wallParts.push({
    geometry: new three.ExtrudeGeometry(frontWallShape, {
      depth: 0.36,
      bevelEnabled: false,
      curveSegments: 14,
    }),
    matrix: composeMatrix(three, 0, 0, 2.52),
  });

  wallParts.push(
    { geometry: new three.BoxGeometry(0.46, 7.35, 2.42), matrix: composeMatrix(three, -2.14, 3.675, 2.18) },
    { geometry: new three.BoxGeometry(0.46, 7.35, 2.42), matrix: composeMatrix(three, 2.14, 3.675, 2.18) },
    // Outer cheek sealing flanges behind exterior GLB pilasters so zero sky/grass slivers ever peek around arch jambs
    { geometry: new three.BoxGeometry(1.15, 7.35, 0.52), matrix: composeMatrix(three, -2.55, 3.675, 2.86) },
    { geometry: new three.BoxGeometry(1.15, 7.35, 0.52), matrix: composeMatrix(three, 2.55, 3.675, 2.86) },
    { geometry: new three.BoxGeometry(5.6, 0.85, 0.52), matrix: composeMatrix(three, 0, 7.05, 2.86) },
    { geometry: new three.BoxGeometry(4.74, 0.48, 2.42), matrix: composeMatrix(three, 0, 7.12, 2.18) },
    { geometry: new three.BoxGeometry(4.65, 0.14, 2.52), matrix: composeMatrix(three, 0, -0.068, 2.2) }
  );
  brassParts.push(
    { geometry: new three.BoxGeometry(0.1, 0.14, 2.38), matrix: composeMatrix(three, -1.89, 4.6, 2.18) },
    { geometry: new three.BoxGeometry(0.1, 0.14, 2.38), matrix: composeMatrix(three, 1.89, 4.6, 2.18) },
    { geometry: new three.BoxGeometry(0.24, 4.72, 0.26), matrix: composeMatrix(three, -1.86, 2.36, 1.04) },
    { geometry: new three.BoxGeometry(0.24, 4.72, 0.26), matrix: composeMatrix(three, 1.86, 2.36, 1.04) }
  );
  walkableColliderParts.push({
    geometry: new three.BoxGeometry(4.65, 0.12, 2.52),
    matrix: composeMatrix(three, 0, -0.058, 2.2),
  });
  obstacleColliderParts.push(
    { geometry: new three.BoxGeometry(0.48, 6.8, 2.42), matrix: composeMatrix(three, -2.14, 3.4, 2.18) },
    { geometry: new three.BoxGeometry(0.48, 6.8, 2.42), matrix: composeMatrix(three, 2.14, 3.4, 2.18) },
    { geometry: new three.BoxGeometry(7.1, 8.2, 0.6), matrix: composeMatrix(three, -5.45, 4.1, 2.75) },
    { geometry: new three.BoxGeometry(7.1, 8.2, 0.6), matrix: composeMatrix(three, 5.45, 4.1, 2.75) }
  );

  // 2B. Left, Right & Back Interior Walls WITH TRUE ARCHED DOOR CUTOUTS into all 9 Rooms!
  // Extrude Left Wall in local 2D (x = worldZ in [-17.05..+2.9], y in [0..8.45]) -> rotateY(+PI/2) at X = -9.04
  const westWallShape = new three.Shape();
  westWallShape.moveTo(-2.9, 0);
  westWallShape.lineTo(17.05, 0);
  westWallShape.lineTo(17.05, 8.45);
  westWallShape.lineTo(-2.9, 8.45);
  westWallShape.closePath();
  for (const d of HALL_DOOR_PLACEMENTS) {
    if (d.x < -8.0) {
      const cx = -d.z;
      westWallShape.holes.push(
        createArchPath(three, 0.78 * d.scale, d.yBase + 1.92 * d.scale, d.yBase + 2.92 * d.scale, d.yBase, cx)
      );
    }
  }
  wallParts.push({
    geometry: new three.ExtrudeGeometry(westWallShape, { depth: 0.24, bevelEnabled: false, curveSegments: 8 }),
    matrix: composeMatrix(three, -9.04, 0, 0, Math.PI * 0.5),
  });

  // East Wall (rotateY(-PI/2) -> local +X maps to +worldZ)
  const eastWallShape = new three.Shape();
  eastWallShape.moveTo(-17.05, 0);
  eastWallShape.lineTo(2.9, 0);
  eastWallShape.lineTo(2.9, 8.45);
  eastWallShape.lineTo(-17.05, 8.45);
  eastWallShape.closePath();
  for (const d of HALL_DOOR_PLACEMENTS) {
    if (d.x > 8.0) {
      eastWallShape.holes.push(
        createArchPath(three, 0.78 * d.scale, d.yBase + 1.92 * d.scale, d.yBase + 2.92 * d.scale, d.yBase, d.z)
      );
    }
  }
  wallParts.push({
    geometry: new three.ExtrudeGeometry(eastWallShape, { depth: 0.24, bevelEnabled: false, curveSegments: 8 }),
    matrix: composeMatrix(three, 9.04, 0, 0, -Math.PI * 0.5),
  });

  assertZeroDoorStairOverlap(three);

  // Rear Sanctuary Wall with cutouts for all rear arched doors (ground + upper-right ROOM_3)
  const backWallShape = new three.Shape();
  backWallShape.moveTo(-9.2, 0);
  backWallShape.lineTo(9.2, 0);
  backWallShape.lineTo(9.2, 8.45);
  backWallShape.lineTo(-9.2, 8.45);
  backWallShape.closePath();
  for (const rearDoor of HALL_DOOR_PLACEMENTS) {
    if (rearDoor.z < -16.0) {
      backWallShape.holes.push(
        createArchPath(
          three,
          0.78 * rearDoor.scale,
          rearDoor.yBase + 1.92 * rearDoor.scale,
          rearDoor.yBase + 2.92 * rearDoor.scale,
          rearDoor.yBase,
          rearDoor.x
        )
      );
    }
  }
  wallParts.push({
    geometry: new three.ExtrudeGeometry(backWallShape, { depth: 0.26, bevelEnabled: false, curveSegments: 8 }),
    matrix: composeMatrix(three, 0, 0, -17.06),
  });

  // Bright Luminous Soft White Coffered Ceiling Roof Deck (`#f8f6f2`)
  ceilingParts.push({
    geometry: new three.BoxGeometry(18.4, 0.36, floorLength + 0.5),
    matrix: composeMatrix(three, 0, 8.54, floorCenterZ),
  });

  // Segmented Wall Obstacle Colliders (leaving 100% open passages through all 9 arched doorways!)
  // Ground West & East walls X = +-8.80: unobstructed forward doors at z = -0.1 (+-0.82)
  for (const wallX of [-8.8, 8.8] as const) {
    for (const [zA, zB] of [
      [2.9, 0.72],
      [-0.92, -17.0],
    ] as const) {
      obstacleColliderParts.push({
        geometry: new three.BoxGeometry(0.42, 3.6, Math.abs(zA - zB)),
        matrix: composeMatrix(three, wallX, 1.8, (zA + zB) * 0.5),
      });
    }
    // Upper West & East walls X = +-8.80: upper balcony doors at z = -10.2 (+-0.80) and z = -14.3 (+-0.80)
    for (const [zA, zB] of [
      [-6.8, -9.4],
      [-11.0, -13.5],
      [-15.1, -17.0],
    ] as const) {
      obstacleColliderParts.push({
        geometry: new three.BoxGeometry(0.42, 4.0, Math.abs(zA - zB)),
        matrix: composeMatrix(three, wallX, 5.8, (zA + zB) * 0.5),
      });
    }
  }
  // Back wall Z = -16.85: Ground rear arches at x = -3.75 (+-0.78) & x = +3.75 (+-0.78); Upper-Right ROOM_3 arch at x = +4.15 (+-0.72), y = 3.85
  for (const [xA, xB] of [
    [-9.0, -4.53],
    [-2.97, 2.97],
    [4.53, 9.0],
  ] as const) {
    obstacleColliderParts.push({
      geometry: new three.BoxGeometry(Math.abs(xB - xA), 3.6, 0.45),
      matrix: composeMatrix(three, (xA + xB) * 0.5, 1.8, -16.85),
    });
  }
  for (const [xA, xB] of [
    [-9.0, 3.43],
    [4.87, 9.0],
  ] as const) {
    obstacleColliderParts.push({
      geometry: new three.BoxGeometry(Math.abs(xB - xA), 4.8, 0.45),
      matrix: composeMatrix(three, (xA + xB) * 0.5, 6.0, -16.85),
    });
  }
  obstacleColliderParts.push({
    geometry: new three.BoxGeometry(1.5, 1.9, 0.45),
    matrix: composeMatrix(three, 4.15, 7.65, -16.85),
  });

  // Coffered Ceiling Grid + Warm Golden Cove Glow Strips + Mezzanine Soffit Downlights
  const beamXs = [-3.2, 3.2] as const;
  const beamZs = [0.2, -4.1, -8.4, -12.7, -16.6] as const;
  for (const bx of beamXs) {
    moldingParts.push({
      geometry: new three.BoxGeometry(0.58, 0.48, floorLength),
      matrix: composeMatrix(three, bx, 8.12, floorCenterZ),
    });
  }
  for (const bz of beamZs) {
    moldingParts.push({
      geometry: new three.BoxGeometry(17.6, 0.48, 0.58),
      matrix: composeMatrix(three, 0, 8.12, bz),
    });
  }
  for (let zi = 0; zi < beamZs.length - 1; zi += 1) {
    const z1 = beamZs[zi]! - 0.34;
    const z2 = beamZs[zi + 1]! + 0.34;
    const midZ = (z1 + z2) * 0.5;
    const cofferLen = Math.abs(z1 - z2);
    coveParts.push(
      { geometry: new three.BoxGeometry(5.84, 0.05, 0.08), matrix: composeMatrix(three, 0, 8.34, z1) },
      { geometry: new three.BoxGeometry(5.84, 0.05, 0.08), matrix: composeMatrix(three, 0, 8.34, z2) },
      { geometry: new three.BoxGeometry(0.08, 0.05, cofferLen), matrix: composeMatrix(three, -2.92, 8.34, midZ) },
      { geometry: new three.BoxGeometry(0.08, 0.05, cofferLen), matrix: composeMatrix(three, 2.92, 8.34, midZ) }
    );
  }
  moldingParts.push(
    { geometry: new three.BoxGeometry(0.3, 0.34, floorLength), matrix: composeMatrix(three, -8.68, 8.22, floorCenterZ) },
    { geometry: new three.BoxGeometry(0.3, 0.34, floorLength), matrix: composeMatrix(three, 8.68, 8.22, floorCenterZ) },
    { geometry: new three.BoxGeometry(17.6, 0.34, 0.3), matrix: composeMatrix(three, 0, 8.22, -16.72) }
  );

  // Wall Molding Panels (Dado Wainscoting segmented cleanly around every doorway)
  for (const wallX of [-8.75, 8.75] as const) {
    for (const [zA, zB] of [[2.8, 0.96], [-1.16, -16.75]] as const) {
      const len = Math.abs(zA - zB);
      const cz = (zA + zB) * 0.5;
      moldingParts.push(
        { geometry: new three.BoxGeometry(0.1, 0.14, len), matrix: composeMatrix(three, wallX, 1.05, cz) },
        { geometry: new three.BoxGeometry(0.1, 0.18, len), matrix: composeMatrix(three, wallX, 0.09, cz) }
      );
    }
  }
  for (const [xA, xB] of [[-8.7, -4.85], [-2.65, 2.65], [4.85, 8.7]] as const) {
    const len = Math.abs(xA - xB);
    const cx = (xA + xB) * 0.5;
    moldingParts.push(
      { geometry: new three.BoxGeometry(len, 0.14, 0.1), matrix: composeMatrix(three, cx, 1.05, -16.78) },
      { geometry: new three.BoxGeometry(len, 0.18, 0.1), matrix: composeMatrix(three, cx, 0.09, -16.78) }
    );
  }
  for (const side of [-1, 1] as const) {
    const faceX = side * 8.76;
    const dir = side === -1 ? 'x+' : 'x-';
    for (const [z1, z2] of [[-1.3, -3.8], [-4.4, -7.2]] as const) {
      pushWallPanelMolding(three, moldingParts, dir, faceX, z1, z2, 0.28, 0.9, wainscotPanelParts);
      pushWallPanelMolding(three, moldingParts, dir, faceX, z1, z2, 1.45, 3.25, wainscotPanelParts);
    }
    for (const [z1, z2] of [[-1.3, -3.8], [-4.4, -7.2], [-11.3, -13.1], [-15.3, -16.4]] as const) {
      pushWallPanelMolding(three, moldingParts, dir, faceX, z1, z2, 4.65, 7.55, wainscotPanelParts);
    }
  }
  for (const [x1, x2] of [[-8.2, -5.2], [-2.55, -1.2], [1.2, 2.55], [5.2, 8.2]] as const) {
    pushWallPanelMolding(three, moldingParts, 'z+', -16.78, x1, x2, 0.28, 0.9, wainscotPanelParts);
    pushWallPanelMolding(three, moldingParts, 'z+', -16.78, x1, x2, 1.45, 3.15, wainscotPanelParts);
  }
  for (const [x1, x2] of [[-5.6, -1.6], [1.5, 2.85], [5.45, 7.8]] as const) {
    pushWallPanelMolding(three, moldingParts, 'z+', -16.78, x1, x2, 4.9, 7.55, wainscotPanelParts);
  }

  // Ornate Golden Wall Sconces along Mezzanine Piers & Hall Walls
  for (const side of [-1, 1] as const) {
    for (const sz of [-7.9, -12.25, -16.1]) {
      brassParts.push(
        { geometry: new three.BoxGeometry(0.06, 0.36, 0.18), matrix: composeMatrix(three, side * 8.72, 2.25, sz) },
        { geometry: new three.CylinderGeometry(0.04, 0.04, 0.16, 6), matrix: composeMatrix(three, side * 8.6, 2.22, sz, 0, 0, Math.PI * 0.5) }
      );
      coveParts.push({
        geometry: new three.OctahedronGeometry(0.085, 0),
        matrix: composeMatrix(three, side * 8.54, 2.34, sz),
      });
    }
  }
  for (const bx of [-7.0, -3.5, 0, 3.5, 7.0]) {
    coveParts.push({
      geometry: new three.CylinderGeometry(0.11, 0.11, 0.03, 8),
      matrix: composeMatrix(three, bx, 3.56, -15.0),
    });
  }

  // 3. U-Shaped Mezzanine Balcony + Fluted Marble Columns + Shining Tempered Glass Railings (terminating at z = -7.80)
  wallParts.push(
    { geometry: new three.BoxGeometry(3.4, 0.28, 9.2), matrix: composeMatrix(three, -7.1, 3.71, -12.4) },
    { geometry: new three.BoxGeometry(3.4, 0.28, 9.2), matrix: composeMatrix(three, 7.1, 3.71, -12.4) },
    { geometry: new three.BoxGeometry(10.8, 0.28, 3.4), matrix: composeMatrix(three, 0, 3.71, -15.3) }
  );
  stairMarbleParts.push(
    { geometry: new three.BoxGeometry(0.22, 0.32, 9.2), matrix: composeMatrix(three, -5.44, 3.73, -12.4) },
    { geometry: new three.BoxGeometry(0.22, 0.32, 9.2), matrix: composeMatrix(three, 5.44, 3.73, -12.4) },
    { geometry: new three.BoxGeometry(10.8, 0.32, 0.22), matrix: composeMatrix(three, 0, 3.73, -13.64) }
  );
  walkableColliderParts.push(
    { geometry: new three.BoxGeometry(3.4, 0.12, 9.2), matrix: composeMatrix(three, -7.1, 3.79, -12.4) },
    { geometry: new three.BoxGeometry(3.4, 0.12, 9.2), matrix: composeMatrix(three, 7.1, 3.79, -12.4) },
    { geometry: new three.BoxGeometry(10.8, 0.12, 3.4), matrix: composeMatrix(three, 0, 3.79, -15.3) }
  );

  const glassPostMatrices: THREE.Matrix4[] = [];
  const columnMatrices: THREE.Matrix4[] = [];

  for (const side of [-1, 1] as const) {
    // Keep front/mid balcony piers (-7.9, -12.25); omit rear -16.1 pillars so ROOM_2 & ROOM_4 doorways stay 100% open
    for (const pz of [-7.9, -12.25]) {
      columnMatrices.push(composeMatrix(three, side * 5.56, 0, pz));
      brassParts.push({
        geometry: new three.CylinderGeometry(0.28, 0.26, 0.08, 12, 1),
        matrix: composeMatrix(three, side * 5.56, 3.28, pz),
      });
      contactShadows.push({
        x: side * 5.56,
        y: 0.008,
        z: pz,
        w: 1.55,
        d: 1.55,
        rotY: 0,
        isRect: 0,
        opacity: 0.42,
      });
    }
    // Coffered ornamental arch beam spanning cleanly across rear gallery above the removed -16.1 pillars
    moldingParts.push(
      { geometry: new three.BoxGeometry(0.56, 0.36, 4.55), matrix: composeMatrix(three, side * 5.56, 3.44, -14.55) },
      { geometry: new three.BoxGeometry(0.68, 0.1, 4.55), matrix: composeMatrix(three, side * 5.56, 3.25, -14.55) },
      { geometry: new three.BoxGeometry(0.64, 0.28, 0.34), matrix: composeMatrix(three, side * 5.56, 3.12, -16.65) }
    );
    brassParts.push({
      geometry: new three.BoxGeometry(0.18, 0.035, 4.45),
      matrix: composeMatrix(three, side * 5.56, 3.19, -14.55),
    });
    // Mirror-gold handrail + bright marble shoe channel + continuous tempered glass balustrade panel (z = -7.80 .. -13.62)
    mirrorBrassParts.push(
      { geometry: new three.BoxGeometry(0.14, 0.08, 5.84), matrix: composeMatrix(three, side * 5.48, 4.84, -10.71) },
      { geometry: new three.BoxGeometry(0.12, 0.07, 5.84), matrix: composeMatrix(three, side * 5.48, 3.92, -10.71) }
    );
    glassPanelParts.push({
      geometry: new three.BoxGeometry(0.036, 0.86, 5.82),
      matrix: composeMatrix(three, side * 5.48, 4.38, -10.71),
    });
    obstacleColliderParts.push({
      geometry: new three.BoxGeometry(0.38, 1.8, 5.84),
      matrix: composeMatrix(three, side * 5.48, 4.75, -10.71),
    });
    for (let bz = -7.8; bz >= -13.4; bz -= 1.45) {
      glassPostMatrices.push(composeMatrix(three, side * 5.48, 4.38, bz));
    }

    // Balcony front return glass rail at z = -7.80 spanning cleanly from corner +-5.48 to Staircase inner newel +-6.50
    const returnMidX = side * 5.99;
    const returnLen = 1.04;
    mirrorBrassParts.push(
      { geometry: new three.BoxGeometry(returnLen, 0.08, 0.14), matrix: composeMatrix(three, returnMidX, 4.84, -7.8) },
      { geometry: new three.BoxGeometry(returnLen, 0.07, 0.12), matrix: composeMatrix(three, returnMidX, 3.92, -7.8) }
    );
    glassPanelParts.push({
      geometry: new three.BoxGeometry(returnLen, 0.86, 0.036),
      matrix: composeMatrix(three, returnMidX, 4.38, -7.8),
    });
    obstacleColliderParts.push({
      geometry: new three.BoxGeometry(returnLen, 1.8, 0.34),
      matrix: composeMatrix(three, returnMidX, 4.75, -7.8),
    });
  }

  mirrorBrassParts.push(
    { geometry: new three.BoxGeometry(11.1, 0.08, 0.14), matrix: composeMatrix(three, 0, 4.84, -13.62) },
    { geometry: new three.BoxGeometry(11.1, 0.07, 0.12), matrix: composeMatrix(three, 0, 3.92, -13.62) }
  );
  glassPanelParts.push({
    geometry: new three.BoxGeometry(11.0, 0.86, 0.036),
    matrix: composeMatrix(three, 0, 4.38, -13.62),
  });
  obstacleColliderParts.push({
    geometry: new three.BoxGeometry(11.1, 1.8, 0.38),
    matrix: composeMatrix(three, 0, 4.75, -13.62),
  });
  for (let bx = -5.2; bx <= 5.2; bx += 1.48) {
    glassPostMatrices.push(composeMatrix(three, bx, 4.38, -13.62));
  }

  const columnGeo = createFlutedColumnGeometry(three);
  const columnInstanced = new three.InstancedMesh(
    columnGeo,
    materials.carraraMarble,
    columnMatrices.length
  );
  columnMatrices.forEach((m, i) => columnInstanced.setMatrixAt(i, m));
  columnInstanced.instanceMatrix.needsUpdate = true;
  columnInstanced.frustumCulled = false;
  group.add(columnInstanced);

  // 4. Parametric Cylindrical Curved Marble Staircases + Exact Edge-Aligned Glass Railings & Gold Handrails
  const leftStairCurve = createLeftStairSpline(three);
  const createRadialSectorPrism = (
    spec: CurvedStairSpec,
    rIn: number,
    rOut: number,
    thetaA: number,
    thetaB: number,
    yBottom: number,
    yTop: number
  ): THREE.BufferGeometry => {
    const height = Math.max(0.02, yTop - yBottom);
    const p1x = spec.centerX + rIn * Math.cos(thetaA);
    const p1z = spec.centerZ + rIn * Math.sin(thetaA);
    const p2x = spec.centerX + rOut * Math.cos(thetaA);
    const p2z = spec.centerZ + rOut * Math.sin(thetaA);
    const p3x = spec.centerX + rOut * Math.cos(thetaB);
    const p3z = spec.centerZ + rOut * Math.sin(thetaB);
    const p4x = spec.centerX + rIn * Math.cos(thetaB);
    const p4z = spec.centerZ + rIn * Math.sin(thetaB);

    const shape = new three.Shape();
    shape.moveTo(p1x, -p1z);
    shape.lineTo(p2x, -p2z);
    shape.lineTo(p3x, -p3z);
    shape.lineTo(p4x, -p4z);
    shape.closePath();

    const geo = new three.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    geo.rotateX(-Math.PI * 0.5);
    geo.translate(0, yBottom, 0);
    return geo;
  };

  for (const spec of [CURVED_STAIR_SPECS.left, CURVED_STAIR_SPECS.right] as const) {
    const stepCount = spec.stepCount;
    const stepRise = (spec.topY - spec.bottomY) / stepCount;
    const rMid = (spec.innerRadius + spec.outerRadius) * 0.5;
    const radialWidth = spec.outerRadius - spec.innerRadius;
    const angSpan = spec.endAngle - spec.startAngle;
    const overlapFrac = 0.006;

    for (let i = 0; i < stepCount; i += 1) {
      const u0 = i / stepCount;
      const u1 = Math.min(1.0 + overlapFrac, (i + 1) / stepCount + overlapFrac);
      const uNext = (i + 1) / stepCount;
      const stepTopY = spec.bottomY + (i + 1) * stepRise;
      const theta0 = spec.startAngle + angSpan * u0;
      const theta1 = spec.startAngle + angSpan * u1;

      // Crisp honed Pearl-Marble Radial Sector Tread & Solid Carriage Underneath
      stairMarbleParts.push({
        geometry: createRadialSectorPrism(
          spec,
          spec.innerRadius - 0.02,
          spec.outerRadius + 0.02,
          theta0,
          theta1,
          Math.max(spec.bottomY, stepTopY - 0.16),
          stepTopY
        ),
        matrix: new three.Matrix4(),
      });
      if (i > 0 && stepTopY - 0.16 > spec.bottomY + 0.02) {
        stairMarbleParts.push({
          geometry: createRadialSectorPrism(
            spec,
            spec.innerRadius + 0.06,
            spec.outerRadius - 0.06,
            theta0,
            theta1,
            spec.bottomY,
            stepTopY - 0.16
          ),
          matrix: new three.Matrix4(),
        });
      }

      // Mirror-Gold Radial Nosing Bar along exact leading edge (u0)
      const [nInX, , nInZ] = evaluateCurvedStairPoint(spec, u0, spec.innerRadius - 0.01);
      const [nOutX, , nOutZ] = evaluateCurvedStairPoint(spec, u0, spec.outerRadius + 0.01);
      const nDx = nOutX - nInX;
      const nDz = nOutZ - nInZ;
      mirrorBrassParts.push({
        geometry: new three.BoxGeometry(0.065, 0.036, Math.hypot(nDx, nDz)),
        matrix: composeMatrix(
          three,
          (nInX + nOutX) * 0.5,
          stepTopY - 0.012,
          (nInZ + nOutZ) * 0.5,
          Math.atan2(nDx, nDz)
        ),
      });
      if (i % 2 === 1) {
        coveParts.push({
          geometry: new three.BoxGeometry(0.024, 0.018, radialWidth * 0.86),
          matrix: composeMatrix(
            three,
            (nInX + nOutX) * 0.5,
            stepTopY - 0.048,
            (nInZ + nOutZ) * 0.5,
            Math.atan2(nDx, nDz)
          ),
        });
      }

      // Continuous Smooth Walkable Ramp Segment spanning u0 -> uNext across [innerRadius, outerRadius]
      const [pMid0X, pMid0Y, pMid0Z] = evaluateCurvedStairPoint(spec, u0, rMid);
      const [pMid1X, pMid1Y, pMid1Z] = evaluateCurvedStairPoint(spec, uNext, rMid);
      const rDx = pMid1X - pMid0X;
      const rDy = pMid1Y - pMid0Y;
      const rDz = pMid1Z - pMid0Z;
      const horizLen = Math.max(0.05, Math.hypot(rDx, rDz));
      const rampLen = Math.hypot(horizLen, rDy);
      walkableColliderParts.push({
        geometry: new three.BoxGeometry(radialWidth + 0.28, 0.14, rampLen + 0.28),
        matrix: composeMatrix(
          three,
          (pMid0X + pMid1X) * 0.5,
          (pMid0Y + pMid1Y) * 0.5 + 0.06,
          (pMid0Z + pMid1Z) * 0.5,
          Math.atan2(rDx, rDz),
          -Math.atan2(rDy, horizLen)
        ),
      });

      // Strictly Edge-Aligned Glass Balustrades + Brass Base-Shoe + Top Handrail along Inner & Outer Radii
      for (const railRadius of [spec.innerRadius + 0.05, spec.outerRadius - 0.05] as const) {
        const [aX, aY, aZ] = evaluateCurvedStairPoint(spec, u0, railRadius);
        const [bX, bY, bZ] = evaluateCurvedStairPoint(spec, uNext, railRadius);
        const gDx = bX - aX;
        const gDy = bY - aY;
        const gDz = bZ - aZ;
        const gHoriz = Math.max(0.02, Math.hypot(gDx, gDz));
        const gLen = Math.hypot(gHoriz, gDy) + 0.015;
        const gYaw = Math.atan2(gDx, gDz);
        const gPitch = -Math.atan2(gDy, gHoriz);
        const midX = (aX + bX) * 0.5;
        const midBaseY = (aY + bY) * 0.5 + 0.08;
        const midZ = (aZ + bZ) * 0.5;

        glassPanelParts.push({
          geometry: new three.BoxGeometry(0.036, 0.86, gLen),
          matrix: composeMatrix(three, midX, midBaseY + 0.47, midZ, gYaw, gPitch),
        });
        mirrorBrassParts.push(
          {
            geometry: new three.BoxGeometry(0.11, 0.065, gLen),
            matrix: composeMatrix(three, midX, midBaseY + 0.04, midZ, gYaw, gPitch),
          },
          {
            geometry: new three.BoxGeometry(0.135, 0.082, gLen + 0.012),
            matrix: composeMatrix(three, midX, midBaseY + 0.91, midZ, gYaw, gPitch),
          }
        );

        if (i % 2 === 0) {
          glassPostMatrices.push(composeMatrix(three, aX, aY + 0.54, aZ));
        }
        if (i === stepCount - 1) {
          glassPostMatrices.push(composeMatrix(three, bX, bY + 0.54, bZ));
        }
        if (i >= 1) {
          obstacleColliderParts.push({
            geometry: new three.BoxGeometry(0.24, 2.2, gLen),
            matrix: composeMatrix(three, midX, midBaseY + 0.95, midZ, gYaw),
          });
        }
      }
    }
  }

  for (const side of [-1, 1] as const) {
    contactShadows.push(
      { x: side * 4.4, y: 0.008, z: -4.2, w: 2.6, d: 2.8, rotY: side * 0.45, isRect: 1, opacity: 0.42 },
      { x: side * 7.2, y: 0.008, z: -6.2, w: 3.0, d: 3.8, rotY: side * 0.18, isRect: 1, opacity: 0.44 }
    );
  }

  const glassPostGeo = createGlassPostGeometry(three);
  const glassPostInstanced = new three.InstancedMesh(
    glassPostGeo,
    materials.mirrorGoldBrass,
    glassPostMatrices.length
  );
  glassPostMatrices.forEach((m, i) => glassPostInstanced.setMatrixAt(i, m));
  glassPostInstanced.instanceMatrix.needsUpdate = true;
  glassPostInstanced.frustumCulled = false;
  group.add(glassPostInstanced);

  // 5. Enlarged Grand Royal 4-Tier Crystal Chandeliers (`Jhoomar`, ~1.42x larger) calibrated safely above eye/balcony height
  const chandelierSpots: readonly { x: number; y: number; z: number; scale: number }[] = [
    { x: 0, y: 7.70, z: -6.4, scale: 2.16 },
    { x: -4.4, y: 7.46, z: -3.8, scale: 1.24 },
    { x: 4.4, y: 7.46, z: -3.8, scale: 1.24 },
    { x: -4.0, y: 7.46, z: -11.4, scale: 1.24 },
    { x: 4.0, y: 7.46, z: -11.4, scale: 1.24 },
  ];

  const chBrassParts: MergeGeometryPart[] = [
    { geometry: new three.CylinderGeometry(0.036, 0.048, 2.05, 8, 1), matrix: composeMatrix(three, 0, 0.72, 0) },
    { geometry: new three.TorusGeometry(0.30, 0.046, 6, 14), matrix: composeMatrix(three, 0, 1.48, 0, 0, Math.PI * 0.5) },
  ];
  const chBulbParts: MergeGeometryPart[] = [];
  const chCrystalParts: MergeGeometryPart[] = [];

  for (const tier of [
    { r: 1.32, dy: -0.14, count: 16 },
    { r: 0.92, dy: -0.48, count: 12 },
    { r: 0.56, dy: -0.82, count: 8 },
    { r: 0.28, dy: -1.10, count: 6 },
  ]) {
    const hoop = new three.TorusGeometry(tier.r, 0.036, 6, 18);
    hoop.rotateX(Math.PI * 0.5);
    chBrassParts.push({ geometry: hoop, matrix: composeMatrix(three, 0, tier.dy, 0) });

    for (let k = 0; k < tier.count; k += 1) {
      const ang = (k / tier.count) * Math.PI * 2;
      const bx = Math.cos(ang) * tier.r;
      const bz = Math.sin(ang) * tier.r;
      chBulbParts.push({
        geometry: new three.OctahedronGeometry(0.062, 0),
        matrix: composeMatrix(three, bx, tier.dy + 0.11, bz),
      });
      chCrystalParts.push({
        geometry: new three.OctahedronGeometry(0.084, 0),
        matrix: composeMatrix(three, bx, tier.dy - 0.17, bz, 0, 0, 0, 0.66, 2.1, 0.66),
      });
    }
  }
  chCrystalParts.push({
    geometry: new three.OctahedronGeometry(0.15, 0),
    matrix: composeMatrix(three, 0, -1.36, 0, 0, 0, 0, 0.80, 2.1, 0.80),
  });

  const chBrassGeo = mergeStaticGeometries(three, chBrassParts);
  const chBulbGeo = mergeStaticGeometries(three, chBulbParts);
  const chCrystalGeo = mergeStaticGeometries(three, chCrystalParts);

  const chBrassInstanced = new three.InstancedMesh(chBrassGeo, materials.mirrorGoldBrass, chandelierSpots.length);
  const chBulbInstanced = new three.InstancedMesh(chBulbGeo, materials.warmBulbEmissive, chandelierSpots.length);
  const chCrystalInstanced = new three.InstancedMesh(chCrystalGeo, materials.chandelierCrystal, chandelierSpots.length);

  chandelierSpots.forEach((ch, idx) => {
    const mat = composeMatrix(three, ch.x, ch.y, ch.z, 0, 0, 0, ch.scale, ch.scale, ch.scale);
    chBrassInstanced.setMatrixAt(idx, mat);
    chBulbInstanced.setMatrixAt(idx, mat);
    chCrystalInstanced.setMatrixAt(idx, mat);
  });
  chBrassInstanced.instanceMatrix.needsUpdate = true;
  chBulbInstanced.instanceMatrix.needsUpdate = true;
  chCrystalInstanced.instanceMatrix.needsUpdate = true;
  chBrassInstanced.frustumCulled = false;
  chBulbInstanced.frustumCulled = false;
  chCrystalInstanced.frustumCulled = false;
  group.add(chBrassInstanced, chBulbInstanced, chCrystalInstanced);

  // 6. 10 Sculpted Brass & Ivory-Stone Planters (Gamle) with Multi-Frond Indoor Palms
  const planterLocations: readonly (readonly [number, number])[] = [
    [-2.25, 0.75],
    [2.25, 0.75],
    [-7.7, 1.45],
    [7.7, 1.45],
    [-1.92, -16.15],
    [1.92, -16.15],
    [-7.9, -16.0],
    [7.9, -16.0],
    [-5.5, -13.4],
    [5.5, -13.4],
  ];
  for (const [px, pz] of planterLocations) {
    moldingParts.push({
      geometry: new three.CylinderGeometry(0.28, 0.34, 0.24, 10, 1),
      matrix: composeMatrix(three, px, 0.12, pz),
    });
    brassParts.push(
      { geometry: new three.CylinderGeometry(0.32, 0.21, 0.42, 12, 1), matrix: composeMatrix(three, px, 0.45, pz) },
      { geometry: new three.TorusGeometry(0.33, 0.032, 6, 14), matrix: composeMatrix(three, px, 0.66, pz, 0, Math.PI * 0.5) }
    );
    for (let f = 0; f < 9; f += 1) {
      const ang = (f / 9) * Math.PI * 2;
      const tierTilt = 0.38 + (f % 3) * 0.22;
      const frondLen = 0.78 + (f % 2) * 0.16;
      const frondGeo = new three.ConeGeometry(0.13, frondLen, 4);
      frondGeo.translate(0, frondLen * 0.5, 0);
      palmParts.push({
        geometry: frondGeo,
        matrix: composeMatrix(three, px + Math.cos(ang) * 0.08, 0.62, pz + Math.sin(ang) * 0.08, ang, tierTilt),
      });
    }
    contactShadows.push({ x: px, y: 0.009, z: pz, w: 1.05, d: 1.05, rotY: 0, isRect: 0, opacity: 0.44 });
    obstacleColliderParts.push({
      geometry: new three.CylinderGeometry(0.45, 0.45, 1.4, 8),
      matrix: composeMatrix(three, px, 0.7, pz),
    });
  }

  // 7A. Realistic Multi-Layered Hearth Fireplace on East Wall (x = +8.48, z = -12.1)
  const fpX = 8.48;
  const fpZ = -12.1;
  carraraParts.push(
    { geometry: new three.BoxGeometry(0.82, 0.14, 2.8), matrix: composeMatrix(three, fpX - 0.22, 0.07, fpZ) },
    { geometry: new three.CylinderGeometry(0.18, 0.22, 1.5, 10), matrix: composeMatrix(three, fpX, 0.82, fpZ - 1.04) },
    { geometry: new three.CylinderGeometry(0.18, 0.22, 1.5, 10), matrix: composeMatrix(three, fpX, 0.82, fpZ + 1.04) },
    { geometry: new three.BoxGeometry(0.7, 0.3, 2.65), matrix: composeMatrix(three, fpX, 1.66, fpZ) }
  );
  brassParts.push({
    geometry: new three.BoxGeometry(0.14, 1.12, 1.86),
    matrix: composeMatrix(three, fpX + 0.24, 2.42, fpZ),
  });
  ironParts.push(
    { geometry: new three.BoxGeometry(0.42, 1.35, 1.68), matrix: composeMatrix(three, fpX + 0.16, 0.75, fpZ) },
    { geometry: new three.BoxGeometry(0.44, 0.05, 1.14), matrix: composeMatrix(three, fpX - 0.04, 0.18, fpZ) }
  );
  for (let gb = -2; gb <= 2; gb += 1) {
    ironParts.push({
      geometry: new three.CylinderGeometry(0.018, 0.018, 0.46, 6),
      matrix: composeMatrix(three, fpX - 0.04, 0.21, fpZ + gb * 0.22, 0, 0, Math.PI * 0.5),
    });
  }
  walnutParts.push(
    { geometry: new three.CylinderGeometry(0.085, 0.095, 0.96, 8), matrix: composeMatrix(three, fpX - 0.05, 0.26, fpZ, 0.16, Math.PI * 0.5) },
    { geometry: new three.CylinderGeometry(0.072, 0.082, 0.86, 8), matrix: composeMatrix(three, fpX - 0.09, 0.33, fpZ + 0.12, -0.22, Math.PI * 0.5) },
    { geometry: new three.CylinderGeometry(0.068, 0.078, 0.78, 8), matrix: composeMatrix(three, fpX - 0.02, 0.32, fpZ - 0.14, 0.34, Math.PI * 0.5) }
  );

  const fireUniforms = { uTime: { value: 0 } };

  // Pulsing Glowing Coal/Ember Bed under the charred logs
  const emberBedGeo = new three.PlaneGeometry(1.14, 0.42, 1, 1);
  const emberBedMat = new three.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: three.AdditiveBlending,
    side: three.DoubleSide,
    uniforms: fireUniforms,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      void main() {
        vec2 c = vUv - 0.5;
        float oval = smoothstep(0.52, 0.12, length(vec2(c.x * 0.95, c.y * 1.1)));
        float coals = noise(vUv * 12.0 + vec2(uTime * 0.4, -uTime * 0.25));
        float pulse = 0.72 + 0.28 * sin(uTime * 3.8 + coals * 6.2);
        vec3 col = mix(vec3(0.62, 0.09, 0.01), vec3(1.0, 0.48, 0.08), coals * pulse);
        gl_FragColor = vec4(col * oval * pulse * 1.35, oval * 0.92);
      }
    `,
  });
  const emberBedMesh = new three.Mesh(emberBedGeo, emberBedMat);
  emberBedMesh.rotation.set(-Math.PI * 0.46, 0, Math.PI * 0.5);
  emberBedMesh.position.set(fpX - 0.06, 0.21, fpZ);
  emberBedMesh.renderOrder = 2;
  emberBedMesh.frustumCulled = false;
  fireplaceAnchor.add(emberBedMesh);

  // 3 Overlapping Depth-Sorted Translucent Flame Tongues merged into 1 single ShaderMaterial draw call
  const buildLayeredFlameGeo = (): THREE.BufferGeometry => {
    const layers: readonly { w: number; h: number; xOff: number; zOff: number; yaw: number; layerId: number }[] = [
      { w: 1.18, h: 0.96, xOff: 0.03, zOff: 0.0, yaw: -Math.PI * 0.5, layerId: 0.0 },
      { w: 0.98, h: 0.86, xOff: -0.02, zOff: 0.04, yaw: -Math.PI * 0.5 + 0.22, layerId: 1.0 },
      { w: 0.78, h: 0.74, xOff: -0.05, zOff: -0.03, yaw: -Math.PI * 0.5 - 0.18, layerId: 2.0 },
    ];
    const parts: MergeGeometryPart[] = [];
    const layerIds: number[] = [];
    for (const l of layers) {
      const p = new three.PlaneGeometry(l.w, l.h, 8, 12);
      p.translate(0, l.h * 0.5, 0);
      const count = (p.index ? p.index.count : p.getAttribute('position').count);
      for (let i = 0; i < count; i += 1) {
        layerIds.push(l.layerId);
      }
      parts.push({
        geometry: p,
        matrix: composeMatrix(three, l.xOff, 0.0, l.zOff, l.yaw),
      });
    }
    const merged = mergeStaticGeometries(three, parts);
    merged.setAttribute('aLayer', new three.Float32BufferAttribute(new Float32Array(layerIds), 1));
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    return merged;
  };
  const fireGeo = buildLayeredFlameGeo();
  const fireMat = new three.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: three.AdditiveBlending,
    side: three.DoubleSide,
    uniforms: fireUniforms,
    vertexShader: `
      attribute float aLayer;
      varying vec2 vUv;
      varying float vLayer;
      uniform float uTime;
      void main() {
        vUv = uv;
        vLayer = aLayer;
        vec3 p = position;
        float h = clamp(uv.y, 0.0, 1.0);
        float sway = sin(uTime * (5.2 + aLayer * 1.4) + p.z * 7.5 + h * 4.5) * 0.065 * h * h;
        p.x += sway * 0.65;
        p.z += cos(uTime * 4.3 + h * 5.0 + aLayer * 2.1) * 0.045 * h;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying float vLayer;
      uniform float uTime;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      float fbm(vec2 p) {
        return noise(p) * 0.62 + noise(p * 2.1 + 3.7) * 0.28 + noise(p * 4.3 + 7.1) * 0.1;
      }
      void main() {
        vec2 p = vUv;
        float speed = 3.2 + vLayer * 0.75;
        float sway = sin(uTime * (4.6 + vLayer * 0.9) + p.y * 6.8 + vLayer) * 0.075 * p.y;
        float turb = fbm(vec2((p.x + sway) * 5.2 + vLayer * 2.3, p.y * 4.2 - uTime * speed));
        float tongues = sin((p.x - 0.5) * 14.0 + uTime * 2.2 + vLayer) * 0.06 * (1.0 - p.y);
        float centerDist = abs(p.x - 0.5 + sway + tongues);
        float widthMask = smoothstep(0.48 - p.y * 0.24, 0.03, centerDist);
        float baseFade = smoothstep(0.0, 0.14, p.y) * smoothstep(1.0, 0.28, p.y);
        float shape = widthMask * baseFade * (0.68 + turb * 0.78);
        float alpha = clamp(smoothstep(0.22, 0.78, shape), 0.0, 1.0);
        vec3 outerCol = vec3(0.851, 0.220, 0.118); // #d9381e crimson-amber
        vec3 midCol = vec3(1.0, 0.482, 0.110);     // #ff7b1c saffron-orange
        vec3 coreCol = vec3(1.0, 0.953, 0.769);    // #fff3c4 incandescent white-gold
        vec3 layerCol = vLayer < 0.5
          ? mix(outerCol, midCol, smoothstep(0.35, 0.85, alpha))
          : vLayer < 1.5
            ? mix(midCol, coreCol, smoothstep(0.45, 0.92, alpha) * 0.55)
            : mix(midCol, coreCol, smoothstep(0.25, 0.75, alpha));
        gl_FragColor = vec4(layerCol * (vLayer > 1.5 ? 1.28 : 1.08), alpha * (0.68 + vLayer * 0.1));
      }
    `,
  });
  const fireMesh = new three.Mesh(fireGeo, fireMat);
  fireMesh.position.set(fpX - 0.08, 0.24, fpZ);
  fireMesh.renderOrder = 3;
  fireMesh.frustumCulled = false;
  fireplaceAnchor.add(fireMesh);

  // Subtle Rising Glowing Micro-Ember Sparks inside firebox
  const sparkCount = 26;
  const sparkPos = new Float32Array(sparkCount * 3);
  const sparkPhase = new Float32Array(sparkCount);
  for (let si = 0; si < sparkCount; si += 1) {
    sparkPos[si * 3] = ((si * 17) % 100) / 100 * 0.18 - 0.09;
    sparkPos[si * 3 + 1] = 0;
    sparkPos[si * 3 + 2] = (((si * 37) % 100) / 100 - 0.5) * 0.82;
    sparkPhase[si] = si / sparkCount;
  }
  const sparksGeo = new three.BufferGeometry();
  sparksGeo.setAttribute('position', new three.BufferAttribute(sparkPos, 3));
  sparksGeo.setAttribute('aPhase', new three.BufferAttribute(sparkPhase, 1));
  const sparksMat = new three.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: three.AdditiveBlending,
    uniforms: fireUniforms,
    vertexShader: `
      attribute float aPhase;
      varying float vLife;
      uniform float uTime;
      void main() {
        float life = fract(aPhase + uTime * (0.36 + aPhase * 0.22));
        vLife = life;
        vec3 p = position;
        p.y += life * 0.88;
        p.x += sin(uTime * 3.1 + aPhase * 18.0) * 0.04;
        p.z += cos(uTime * 2.6 + aPhase * 14.0) * 0.05;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(24.0 / max(1.0, -mv.z), 2.5, 6.0) * (1.0 - life * 0.55);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying float vLife;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float glow = smoothstep(0.5, 0.05, d);
        float fade = smoothstep(0.0, 0.14, vLife) * smoothstep(1.0, 0.55, vLife);
        gl_FragColor = vec4(1.0, 0.68, 0.22, glow * fade * 0.9);
      }
    `,
  });
  const sparksPoints = new three.Points(sparksGeo, sparksMat);
  sparksPoints.position.set(fpX - 0.07, 0.28, fpZ);
  sparksPoints.renderOrder = 3;
  sparksPoints.frustumCulled = false;
  fireplaceAnchor.add(sparksPoints);

  obstacleColliderParts.push({
    geometry: new three.BoxGeometry(1.15, 2.4, 2.9),
    matrix: composeMatrix(three, fpX - 0.1, 1.2, fpZ),
  });

  // 7B. Right Lounge (x = 3.2..4.95, z = -8.0..-12.2): Curved Crescent Chesterfield Sofa + Chairs + Oval Table + Lamp
  for (let seg = -3; seg <= 3; seg += 1) {
    const u = seg / 3;
    const segZ = -10.0 + u * 1.05;
    const curveX = 4.65 - u * u * 0.18;
    const segYaw = u * 0.22;
    walnutParts.push({
      geometry: new three.CylinderGeometry(0.24, 0.24, 0.1, 12),
      matrix: composeMatrix(three, curveX, 0.16, segZ, segYaw, 0, 0, 1.8, 1, 1.0),
    });
    leatherParts.push(
      { geometry: new three.BoxGeometry(0.84, 0.18, 0.36), matrix: composeMatrix(three, curveX - 0.04, 0.31, segZ, segYaw) },
      { geometry: new three.CylinderGeometry(0.095, 0.095, 0.36, 10), matrix: composeMatrix(three, curveX - 0.46, 0.31, segZ, segYaw, Math.PI * 0.5) },
      { geometry: new three.BoxGeometry(0.22, 0.56, 0.38), matrix: composeMatrix(three, curveX + 0.32, 0.58, segZ, segYaw, 0, 0, -0.06) },
      { geometry: new three.CylinderGeometry(0.125, 0.125, 0.39, 10), matrix: composeMatrix(three, curveX + 0.35, 0.86, segZ, segYaw, Math.PI * 0.5, 0) }
    );
  }
  emeraldParts.push(
    { geometry: new three.CylinderGeometry(0.11, 0.11, 0.34, 12), matrix: composeMatrix(three, 4.58, 0.5, -10.85, -0.25, Math.PI * 0.42, -0.18) },
    { geometry: new three.CylinderGeometry(0.11, 0.11, 0.34, 12), matrix: composeMatrix(three, 4.58, 0.5, -9.15, 0.25, Math.PI * 0.42, -0.18) }
  );
  for (const az of [-11.22, -8.78]) {
    leatherParts.push(
      { geometry: new three.BoxGeometry(0.88, 0.36, 0.2), matrix: composeMatrix(three, 4.62, 0.39, az) },
      { geometry: new three.CylinderGeometry(0.13, 0.13, 0.9, 12), matrix: composeMatrix(three, 4.62, 0.62, az, 0, 0, Math.PI * 0.5) }
    );
  }
  contactShadows.push({ x: 4.65, y: 0.021, z: -10.0, w: 1.45, d: 3.1, rotY: 0, isRect: 1, opacity: 0.48 });
  obstacleColliderParts.push({ geometry: new three.BoxGeometry(1.15, 1.4, 2.8), matrix: composeMatrix(three, 4.65, 0.7, -10.0) });

  for (const ac of [
    { x: 3.35, z: -11.95, rotY: 0.52 },
    { x: 3.35, z: -8.05, rotY: 2.58 },
  ]) {
    const sc = Math.sin(ac.rotY);
    const cc = Math.cos(ac.rotY);
    walnutParts.push({ geometry: new three.CylinderGeometry(0.46, 0.42, 0.12, 16), matrix: composeMatrix(three, ac.x, 0.16, ac.z, ac.rotY) });
    leatherParts.push(
      { geometry: new three.CylinderGeometry(0.38, 0.36, 0.18, 16), matrix: composeMatrix(three, ac.x, 0.31, ac.z, ac.rotY) },
      { geometry: new three.CylinderGeometry(0.42, 0.38, 0.56, 16, 1, false, Math.PI * 0.55, Math.PI * 0.9), matrix: composeMatrix(three, ac.x, 0.57, ac.z, ac.rotY) },
      { geometry: new three.CylinderGeometry(0.08, 0.08, 0.72, 10), matrix: composeMatrix(three, ac.x - cc * 0.34, 0.44, ac.z + sc * 0.34, ac.rotY, Math.PI * 0.5) },
      { geometry: new three.CylinderGeometry(0.08, 0.08, 0.72, 10), matrix: composeMatrix(three, ac.x + cc * 0.34, 0.44, ac.z - sc * 0.34, ac.rotY, Math.PI * 0.5) }
    );
    contactShadows.push({ x: ac.x, y: 0.021, z: ac.z, w: 1.24, d: 1.24, rotY: ac.rotY, isRect: 0, opacity: 0.45 });
    obstacleColliderParts.push({ geometry: new three.BoxGeometry(1.0, 1.3, 1.0), matrix: composeMatrix(three, ac.x, 0.65, ac.z, ac.rotY) });
  }

  // Oval Marble & Fluted Brass Coffee Table (East Lounge)
  carraraParts.push({ geometry: new three.CylinderGeometry(0.88, 0.88, 0.055, 24), matrix: composeMatrix(three, 3.25, 0.44, -10.0, 0, 0, 0, 0.54, 1, 1.04) });
  brassParts.push(
    { geometry: new three.CylinderGeometry(0.91, 0.91, 0.036, 24), matrix: composeMatrix(three, 3.25, 0.4, -10.0, 0, 0, 0, 0.54, 1, 1.04) },
    { geometry: new three.CylinderGeometry(0.11, 0.17, 0.36, 14), matrix: composeMatrix(three, 3.25, 0.2, -10.42) },
    { geometry: new three.CylinderGeometry(0.11, 0.17, 0.36, 14), matrix: composeMatrix(three, 3.25, 0.2, -9.58) }
  );
  contactShadows.push({ x: 3.25, y: 0.021, z: -10.0, w: 1.26, d: 2.15, rotY: 0, isRect: 0, opacity: 0.4 });
  obstacleColliderParts.push({ geometry: new three.BoxGeometry(1.02, 1.0, 1.95), matrix: composeMatrix(three, 3.25, 0.5, -10.0) });

  walnutParts.push(
    { geometry: new three.CylinderGeometry(0.32, 0.32, 0.05, 16), matrix: composeMatrix(three, 4.65, 0.64, -12.05) },
    { geometry: new three.CylinderGeometry(0.05, 0.14, 0.62, 10), matrix: composeMatrix(three, 4.65, 0.31, -12.05) }
  );
  brassParts.push({ geometry: new three.CylinderGeometry(0.045, 0.1, 0.26, 10), matrix: composeMatrix(three, 4.65, 0.78, -12.05) });
  coveParts.push({ geometry: new three.CylinderGeometry(0.14, 0.24, 0.28, 12), matrix: composeMatrix(three, 4.65, 1.02, -12.05) });
  contactShadows.push({ x: 4.65, y: 0.021, z: -12.05, w: 0.92, d: 0.92, rotY: 0, isRect: 0, opacity: 0.4 });

  // 7C. Symmetrical Curved Left Lounge (x = -3.2..-4.95, z = -8.0..-12.2): Crescent Velvet Rose Sofa + Wingbacks + Oval Table
  for (let seg = -2; seg <= 2; seg += 1) {
    const u = seg / 2;
    const segZ = -10.0 + u * 0.85;
    const curveX = -4.65 + u * u * 0.16;
    const segYaw = -u * 0.22;
    walnutParts.push({
      geometry: new three.CylinderGeometry(0.22, 0.22, 0.1, 12),
      matrix: composeMatrix(three, curveX, 0.16, segZ, segYaw, 0, 0, 1.75, 1, 1.0),
    });
    roseParts.push(
      { geometry: new three.BoxGeometry(0.78, 0.18, 0.4), matrix: composeMatrix(three, curveX + 0.05, 0.31, segZ, segYaw) },
      { geometry: new three.CylinderGeometry(0.095, 0.095, 0.4, 10), matrix: composeMatrix(three, curveX + 0.44, 0.31, segZ, segYaw, Math.PI * 0.5) },
      { geometry: new three.BoxGeometry(0.22, 0.58, 0.42), matrix: composeMatrix(three, curveX - 0.31, 0.58, segZ, segYaw, 0, 0, 0.06) },
      { geometry: new three.CylinderGeometry(0.125, 0.125, 0.42, 10), matrix: composeMatrix(three, curveX - 0.34, 0.86, segZ, segYaw, Math.PI * 0.5) }
    );
  }
  for (const az of [-11.02, -8.98]) {
    roseParts.push(
      { geometry: new three.BoxGeometry(0.84, 0.36, 0.2), matrix: composeMatrix(three, -4.62, 0.4, az) },
      { geometry: new three.CylinderGeometry(0.13, 0.13, 0.86, 12), matrix: composeMatrix(three, -4.62, 0.62, az, 0, 0, Math.PI * 0.5) }
    );
  }
  contactShadows.push({ x: -4.65, y: 0.021, z: -10.0, w: 1.4, d: 2.6, rotY: 0, isRect: 1, opacity: 0.46 });
  obstacleColliderParts.push({ geometry: new three.BoxGeometry(1.12, 1.4, 2.4), matrix: composeMatrix(three, -4.65, 0.7, -10.0) });

  for (const lc of [
    { x: -3.35, z: -11.95, rotY: -0.52 },
    { x: -3.35, z: -8.05, rotY: -2.58 },
  ]) {
    const sc = Math.sin(lc.rotY);
    const cc = Math.cos(lc.rotY);
    walnutParts.push({ geometry: new three.CylinderGeometry(0.46, 0.42, 0.12, 16), matrix: composeMatrix(three, lc.x, 0.16, lc.z, lc.rotY) });
    emeraldParts.push(
      { geometry: new three.CylinderGeometry(0.38, 0.36, 0.18, 16), matrix: composeMatrix(three, lc.x, 0.31, lc.z, lc.rotY) },
      { geometry: new three.CylinderGeometry(0.42, 0.38, 0.58, 16, 1, false, Math.PI * 0.55, Math.PI * 0.9), matrix: composeMatrix(three, lc.x, 0.58, lc.z, lc.rotY) },
      { geometry: new three.CylinderGeometry(0.08, 0.08, 0.72, 10), matrix: composeMatrix(three, lc.x - cc * 0.34, 0.44, lc.z + sc * 0.34, lc.rotY, Math.PI * 0.5) },
      { geometry: new three.CylinderGeometry(0.08, 0.08, 0.72, 10), matrix: composeMatrix(three, lc.x + cc * 0.34, 0.44, lc.z - sc * 0.34, lc.rotY, Math.PI * 0.5) }
    );
    contactShadows.push({ x: lc.x, y: 0.021, z: lc.z, w: 1.24, d: 1.24, rotY: lc.rotY, isRect: 0, opacity: 0.45 });
    obstacleColliderParts.push({ geometry: new three.BoxGeometry(1.0, 1.3, 1.0), matrix: composeMatrix(three, lc.x, 0.65, lc.z, lc.rotY) });
  }

  carraraParts.push({ geometry: new three.CylinderGeometry(0.88, 0.88, 0.055, 24), matrix: composeMatrix(three, -3.25, 0.44, -10.0, 0, 0, 0, 0.54, 1, 1.04) });
  brassParts.push(
    { geometry: new three.CylinderGeometry(0.91, 0.91, 0.036, 24), matrix: composeMatrix(three, -3.25, 0.4, -10.0, 0, 0, 0, 0.54, 1, 1.04) },
    { geometry: new three.CylinderGeometry(0.11, 0.17, 0.36, 14), matrix: composeMatrix(three, -3.25, 0.2, -10.42) },
    { geometry: new three.CylinderGeometry(0.11, 0.17, 0.36, 14), matrix: composeMatrix(three, -3.25, 0.2, -9.58) }
  );
  contactShadows.push({ x: -3.25, y: 0.021, z: -10.0, w: 1.26, d: 2.15, rotY: 0, isRect: 0, opacity: 0.4 });
  obstacleColliderParts.push({ geometry: new three.BoxGeometry(1.02, 1.0, 1.95), matrix: composeMatrix(three, -3.25, 0.5, -10.0) });

  walnutParts.push(
    { geometry: new three.CylinderGeometry(0.32, 0.32, 0.05, 12), matrix: composeMatrix(three, -4.65, 0.64, -12.05) },
    { geometry: new three.CylinderGeometry(0.05, 0.14, 0.62, 8), matrix: composeMatrix(three, -4.65, 0.31, -12.05) }
  );
  brassParts.push(
    { geometry: new three.CylinderGeometry(0.08, 0.13, 0.32, 10), matrix: composeMatrix(three, -4.65, 0.82, -11.85) },
    { geometry: new three.CylinderGeometry(0.045, 0.1, 0.24, 10), matrix: composeMatrix(three, -4.65, 0.78, -12.25) }
  );
  coveParts.push({
    geometry: new three.CylinderGeometry(0.14, 0.24, 0.26, 12),
    matrix: composeMatrix(three, -4.65, 1.0, -12.25),
  });
  contactShadows.push({ x: -4.65, y: 0.021, z: -12.05, w: 0.92, d: 0.92, rotY: 0, isRect: 0, opacity: 0.4 });

  // 7D. Ornate Inlaid Rear Corner Console Tables with Golden Floral Vases (x = +-6.8, z = -16.28)
  for (const cx of [-6.8, 6.8]) {
    walnutParts.push(
      { geometry: new three.BoxGeometry(1.55, 0.07, 0.52), matrix: composeMatrix(three, cx, 0.82, -16.28) },
      { geometry: new three.BoxGeometry(0.06, 0.8, 0.06), matrix: composeMatrix(three, cx - 0.68, 0.4, -16.46) },
      { geometry: new three.BoxGeometry(0.06, 0.8, 0.06), matrix: composeMatrix(three, cx + 0.68, 0.4, -16.46) },
      { geometry: new three.BoxGeometry(0.06, 0.8, 0.06), matrix: composeMatrix(three, cx - 0.68, 0.4, -16.1) },
      { geometry: new three.BoxGeometry(0.06, 0.8, 0.06), matrix: composeMatrix(three, cx + 0.68, 0.4, -16.1) }
    );
    brassParts.push(
      { geometry: new three.CylinderGeometry(0.09, 0.13, 0.34, 10), matrix: composeMatrix(three, cx, 1.02, -16.28) },
      { geometry: new three.TorusGeometry(0.09, 0.02, 6, 12), matrix: composeMatrix(three, cx, 1.19, -16.28, 0, Math.PI * 0.5) }
    );
    roseParts.push({
      geometry: new three.SphereGeometry(0.14, 8, 6),
      matrix: composeMatrix(three, cx, 1.24, -16.28),
    });
    contactShadows.push({ x: cx, y: 0.009, z: -16.28, w: 1.75, d: 0.74, rotY: 0, isRect: 1, opacity: 0.42 });
    obstacleColliderParts.push({ geometry: new three.BoxGeometry(1.65, 1.3, 0.68), matrix: composeMatrix(three, cx, 0.65, -16.28) });
  }

  // 8. All 9 Flush Arched Door Surrounds (1 InstancedMesh) + Brass Crest Medallions
  const flushDoorArchShape = new three.Shape();
  flushDoorArchShape.moveTo(-1.12, 0);
  flushDoorArchShape.lineTo(1.12, 0);
  flushDoorArchShape.lineTo(1.12, 3.12);
  flushDoorArchShape.lineTo(-1.12, 3.12);
  flushDoorArchShape.closePath();
  flushDoorArchShape.holes.push(createArchPath(three, 0.78, 1.92, 2.92, 0));

  const doorSurroundGeo = new three.ExtrudeGeometry(flushDoorArchShape, {
    depth: 0.3,
    bevelEnabled: false,
    curveSegments: 8,
  });
  const doorSurroundInstanced = new three.InstancedMesh(
    doorSurroundGeo,
    materials.ivoryMolding,
    HALL_DOOR_PLACEMENTS.length
  );
  doorSurroundInstanced.frustumCulled = false;

  HALL_DOOR_PLACEMENTS.forEach((door, slotIndex) => {
    const s = door.scale;
    const sinD = Math.sin(door.rotY);
    const cosD = Math.cos(door.rotY);

    if (door.yBase > 0.01 && door.yBase < 1.0) {
      carraraParts.push({
        geometry: new three.BoxGeometry(2.85 * s, door.yBase + 0.04, 0.9 * s),
        matrix: composeMatrix(three, door.x + sinD * (0.28 * s), door.yBase * 0.5, door.z + cosD * (0.28 * s), door.rotY),
      });
    }

    doorSurroundInstanced.setMatrixAt(
      slotIndex,
      composeMatrix(three, door.x - sinD * (0.06 * s), door.yBase, door.z - cosD * (0.06 * s), door.rotY, 0, 0, s, s, s)
    );

    brassParts.push(
      {
        geometry: new three.TorusGeometry(0.84, 0.045, 6, 12, Math.PI),
        matrix: composeMatrix(three, door.x + sinD * (0.26 * s), door.yBase + 1.96 * s, door.z + cosD * (0.26 * s), door.rotY, 0, 0, s, s, s),
      },
      {
        geometry: new three.BoxGeometry(2.36, 0.11, 0.38),
        matrix: composeMatrix(three, door.x + sinD * (0.1 * s), door.yBase + 3.06 * s, door.z + cosD * (0.1 * s), door.rotY, 0, 0, s, s, s),
      },
      // Ornate 3D brushed-gold nameplate backing frame centered cleanly above architrave
      {
        geometry: new three.BoxGeometry(1.74, 0.46, 0.05),
        matrix: composeMatrix(three, door.x + sinD * (0.275 * s), door.yBase + 3.33 * s, door.z + cosD * (0.275 * s), door.rotY, 0, 0, s, s, s),
      }
    );
  });
  doorSurroundInstanced.instanceMatrix.needsUpdate = true;
  doorSurroundInstanced.frustumCulled = false;
  group.add(doorSurroundInstanced);

  // 9. Build Real-Time Analog Wall Clocks + 8 Hall Golden Photo Frames + 9 Closed Door Backings (Rooms Lazy!)
  const roomsHandle: MansionHallDecorHandle = buildHallClocksAndFrames(
    three,
    materials,
    pbrLib,
    HALL_DOOR_PLACEMENTS,
    maxAniso
  );
  group.add(roomsHandle.group);

  sofaLoungeAnchor.position.set(3.85, 0, -10.0);
  chandelierAnchor.position.set(0, 7.25, -6.4);

  // Merge batched Hall Geometries
  const wallMesh = new three.Mesh(mergeStaticGeometries(three, wallParts), materials.creamMarbleWall);
  const ceilingMesh = new three.Mesh(mergeStaticGeometries(three, ceilingParts), materials.suiteCeilingMat);
  const wainscotPanelMesh = new three.Mesh(mergeStaticGeometries(three, wainscotPanelParts), materials.wainscotSilkIvory);
  const moldingMesh = new three.Mesh(mergeStaticGeometries(three, moldingParts), materials.ivoryMolding);
  const carraraMesh = new three.Mesh(mergeStaticGeometries(three, carraraParts), materials.carraraMarble);
  const stairMarbleMesh = new three.Mesh(mergeStaticGeometries(three, stairMarbleParts), materials.brightStairMarble);
  const glassRailMesh = new three.Mesh(mergeStaticGeometries(three, glassPanelParts), materials.temperedGlassRailingMat);
  glassRailMesh.renderOrder = 2;
  const mirrorBrassMesh = new three.Mesh(mergeStaticGeometries(three, mirrorBrassParts), materials.mirrorGoldBrass);
  const coveMesh = new three.Mesh(mergeStaticGeometries(three, coveParts), materials.coveLightEmissive);
  const walnutMesh = new three.Mesh(mergeStaticGeometries(three, walnutParts), materials.carvedWalnut);
  const leatherMesh = new three.Mesh(mergeStaticGeometries(three, leatherParts), materials.tuftedLeather);
  const brassMesh = new three.Mesh(mergeStaticGeometries(three, brassParts), materials.brushedBrass);
  const roseMesh = new three.Mesh(mergeStaticGeometries(three, roseParts), materials.velvetRose);
  const emeraldMesh = new three.Mesh(mergeStaticGeometries(three, emeraldParts), materials.velvetEmerald);
  const palmMesh = new three.Mesh(mergeStaticGeometries(three, palmParts), materials.palmFoliageMat);
  const ironMesh = new three.Mesh(mergeStaticGeometries(three, ironParts), materials.wroughtIron);

  for (const m of [
    wallMesh,
    ceilingMesh,
    wainscotPanelMesh,
    moldingMesh,
    carraraMesh,
    stairMarbleMesh,
    mirrorBrassMesh,
    coveMesh,
    walnutMesh,
    leatherMesh,
    brassMesh,
    roseMesh,
    emeraldMesh,
    palmMesh,
    ironMesh,
    glassRailMesh,
  ]) {
    m.frustumCulled = false;
    m.receiveShadow = true;
    group.add(m);
  }

  const contactShadowGeo = createBatchedContactShadowsGeo(three, contactShadows);
  const contactShadowMesh = new three.Mesh(contactShadowGeo, materials.contactShadowMat);
  contactShadowMesh.frustumCulled = false;
  contactShadowMesh.renderOrder = 1;

  // Articulated Royal Brushed-Gold main entrance double gate (`materials.royalGoldGateMat`) closing vestibule outer face (z = +3.28m)
  const exitLeafLeftGeo = createCarvedDoorLeafGeometry(three, 1.98, 6.85, 0.14, 'left');
  exitLeafLeftGeo.translate(0.99, 3.425, 0);
  const exitLeafRightGeo = createCarvedDoorLeafGeometry(three, 1.98, 6.85, 0.14, 'right');
  exitLeafRightGeo.translate(-0.99, 3.425, 0);
  const exitLeftDoor = new three.Mesh(exitLeafLeftGeo, materials.royalGoldGateMat);
  const exitRightDoor = new three.Mesh(exitLeafRightGeo, materials.royalGoldGateMat);
  exitLeftDoor.position.set(-1.98, 0, 3.28);
  exitRightDoor.position.set(1.98, 0, 3.28);
  exitLeftDoor.frustumCulled = false;
  exitRightDoor.frustumCulled = false;
  const exitBackdropGroup = new three.Group();
  exitBackdropGroup.add(exitLeftDoor, exitRightDoor);
  exitBackdropGroup.visible = false;
  group.add(contactShadowMesh, exitBackdropGroup);

  // Off-graph merged colliders
  const physicsDummyMat = new three.MeshBasicMaterial();
  const walkableColliderMesh = new three.Mesh(mergeStaticGeometries(three, walkableColliderParts), physicsDummyMat);
  walkableColliderMesh.position.y = floorOffsetY;
  walkableColliderMesh.updateMatrixWorld(true);

  const obstacleColliderMesh = new three.Mesh(mergeStaticGeometries(three, obstacleColliderParts), physicsDummyMat);
  obstacleColliderMesh.position.y = floorOffsetY;
  obstacleColliderMesh.updateMatrixWorld(true);

  // 10. Glare-Free Diffuse-First Golden Chandelier & Bright Ceiling-Bounce Hemisphere Lighting
  const hallHemi = new three.HemisphereLight(0xfffdf8, 0xf2eadc, 1.32);
  const frontChandelierLight = new three.PointLight(0xffdf9e, 86, 38, 2.0);
  frontChandelierLight.position.set(0, 6.85, -6.2);
  frontChandelierLight.castShadow = false;
  const centralChandelierSpot = new three.SpotLight(0xffdf9e, 38, 26, Math.PI * 0.48, 0.82, 2.0);
  centralChandelierSpot.position.set(0, 7.1, -6.4);
  centralChandelierSpot.target.position.set(0, 0, -6.4);
  centralChandelierSpot.castShadow = false;
  const hallShadowSize = options?.shadowMapSize ?? 1024;
  centralChandelierSpot.shadow.mapSize.set(hallShadowSize, hallShadowSize);
  centralChandelierSpot.shadow.bias = -0.0006;
  const backHallLight = new three.PointLight(0xffdf9e, 80, 36, 2.0);
  backHallLight.position.set(0, 6.85, -13.4);
  backHallLight.castShadow = false;
  const fireplacePointLight = new three.PointLight(0xffb56b, 22, 14, 2.0);
  fireplacePointLight.position.set(fpX - 0.85, 1.25, fpZ);
  fireplacePointLight.castShadow = false;
  let isMobileLighting = initW <= 768;
  const syncViewportLighting = (w: number) => {
    isMobileLighting = w <= 768;
    const scale = isMobileLighting ? 0.65 : 1.0;
    hallHemi.intensity = isMobileLighting ? 1.22 : 1.32;
    frontChandelierLight.intensity = 72 * scale;
    centralChandelierSpot.intensity = 30 * scale;
    backHallLight.intensity = 68 * scale;
  };
  syncViewportLighting(initW);
  interiorLightsGroup.add(
    hallHemi,
    frontChandelierLight,
    centralChandelierSpot,
    centralChandelierSpot.target,
    backHallLight,
    fireplacePointLight,
    roomsHandle.clockLightsGroup
  );

  // 11. Articulated Carved Beveled Light Brushed Silver Shutters & Satin Platinum Hardware across all 9 flush arched doors
  const shutterGeo = createCarvedDoorLeafGeometry(three, 0.76, 2.84, 0.12);
  const shutterInstanced = new three.InstancedMesh(
    shutterGeo,
    materials.mahoganyDoorMat,
    HALL_DOOR_PLACEMENTS.length * 2
  );
  shutterInstanced.frustumCulled = false;

  const knobGeo = createDoorHardwareGeometry(three);
  const knobInstanced = new three.InstancedMesh(
    knobGeo,
    materials.mirrorSilverHardware,
    HALL_DOOR_PLACEMENTS.length * 2
  );
  knobInstanced.frustumCulled = false;

  // Decorative center meeting-stile astragal attached strictly onto LEFT door leaves (swings 100% clear when open!)
  const astragalGeo = new three.BoxGeometry(0.045, 2.84, 0.145);
  const astragalInstanced = new three.InstancedMesh(
    astragalGeo,
    materials.mirrorSilverHardware,
    HALL_DOOR_PLACEMENTS.length
  );
  astragalInstanced.frustumCulled = false;
  group.add(shutterInstanced, knobInstanced, astragalInstanced);

  const shutterDummy = new three.Object3D();
  const knobDummy = new three.Object3D();
  const astragalDummy = new three.Object3D();
  const doorOpenState = new Array<number>(HALL_DOOR_PLACEMENTS.length).fill(0);
  const activeDoorBlockers = new Map<string, boolean>();
  let activeFocusedActId: string | null = null;

  function applyDoorShutters(slotIndex: number, openProgress: number): void {
    const door = HALL_DOOR_PLACEMENTS[slotIndex]!;
    const s = door.scale;
    const swingAngle = openProgress * 1.68;
    const cosD = Math.cos(door.rotY);
    const sinD = Math.sin(door.rotY);
    const hingeOffset = 0.77 * s;

    for (const leafIdx of [0, 1] as const) {
      const isLeft = leafIdx === 0;
      const hx = door.x + sinD * (0.12 * s) + cosD * (isLeft ? -hingeOffset : hingeOffset);
      const hz = door.z + cosD * (0.12 * s) - sinD * (isLeft ? -hingeOffset : hingeOffset);
      const leafYaw = door.rotY + (isLeft ? swingAngle : -swingAngle);
      const localMidX = (isLeft ? 0.38 : -0.38) * s;

      const cosL = Math.cos(leafYaw);
      const sinL = Math.sin(leafYaw);

      shutterDummy.position.set(
        hx + cosL * localMidX,
        door.yBase + 1.42 * s,
        hz - sinL * localMidX
      );
      shutterDummy.rotation.set(0, leafYaw, 0);
      shutterDummy.scale.setScalar(s);
      shutterDummy.updateMatrix();
      shutterInstanced.setMatrixAt(slotIndex * 2 + leafIdx, shutterDummy.matrix);

      if (isLeft) {
        const edgeLocalX = 0.76 * s;
        astragalDummy.position.set(
          hx + cosL * edgeLocalX,
          door.yBase + 1.42 * s,
          hz - sinL * edgeLocalX
        );
        astragalDummy.rotation.set(0, leafYaw, 0);
        astragalDummy.scale.setScalar(s);
        astragalDummy.updateMatrix();
        astragalInstanced.setMatrixAt(slotIndex, astragalDummy.matrix);
      }

      const knobLocalX = (isLeft ? 0.62 : -0.62) * s;
      knobDummy.position.set(
        hx + cosL * knobLocalX,
        door.yBase + 1.2 * s,
        hz - sinL * knobLocalX
      );
      knobDummy.rotation.set(0, leafYaw, 0);
      knobDummy.scale.set(isLeft ? s : -s, s, s);
      knobDummy.updateMatrix();
      knobInstanced.setMatrixAt(slotIndex * 2 + leafIdx, knobDummy.matrix);
    }
    shutterInstanced.instanceMatrix.needsUpdate = true;
    knobInstanced.instanceMatrix.needsUpdate = true;
    astragalInstanced.instanceMatrix.needsUpdate = true;
  }

  for (let i = 0; i < HALL_DOOR_PLACEMENTS.length; i += 1) {
    applyDoorShutters(i, 0);
    activeDoorBlockers.set(HALL_DOOR_PLACEMENTS[i]!.actId, false);
  }

  // 12. Ornate Urdu + English Calligraphy Nameplate Atlas across all 9 doors (3x3 high-DPI grid = 3072x1024)
  const plaqueAtlasCanvas =
    typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (plaqueAtlasCanvas) {
    plaqueAtlasCanvas.width = 3072;
    plaqueAtlasCanvas.height = 1024;
  }
  const plaqueTexture: THREE.Texture = plaqueAtlasCanvas
    ? (() => {
        const tex = new three.CanvasTexture(plaqueAtlasCanvas);
        tex.colorSpace = three.SRGBColorSpace;
        tex.minFilter = three.LinearMipmapLinearFilter;
        tex.magFilter = three.LinearFilter;
        tex.generateMipmaps = true;
        tex.anisotropy = maxAniso;
        return tex;
      })()
    : new three.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, three.RGBAFormat);
  plaqueTexture.needsUpdate = true;

  const focusWeights = new Array<number>(HALL_DOOR_PLACEMENTS.length).fill(1);
  const plaqueUniforms = {
    uAtlas: { value: plaqueTexture },
    uTime: { value: 0 },
    uHasAtlas: { value: 0 },
    uFocusWeights: { value: focusWeights },
  };
  const plaqueGeo = createPlaquesGeo(three, HALL_DOOR_PLACEMENTS);
  const plaqueMat = new three.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: plaqueUniforms,
    vertexShader: `
      attribute float aSlot;
      varying vec2 vUv;
      varying float vSlot;
      void main() {
        vUv = uv;
        vSlot = aSlot;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying float vSlot;
      uniform sampler2D uAtlas;
      uniform float uTime;
      uniform float uHasAtlas;
      uniform float uFocusWeights[9];

      void main() {
        if (uHasAtlas < 0.5) discard;
        vec4 tex = texture2D(uAtlas, vUv);
        if (tex.a < 0.04) discard;
        int idx = int(clamp(floor(vSlot + 0.5), 0.0, 8.0));
        float fw = 1.0;
        if (idx == 0) fw = uFocusWeights[0];
        else if (idx == 1) fw = uFocusWeights[1];
        else if (idx == 2) fw = uFocusWeights[2];
        else if (idx == 3) fw = uFocusWeights[3];
        else if (idx == 4) fw = uFocusWeights[4];
        else if (idx == 5) fw = uFocusWeights[5];
        else if (idx == 6) fw = uFocusWeights[6];
        else if (idx == 7) fw = uFocusWeights[7];
        else if (idx == 8) fw = uFocusWeights[8];

        float sweep = exp(-pow(fract(vUv.x * 3.0) - fract(uTime * 0.18), 2.0) * 14.0) * 0.2;
        vec3 col = (tex.rgb + vec3(1.0, 0.94, 0.74) * sweep) * fw;
        gl_FragColor = vec4(col, tex.a * clamp(fw, 0.65, 1.0));
      }
    `,
  });
  const plaqueMesh = new three.Mesh(plaqueGeo, plaqueMat);
  plaqueMesh.frustumCulled = false;
  group.add(plaqueMesh);

  // Invisible off-graph raycast hit volumes for all 9 flush doors
  const hitGeo = new three.BoxGeometry(2.6, 3.6, 0.9);
  const hitMat = new three.MeshBasicMaterial();
  const doorHitMeshes: THREE.Mesh[] = HALL_DOOR_PLACEMENTS.map((door) => {
    const s = door.scale;
    const sinR = Math.sin(door.rotY);
    const cosR = Math.cos(door.rotY);
    const m = new three.Mesh(hitGeo, hitMat);
    m.position.set(
      door.x + sinR * (0.2 * s),
      floorOffsetY + door.yBase + 1.8 * s,
      door.z + cosR * (0.2 * s)
    );
    m.rotation.set(0, door.rotY, 0);
    m.scale.setScalar(s);
    m.userData.actId = door.actId;
    m.updateMatrixWorld(true);
    return m;
  });

  const anchors: MansionHallDoorSpec[] = computeHallDoorAnchors(floorOffsetY);

  const projTmp = new three.Vector3();

  function syncDoorBlockers(physics: WalkableSurfacePhysics): void {
    for (let i = 0; i < HALL_DOOR_PLACEMENTS.length; i += 1) {
      const actId = HALL_DOOR_PLACEMENTS[i]!.actId;
      const blocker = roomsHandle.getDoorBlockerMesh(actId);
      if (!blocker) continue;
      const shouldBlock = (doorOpenState[i] ?? 0) < 0.78;
      const currentlyInstalled = activeDoorBlockers.get(actId) ?? false;
      if (shouldBlock && !currentlyInstalled) {
        physics.addObstacle(blocker);
        activeDoorBlockers.set(actId, true);
      } else if (!shouldBlock && currentlyInstalled) {
        physics.removeObstacle(blocker);
        activeDoorBlockers.set(actId, false);
      }
    }
  }

  function uninstallDoorBlockers(physics: WalkableSurfacePhysics): void {
    for (const p of HALL_DOOR_PLACEMENTS) {
      const blocker = roomsHandle.getDoorBlockerMesh(p.actId);
      if (blocker && (activeDoorBlockers.get(p.actId) ?? false)) {
        physics.removeObstacle(blocker);
        activeDoorBlockers.set(p.actId, false);
      }
    }
  }

  function setStencilMasked(enabled: boolean): void {
    materials.setInteriorStencilEnabled(enabled);
    roomsHandle.setStencilMasked(enabled);
    const targetMats: THREE.Material[] = [plaqueMat, fireMat, emberBedMat, sparksMat];
    for (const mat of targetMats) {
      if (enabled) {
        mat.stencilWrite = true;
        mat.stencilRef = 1;
        mat.stencilFunc = three.EqualStencilFunc;
        mat.stencilFail = three.KeepStencilOp;
        mat.stencilZFail = three.KeepStencilOp;
        mat.stencilZPass = three.KeepStencilOp;
      } else {
        mat.stencilWrite = false;
        mat.stencilFunc = three.AlwaysStencilFunc;
      }
    }
    const targetOrder = enabled ? 4 : 0;
    group.traverse((obj) => {
      if (obj !== contactShadowMesh) {
        obj.renderOrder = targetOrder;
      } else {
        obj.renderOrder = enabled ? 5 : 1;
      }
    });
  }

  function setDoorOpenProgress(actId: string, progress: number): void {
    const idx = HALL_DOOR_PLACEMENTS.findIndex((p) => p.actId === actId);
    if (idx < 0) return;
    const clamped = Math.max(0, Math.min(1, progress));
    if (clamped !== 0 && clamped !== 1 && Math.abs((doorOpenState[idx] ?? 0) - clamped) < 0.0005) return;
    doorOpenState[idx] = clamped;
    applyDoorShutters(idx, clamped);
    for (let i = 0; i < HALL_DOOR_PLACEMENTS.length; i += 1) {
      const p = HALL_DOOR_PLACEMENTS[i]!;
      focusWeights[i] = activeFocusedActId === null ? 1.0 : p.actId === activeFocusedActId ? 1.25 : 0.65;
    }
  }

  function setDoorBackingVisible(actId: string, visible: boolean): void {
    roomsHandle.setDoorBackingVisible(actId, visible);
  }

  function setFocusedDoor(actId: string | null): void {
    activeFocusedActId = actId;
    for (let i = 0; i < HALL_DOOR_PLACEMENTS.length; i += 1) {
      const p = HALL_DOOR_PLACEMENTS[i]!;
      focusWeights[i] = activeFocusedActId === null ? 1.0 : p.actId === activeFocusedActId ? 1.25 : 0.65;
    }
  }

  function setWingDoorNamesCanvases(entries: readonly WingDoorPlaqueCanvasEntry[]): void {
    if (!plaqueAtlasCanvas) return;
    const ctx2d = plaqueAtlasCanvas.getContext('2d');
    if (!ctx2d) return;

    const cols = 3;
    const rows = 3;
    const slotWidth = plaqueAtlasCanvas.width / cols;
    const slotHeight = plaqueAtlasCanvas.height / rows;
    ctx2d.clearRect(0, 0, plaqueAtlasCanvas.width, plaqueAtlasCanvas.height);

    for (let slot = 0; slot < HALL_DOOR_PLACEMENTS.length; slot += 1) {
      const target = HALL_DOOR_PLACEMENTS[slot]!;
      const match = entries.find((e) => e.actId === target.actId);
      if (match) {
        const col = slot % cols;
        const row = Math.floor(slot / cols);
        ctx2d.drawImage(match.canvas, col * slotWidth, row * slotHeight, slotWidth, slotHeight);
      }
    }
    plaqueTexture.needsUpdate = true;
    plaqueUniforms.uHasAtlas.value = 1;
  }

  function countVisibleWingDoors(camera: THREE.Camera): number {
    camera.updateMatrixWorld();
    let count = 0;
    for (const p of HALL_DOOR_PLACEMENTS) {
      if (p.isUpperFloor) continue;
      projTmp.set(p.x, p.yBase + 1.8, p.z).project(camera);
      if (
        projTmp.z >= -1 &&
        projTmp.z <= 1 &&
        Math.abs(projTmp.x) <= 0.98 &&
        Math.abs(projTmp.y) <= 0.98
      ) {
        count += 1;
      }
    }
    return count;
  }

  const celebrationEffect = createCelebrationBurstEffect(three, [0, 3.25, -2.6]);
  const birthdayMoment = createBirthdayBalloonAndLetter(three);
  const birthdayCamPosTmp = new three.Vector3();
  const birthdayCamFwdTmp = new three.Vector3();
  group.add(celebrationEffect.group, birthdayMoment.group);

  function update(elapsedSec: number, dtSec = 0.016, camera?: THREE.PerspectiveCamera): void {
    fireUniforms.uTime.value = elapsedSec;
    plaqueUniforms.uTime.value = elapsedSec;

    const flicker =
      Math.sin(elapsedSec * 7.2) * 1.45 +
      Math.cos(elapsedSec * 12.6) * 0.85 +
      Math.sin(elapsedSec * 3.1) * 0.95;
    fireplacePointLight.intensity = (isMobileLighting ? 15 : 21) + flicker;

    celebrationEffect.update(dtSec, elapsedSec);
    birthdayMoment.update(dtSec, elapsedSec, camera);
    roomsHandle.update(elapsedSec);
  }

  function setInteriorExitDoorVisible(visible: boolean): void {
    exitBackdropGroup.visible = visible;
  }

  function setExitDoorOpenProgress(progress: number): void {
    const clamped = Math.max(0, Math.min(1, progress));
    const swing = clamped * 1.66;
    exitLeftDoor.rotation.y = swing;
    exitRightDoor.rotation.y = -swing;
  }

  function setPlanarReflectionActive(active: boolean): void {
    const useRefl = Boolean(active && reflectorMesh);
    if (reflectorMesh) {
      reflectorMesh.visible = useRefl;
    }
    const floorMat = materials.inlaidFloorMarble as THREE.MeshStandardMaterial;
    const targetOpacity = useRefl ? 0.84 : 1.0;
    if (!floorMat.transparent) {
      floorMat.transparent = true;
    }
    floorMat.opacity = targetOpacity;
  }

  function resizePlanarReflection(width: number, height: number, _dpr: number): void {
    void _dpr;
    syncViewportLighting(width);
    if (!reflectorMesh) return;
    const reflScale = width <= 768 ? 0.35 : 0.5;
    const rw = Math.max(96, Math.floor(width * reflScale));
    const rh = Math.max(96, Math.floor(height * reflScale));
    reflectorMesh.getRenderTarget().setSize(rw, rh);
  }

  function dispose(): void {
    setPlanarReflectionActive(false);
    if (reflectorMesh) {
      reflectorMesh.dispose();
    }
    if (reflectorGeo) {
      reflectorGeo.dispose();
    }
    roomsHandle.dispose();
    floorGeo.dispose();
    carpetsMesh.geometry.dispose();
    columnGeo.dispose();
    glassPostGeo.dispose();
    chBrassGeo.dispose();
    chBulbGeo.dispose();
    chCrystalGeo.dispose();
    doorSurroundGeo.dispose();
    wallMesh.geometry.dispose();
    ceilingMesh.geometry.dispose();
    wainscotPanelMesh.geometry.dispose();
    moldingMesh.geometry.dispose();
    carraraMesh.geometry.dispose();
    stairMarbleMesh.geometry.dispose();
    glassRailMesh.geometry.dispose();
    mirrorBrassMesh.geometry.dispose();
    coveMesh.geometry.dispose();
    walnutMesh.geometry.dispose();
    leatherMesh.geometry.dispose();
    brassMesh.geometry.dispose();
    roseMesh.geometry.dispose();
    emeraldMesh.geometry.dispose();
    palmMesh.geometry.dispose();
    ironMesh.geometry.dispose();
    fireGeo.dispose();
    fireMat.dispose();
    emberBedGeo.dispose();
    emberBedMat.dispose();
    sparksGeo.dispose();
    sparksMat.dispose();
    contactShadowGeo.dispose();
    exitLeafLeftGeo.dispose();
    exitLeafRightGeo.dispose();
    plaqueTexture.dispose();
    plaqueGeo.dispose();
    plaqueMat.dispose();
    shutterGeo.dispose();
    knobGeo.dispose();
    astragalGeo.dispose();
    hitGeo.dispose();
    hitMat.dispose();
    walkableColliderMesh.geometry.dispose();
    obstacleColliderMesh.geometry.dispose();
    physicsDummyMat.dispose();
    celebrationEffect.dispose();
    birthdayMoment.dispose();
  }

  return {
    group,
    interiorLightsGroup,
    centralChandelierLight: centralChandelierSpot,
    propAnchors: {
      sofaLoungeAnchor,
      fireplaceAnchor,
      chandelierAnchor,
      entranceGreetingAnchor,
      companionGuideSlot,
      ceilingBlastEmitterAnchor,
    },
    getWingDoorWorldAnchors: () => anchors,
    getRaycastHitMeshes: () => doorHitMeshes,
    getWallTapHitMeshes: () => roomsHandle.getWallTapHitMeshes(),
    getBirthdayHitMeshes: () => birthdayMoment.getInteractiveHitMeshes(),
    tapBirthdayBalloon(camera: THREE.PerspectiveCamera): boolean {
      camera.getWorldPosition(birthdayCamPosTmp);
      camera.getWorldDirection(birthdayCamFwdTmp);
      return birthdayMoment.handleBalloonTapped(birthdayCamPosTmp, birthdayCamFwdTmp);
    },
    tapBirthdayLetter(camera: THREE.PerspectiveCamera): boolean {
      camera.getWorldPosition(birthdayCamPosTmp);
      camera.getWorldDirection(birthdayCamFwdTmp);
      return birthdayMoment.handleLetterTapped(
        birthdayCamPosTmp,
        birthdayCamFwdTmp,
        camera.aspect,
        camera.fov
      );
    },
    closeBirthdayLetter: () => birthdayMoment.closeLetter(),
    getBirthdayStage: () => birthdayMoment.getStage(),
    getWallTapTargets: () => roomsHandle.getWallTapTargets(),
    getSuiteNavDescriptors: () => roomsHandle.getSuiteNavDescriptors(),
    getAvatarAnchorSnapshot(): PalaceAvatarAnchorSnapshot {
      return {
        entranceGreetingPosition: [
          Number(entranceGreetingAnchor.position.x.toFixed(3)),
          Number((entranceGreetingAnchor.position.y + floorOffsetY).toFixed(3)),
          Number(entranceGreetingAnchor.position.z.toFixed(3)),
        ],
        entranceCelebrationPosition: [0, floorOffsetY, -2.0],
        companionGuidePosition: [
          Number(companionGuideSlot.position.x.toFixed(3)),
          Number((companionGuideSlot.position.y + floorOffsetY).toFixed(3)),
          Number(companionGuideSlot.position.z.toFixed(3)),
        ],
        companionGuideYawRad: Number(companionGuideSlot.rotation.y.toFixed(4)),
        ceilingBlastEmitterPosition: [
          Number(ceilingBlastEmitterAnchor.position.x.toFixed(3)),
          Number((ceilingBlastEmitterAnchor.position.y + floorOffsetY).toFixed(3)),
          Number(ceilingBlastEmitterAnchor.position.z.toFixed(3)),
        ],
      };
    },
    getWalkableObjects: () => [floorMesh, walkableColliderMesh],
    getObstacleObjects: () => [obstacleColliderMesh],
    syncDoorBlockers,
    uninstallDoorBlockers,
    getDoorDepthSpreadZ: () => Number(DOOR_DEPTH_SPREAD_Z.toFixed(2)),
    getLeftStairSample(t: number, outPos: THREE.Vector3, outTangent: THREE.Vector3) {
      const ct = Math.max(0, Math.min(1, t));
      leftStairCurve.getPointAt(ct, outPos);
      outPos.y += floorOffsetY;
      leftStairCurve.getTangentAt(ct, outTangent);
    },
    getRightStairSample(t: number, outPos: THREE.Vector3, outTangent: THREE.Vector3) {
      const ct = Math.max(0, Math.min(1, t));
      leftStairCurve.getPointAt(ct, outPos);
      outPos.x = -outPos.x;
      outPos.y += floorOffsetY;
      leftStairCurve.getTangentAt(ct, outTangent);
      outTangent.x = -outTangent.x;
    },
    getLeftStairBaseWorld: () => [-4.0, floorOffsetY, -4.175] as const,
    getLeftStairTopWorld: () => [-7.625, floorOffsetY + 3.85, -7.8] as const,
    countVisibleWingDoors,
    setWingDoorNamesCanvases,
    setDoorOpenProgress,
    setDoorBackingVisible,
    setFocusedDoor,
    setInteriorExitDoorVisible,
    setExitDoorOpenProgress,
    setPlanarReflectionActive,
    resizePlanarReflection,
    setStencilMasked,
    triggerEntranceCelebration: () => {
      celebrationEffect.triggerBurst();
      birthdayMoment.triggerEntranceBalloon();
    },
    setCelebrationWarmupVisible: (visible: boolean) => {
      celebrationEffect.setWarmupVisible(visible);
      birthdayMoment.setWarmupVisible(visible);
    },
    resetEntranceCelebration: () => {
      celebrationEffect.reset();
      birthdayMoment.reset();
    },
    isEntranceCelebrationActive: () => celebrationEffect.isActive(),
    update,
    dispose,
  };
}
