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
import { mergeStaticGeometries, type MergeGeometryPart } from '../utils/geometry-merge';
import {
  DOOR_DEPTH_SPREAD_Z,
  HALL_DOOR_PLACEMENTS,
  computeHallDoorAnchors,
  createLeftStairSpline,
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
  const quadW = 1.85;
  const quadH = 0.6;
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

  for (let slot = 0; slot < count; slot += 1) {
    const p = placements[slot]!;
    const s = p.scale;
    const sinR = Math.sin(p.rotY);
    const cosR = Math.cos(p.rotY);
    const uMin = slot / count;
    const uSpan = 1 / count;
    const mat = composeMatrix(
      three,
      p.x + sinR * (0.28 * s),
      p.yBase + 3.22 * s,
      p.z + cosR * (0.28 * s),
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
      uvs[idx * 2 + 1] = lv;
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
  y2: number
): void {
  const thick = 0.04;
  const barW = 0.055;
  const midC = (c1 + c2) * 0.5;
  const spanC = Math.abs(c2 - c1);
  const midY = (y1 + y2) * 0.5;
  const spanY = Math.abs(y2 - y1);

  if (normalDir === 'z+') {
    const z = wallFaceCoord;
    parts.push(
      { geometry: new three.BoxGeometry(spanC, barW, thick), matrix: composeMatrix(three, midC, y2, z) },
      { geometry: new three.BoxGeometry(spanC, barW, thick), matrix: composeMatrix(three, midC, y1, z) },
      { geometry: new three.BoxGeometry(barW, spanY, thick), matrix: composeMatrix(three, c1, midY, z) },
      { geometry: new three.BoxGeometry(barW, spanY, thick), matrix: composeMatrix(three, c2, midY, z) }
    );
  } else {
    const x = wallFaceCoord;
    parts.push(
      { geometry: new three.BoxGeometry(thick, barW, spanC), matrix: composeMatrix(three, x, y2, midC) },
      { geometry: new three.BoxGeometry(thick, barW, spanC), matrix: composeMatrix(three, x, y1, midC) },
      { geometry: new three.BoxGeometry(thick, spanY, barW), matrix: composeMatrix(three, x, midY, c1) },
      { geometry: new three.BoxGeometry(thick, spanY, barW), matrix: composeMatrix(three, x, midY, c2) }
    );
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

  // 1. Polished Cream Marble Tile Floor + 0.5x Planar Reflection + Persian Carpets
  const floorLength = 27.0;
  const floorCenterZ = -10.6;
  const floorGeo = new three.PlaneGeometry(24, floorLength, 1, 1);
  let reflectorGeo: THREE.PlaneGeometry | null = null;
  const initReflScale = initW <= 768 ? 0.35 : 0.5;
  const reflectorMesh = options?.Reflector
    ? (() => {
        reflectorGeo = new three.PlaneGeometry(24, floorLength);
        const refl = new options.Reflector(reflectorGeo, {
          clipBias: 0.003,
          textureWidth: Math.max(96, Math.floor(initW * initReflScale)),
          textureHeight: Math.max(96, Math.floor(initH * initReflScale)),
          color: 0x3b352c,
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
      { geometry: new three.BoxGeometry(4.2, 0.016, 19.8), matrix: composeMatrix(three, 0, 0.008, -11.4) },
      { geometry: new three.BoxGeometry(4.8, 0.016, 7.2), matrix: composeMatrix(three, 6.0, 0.008, -5.6) },
      { geometry: new three.BoxGeometry(4.8, 0.016, 7.2), matrix: composeMatrix(three, -6.0, 0.008, -5.6) },
    ]),
    materials.persianCarpet
  );
  carpetsMesh.receiveShadow = true;
  carpetsMesh.frustumCulled = false;

  group.add(carpetsMesh);

  // 2. Full-Arch Entrance Wall (0..6.76m apex) & Tall Enclosed Marble Vestibule (Z = +3.35 -> +1.00m)
  const frontWallShape = new three.Shape();
  frontWallShape.moveTo(-12.0, 0);
  frontWallShape.lineTo(12.0, 0);
  frontWallShape.lineTo(12.0, 9.6);
  frontWallShape.lineTo(-12.0, 9.6);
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
    { geometry: new three.BoxGeometry(10.1, 9.0, 0.6), matrix: composeMatrix(three, -6.95, 4.5, 2.75) },
    { geometry: new three.BoxGeometry(10.1, 9.0, 0.6), matrix: composeMatrix(three, 6.95, 4.5, 2.75) }
  );

  // 2B. Left, Right & Back Interior Walls WITH TRUE ARCHED DOOR CUTOUTS into all 9 Rooms!
  // Extrude Left Wall in local 2D (x = worldZ in [-24.05..+2.9], y in [0..9.6]) -> rotateY(+PI/2) at X = -12.02
  const westWallShape = new three.Shape();
  westWallShape.moveTo(-2.9, 0);
  westWallShape.lineTo(24.05, 0);
  westWallShape.lineTo(24.05, 9.6);
  westWallShape.lineTo(-2.9, 9.6);
  westWallShape.closePath();
  for (const d of HALL_DOOR_PLACEMENTS) {
    if (d.x < -10) {
      // Local X along rotated(+PI/2) corresponds to -worldZ
      const cx = -d.z;
      westWallShape.holes.push(
        createArchPath(three, 0.78 * d.scale, d.yBase + 1.92 * d.scale, d.yBase + 2.92 * d.scale, d.yBase, cx)
      );
    }
  }
  wallParts.push({
    geometry: new three.ExtrudeGeometry(westWallShape, { depth: 0.24, bevelEnabled: false, curveSegments: 8 }),
    matrix: composeMatrix(three, -12.04, 0, 0, Math.PI * 0.5),
  });

  // East Wall (rotateY(-PI/2) -> local +X maps to +worldZ)
  const eastWallShape = new three.Shape();
  eastWallShape.moveTo(-24.05, 0);
  eastWallShape.lineTo(2.9, 0);
  eastWallShape.lineTo(2.9, 9.6);
  eastWallShape.lineTo(-24.05, 9.6);
  eastWallShape.closePath();
  for (const d of HALL_DOOR_PLACEMENTS) {
    if (d.x > 10) {
      eastWallShape.holes.push(
        createArchPath(three, 0.78 * d.scale, d.yBase + 1.92 * d.scale, d.yBase + 2.92 * d.scale, d.yBase, d.z)
      );
    }
  }
  wallParts.push({
    geometry: new three.ExtrudeGeometry(eastWallShape, { depth: 0.24, bevelEnabled: false, curveSegments: 8 }),
    matrix: composeMatrix(three, 12.04, 0, 0, -Math.PI * 0.5),
  });

  // Rear Sanctuary Wall with centered act-3 arched cutout
  const backWallShape = new three.Shape();
  backWallShape.moveTo(-12.2, 0);
  backWallShape.lineTo(12.2, 0);
  backWallShape.lineTo(12.2, 9.6);
  backWallShape.lineTo(-12.2, 9.6);
  backWallShape.closePath();
  const act3Door = HALL_DOOR_PLACEMENTS.find((d) => d.actId === 'act-3')!;
  backWallShape.holes.push(
    createArchPath(
      three,
      0.78 * act3Door.scale,
      act3Door.yBase + 1.92 * act3Door.scale,
      act3Door.yBase + 2.92 * act3Door.scale,
      act3Door.yBase,
      act3Door.x
    )
  );
  wallParts.push({
    geometry: new three.ExtrudeGeometry(backWallShape, { depth: 0.26, bevelEnabled: false, curveSegments: 8 }),
    matrix: composeMatrix(three, 0, 0, -24.06),
  });

  // Coffered Ceiling Roof Deck
  wallParts.push({
    geometry: new three.BoxGeometry(24.4, 0.36, floorLength + 0.5),
    matrix: composeMatrix(three, 0, 9.68, floorCenterZ),
  });

  // Segmented Wall Obstacle Colliders (leaving 100% open passages through all 9 arched doorways!)
  // Ground West wall X = -11.75: doors at z = -11.8 (+-0.86) and z = -18.2 (+-0.86)
  for (const [zA, zB] of [
    [2.9, -10.95],
    [-12.65, -17.35],
    [-19.05, -24.0],
  ] as const) {
    obstacleColliderParts.push({
      geometry: new three.BoxGeometry(0.42, 3.6, Math.abs(zA - zB)),
      matrix: composeMatrix(three, -11.78, 1.8, (zA + zB) * 0.5),
    });
  }
  // Upper West wall X = -11.75: doors at z = -13.2 (+-0.82) and z = -18.8 (+-0.82)
  for (const [zA, zB] of [
    [-9.5, -12.38],
    [-14.02, -17.98],
    [-19.62, -24.0],
  ] as const) {
    obstacleColliderParts.push({
      geometry: new three.BoxGeometry(0.42, 4.0, Math.abs(zA - zB)),
      matrix: composeMatrix(three, -11.78, 5.8, (zA + zB) * 0.5),
    });
  }
  // Ground East wall X = +11.75: doors at z = -14.6 (+-0.86) and z = -20.0 (+-0.86)
  for (const [zA, zB] of [
    [2.9, -13.75],
    [-15.45, -19.15],
    [-20.85, -24.0],
  ] as const) {
    obstacleColliderParts.push({
      geometry: new three.BoxGeometry(0.42, 3.6, Math.abs(zA - zB)),
      matrix: composeMatrix(three, 11.78, 1.8, (zA + zB) * 0.5),
    });
  }
  // Upper East wall X = +11.75: doors at z = -13.2 (+-0.82) and z = -18.8 (+-0.82)
  for (const [zA, zB] of [
    [-9.5, -12.38],
    [-14.02, -17.98],
    [-19.62, -24.0],
  ] as const) {
    obstacleColliderParts.push({
      geometry: new three.BoxGeometry(0.42, 4.0, Math.abs(zA - zB)),
      matrix: composeMatrix(three, 11.78, 5.8, (zA + zB) * 0.5),
    });
  }
  // Back wall Z = -23.85: open center arch x in [-0.88..+0.88] at yBase 0..3.6m, solid above y = 3.6
  obstacleColliderParts.push(
    { geometry: new three.BoxGeometry(11.1, 3.6, 0.45), matrix: composeMatrix(three, -6.45, 1.8, -23.85) },
    { geometry: new three.BoxGeometry(11.1, 3.6, 0.45), matrix: composeMatrix(three, 6.45, 1.8, -23.85) },
    { geometry: new three.BoxGeometry(24.0, 5.5, 0.45), matrix: composeMatrix(three, 0, 6.6, -23.85) }
  );

  // Coffered Ceiling Grid + Moody Golden Cove Glow Strips + Mezzanine Soffit Downlights
  const beamXs = [-4.4, 4.4] as const;
  const beamZs = [0.2, -5.8, -11.8, -17.8, -23.4] as const;
  for (const bx of beamXs) {
    moldingParts.push({
      geometry: new three.BoxGeometry(0.68, 0.52, floorLength),
      matrix: composeMatrix(three, bx, 9.26, floorCenterZ),
    });
  }
  for (const bz of beamZs) {
    moldingParts.push({
      geometry: new three.BoxGeometry(23.6, 0.52, 0.68),
      matrix: composeMatrix(three, 0, 9.26, bz),
    });
  }
  for (let zi = 0; zi < beamZs.length - 1; zi += 1) {
    const z1 = beamZs[zi]! - 0.38;
    const z2 = beamZs[zi + 1]! + 0.38;
    const midZ = (z1 + z2) * 0.5;
    const cofferLen = Math.abs(z1 - z2);
    coveParts.push(
      { geometry: new three.BoxGeometry(8.04, 0.05, 0.08), matrix: composeMatrix(three, 0, 9.48, z1) },
      { geometry: new three.BoxGeometry(8.04, 0.05, 0.08), matrix: composeMatrix(three, 0, 9.48, z2) },
      { geometry: new three.BoxGeometry(0.08, 0.05, cofferLen), matrix: composeMatrix(three, -4.02, 9.48, midZ) },
      { geometry: new three.BoxGeometry(0.08, 0.05, cofferLen), matrix: composeMatrix(three, 4.02, 9.48, midZ) }
    );
  }
  moldingParts.push(
    { geometry: new three.BoxGeometry(0.32, 0.38, floorLength), matrix: composeMatrix(three, -11.65, 9.36, floorCenterZ) },
    { geometry: new three.BoxGeometry(0.32, 0.38, floorLength), matrix: composeMatrix(three, 11.65, 9.36, floorCenterZ) },
    { geometry: new three.BoxGeometry(23.6, 0.38, 0.32), matrix: composeMatrix(three, 0, 9.36, -23.7) }
  );

  // Wall Molding Panels (Dado Wainscoting segmented cleanly around every doorway so ZERO rails cross openings!)
  for (const [zA, zB] of [[2.8, -10.75], [-12.85, -17.15], [-19.25, -23.75]] as const) {
    const len = Math.abs(zA - zB);
    const cz = (zA + zB) * 0.5;
    moldingParts.push(
      { geometry: new three.BoxGeometry(0.1, 0.14, len), matrix: composeMatrix(three, -11.73, 1.05, cz) },
      { geometry: new three.BoxGeometry(0.1, 0.18, len), matrix: composeMatrix(three, -11.73, 0.09, cz) }
    );
  }
  for (const [zA, zB] of [[2.8, -13.55], [-15.65, -18.95], [-21.05, -23.75]] as const) {
    const len = Math.abs(zA - zB);
    const cz = (zA + zB) * 0.5;
    moldingParts.push(
      { geometry: new three.BoxGeometry(0.1, 0.14, len), matrix: composeMatrix(three, 11.73, 1.05, cz) },
      { geometry: new three.BoxGeometry(0.1, 0.18, len), matrix: composeMatrix(three, 11.73, 0.09, cz) }
    );
  }
  for (const [xA, xB] of [[-11.7, -1.2], [1.2, 11.7]] as const) {
    const len = Math.abs(xA - xB);
    const cx = (xA + xB) * 0.5;
    moldingParts.push(
      { geometry: new three.BoxGeometry(len, 0.14, 0.1), matrix: composeMatrix(three, cx, 1.05, -23.78) },
      { geometry: new three.BoxGeometry(len, 0.18, 0.1), matrix: composeMatrix(three, cx, 0.09, -23.78) }
    );
  }
  for (const side of [-1, 1] as const) {
    const faceX = side * 11.74;
    const dir = side === -1 ? 'x+' : 'x-';
    for (const [z1, z2] of [[-1.0, -4.4], [-6.8, -9.8]] as const) {
      pushWallPanelMolding(three, moldingParts, dir, faceX, z1, z2, 0.28, 0.9);
      pushWallPanelMolding(three, moldingParts, dir, faceX, z1, z2, 1.45, 3.25);
    }
    for (const [z1, z2] of [[-0.8, -5.0], [-5.6, -9.8], [-14.8, -17.2], [-20.4, -22.8]] as const) {
      pushWallPanelMolding(three, moldingParts, dir, faceX, z1, z2, 4.75, 8.35);
    }
  }
  for (const [x1, x2] of [[-10.8, -6.8], [-6.0, -2.4], [2.4, 6.0], [6.8, 10.8]] as const) {
    pushWallPanelMolding(three, moldingParts, 'z+', -23.78, x1, x2, 0.28, 0.9);
    pushWallPanelMolding(three, moldingParts, 'z+', -23.78, x1, x2, 1.45, 3.15);
  }
  for (const [x1, x2] of [[-6.8, -1.6], [1.6, 6.8]] as const) {
    pushWallPanelMolding(three, moldingParts, 'z+', -23.78, x1, x2, 5.1, 8.45);
  }

  // Ornate Golden Wall Sconces along Mezzanine Piers & Hall Walls (warm glowing bulbs)
  for (const side of [-1, 1] as const) {
    for (const sz of [-10.0, -16.2, -22.0]) {
      brassParts.push(
        { geometry: new three.BoxGeometry(0.06, 0.36, 0.18), matrix: composeMatrix(three, side * 11.72, 2.25, sz) },
        { geometry: new three.CylinderGeometry(0.04, 0.04, 0.16, 6), matrix: composeMatrix(three, side * 11.6, 2.22, sz, 0, 0, Math.PI * 0.5) }
      );
      coveParts.push({
        geometry: new three.OctahedronGeometry(0.085, 0),
        matrix: composeMatrix(three, side * 11.54, 2.34, sz),
      });
    }
  }
  for (const bx of [-9.4, -4.8, 0, 4.8, 9.4]) {
    coveParts.push({
      geometry: new three.CylinderGeometry(0.11, 0.11, 0.03, 8),
      matrix: composeMatrix(three, bx, 3.56, -21.2),
    });
  }

  // 3. U-Shaped Mezzanine Balcony + Fluted Marble Columns + Shining Tempered Glass Railings
  wallParts.push(
    { geometry: new three.BoxGeometry(4.8, 0.28, 15.2), matrix: composeMatrix(three, -9.6, 3.71, -16.4) },
    { geometry: new three.BoxGeometry(4.8, 0.28, 15.2), matrix: composeMatrix(three, 9.6, 3.71, -16.4) },
    { geometry: new three.BoxGeometry(14.6, 0.28, 4.8), matrix: composeMatrix(three, 0, 3.71, -21.6) }
  );
  stairMarbleParts.push(
    { geometry: new three.BoxGeometry(0.22, 0.32, 15.2), matrix: composeMatrix(three, -7.24, 3.73, -16.4) },
    { geometry: new three.BoxGeometry(0.22, 0.32, 15.2), matrix: composeMatrix(three, 7.24, 3.73, -16.4) },
    { geometry: new three.BoxGeometry(14.6, 0.32, 0.22), matrix: composeMatrix(three, 0, 3.73, -19.24) }
  );
  walkableColliderParts.push(
    { geometry: new three.BoxGeometry(4.8, 0.12, 15.2), matrix: composeMatrix(three, -9.6, 3.79, -16.4) },
    { geometry: new three.BoxGeometry(4.8, 0.12, 15.2), matrix: composeMatrix(three, 9.6, 3.79, -16.4) },
    { geometry: new three.BoxGeometry(14.6, 0.12, 4.8), matrix: composeMatrix(three, 0, 3.79, -21.6) }
  );

  const glassPostMatrices: THREE.Matrix4[] = [];
  const columnMatrices: THREE.Matrix4[] = [];

  for (const side of [-1, 1] as const) {
    for (const pz of [-9.0, -14.2, -19.2]) {
      columnMatrices.push(composeMatrix(three, side * 7.45, 0, pz));
      brassParts.push({
        geometry: new three.CylinderGeometry(0.28, 0.26, 0.08, 12, 1),
        matrix: composeMatrix(three, side * 7.45, 3.28, pz),
      });
      contactShadows.push({
        x: side * 7.45,
        y: 0.008,
        z: pz,
        w: 1.65,
        d: 1.65,
        rotY: 0,
        isRect: 0,
        opacity: 0.48,
      });
    }
    // Mirror-gold handrail + bright marble shoe channel + continuous tempered glass balustrade panel
    mirrorBrassParts.push(
      { geometry: new three.BoxGeometry(0.14, 0.08, 10.4), matrix: composeMatrix(three, side * 7.32, 4.84, -14.1) },
      { geometry: new three.BoxGeometry(0.12, 0.07, 10.4), matrix: composeMatrix(three, side * 7.32, 3.92, -14.1) }
    );
    glassPanelParts.push({
      geometry: new three.BoxGeometry(0.036, 0.86, 10.3),
      matrix: composeMatrix(three, side * 7.32, 4.38, -14.1),
    });
    obstacleColliderParts.push({
      geometry: new three.BoxGeometry(0.38, 1.8, 10.4),
      matrix: composeMatrix(three, side * 7.32, 4.75, -14.1),
    });
    for (let bz = -9.2; bz >= -19.0; bz -= 1.4) {
      glassPostMatrices.push(composeMatrix(three, side * 7.32, 4.38, bz));
    }
  }

  mirrorBrassParts.push(
    { geometry: new three.BoxGeometry(14.7, 0.08, 0.14), matrix: composeMatrix(three, 0, 4.84, -19.22) },
    { geometry: new three.BoxGeometry(14.7, 0.07, 0.12), matrix: composeMatrix(three, 0, 3.92, -19.22) }
  );
  glassPanelParts.push({
    geometry: new three.BoxGeometry(14.6, 0.86, 0.036),
    matrix: composeMatrix(three, 0, 4.38, -19.22),
  });
  obstacleColliderParts.push({
    geometry: new three.BoxGeometry(14.7, 1.8, 0.38),
    matrix: composeMatrix(three, 0, 4.75, -19.22),
  });
  for (let bx = -6.9; bx <= 6.9; bx += 1.53) {
    glassPostMatrices.push(composeMatrix(three, bx, 4.38, -19.22));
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

  // 4. Twin Bright White-Ivory Carrara Marble Staircases + Shining Tempered Glass Railings & Gold Handrails
  const leftStairCurve = createLeftStairSpline(three);
  const stairSamplePos = new three.Vector3();
  const stairSampleTan = new three.Vector3();
  const stairStepCount = 18;
  const stairYawTmp = new three.Vector3();

  for (let i = 0; i <= stairStepCount; i += 1) {
    const t = i / stairStepCount;
    leftStairCurve.getPointAt(t, stairSamplePos);
    leftStairCurve.getTangentAt(t, stairSampleTan);
    stairYawTmp.set(stairSampleTan.x, 0, stairSampleTan.z).normalize();
    const yaw = Math.atan2(stairYawTmp.x, stairYawTmp.z);

    for (const side of [-1, 1] as const) {
      const sx = side === -1 ? stairSamplePos.x : -stairSamplePos.x;
      const sy = stairSamplePos.y;
      const sz = stairSamplePos.z;
      const sYaw = side === -1 ? yaw : -yaw;
      const rightX = Math.cos(sYaw);
      const rightZ = -Math.sin(sYaw);

      // Compute exact width extending flush to side wall X = +-11.88m (zero spatial gap!)
      const innerBalX = sx + rightX * (side === -1 ? -1.08 : 1.08);
      const innerBalZ = sz + rightZ * (side === -1 ? -1.08 : 1.08);
      const wallFlushX = side * 11.88;
      const midTreadX = (innerBalX + wallFlushX) * 0.5;
      const treadSpanW = Math.max(2.35, Math.abs(wallFlushX - innerBalX) + 0.32);

      // Bright high-reflectance Thassos/Carrara white-ivory marble tread & wall-flush apron
      stairMarbleParts.push({
        geometry: new three.BoxGeometry(treadSpanW, 0.16, 0.68),
        matrix: composeMatrix(three, midTreadX, sy + 0.08, sz, sYaw),
      });
      if (i > 0 && sy > 0.2) {
        stairMarbleParts.push({
          geometry: new three.BoxGeometry(treadSpanW - 0.08, sy, 0.58),
          matrix: composeMatrix(three, midTreadX, sy * 0.5, sz, sYaw),
        });
      }
      if (t >= 0.32) {
        stairMarbleParts.push({
          geometry: new three.BoxGeometry(0.16, 0.34, 0.72),
          matrix: composeMatrix(three, side * 11.74, sy + 0.26, sz),
        });
      }
      // Mirror-gold stair nosing strip + warm step illumination cove strip under lip
      mirrorBrassParts.push({
        geometry: new three.BoxGeometry(treadSpanW, 0.036, 0.072),
        matrix: composeMatrix(
          three,
          midTreadX - Math.sin(sYaw) * 0.31,
          sy + 0.162,
          sz - Math.cos(sYaw) * 0.31,
          sYaw
        ),
      });
      if (i % 2 === 1) {
        coveParts.push({
          geometry: new three.BoxGeometry(treadSpanW * 0.85, 0.018, 0.025),
          matrix: composeMatrix(
            three,
            midTreadX - Math.sin(sYaw) * 0.33,
            sy + 0.12,
            sz - Math.cos(sYaw) * 0.33,
            sYaw
          ),
        });
      }
      // Continuous sloped stair ramp colliders aligned cleanly along each curve segment (zero step-edge judder!)
      if (i < stairStepCount) {
        const tNext = (i + 1) / stairStepCount;
        const pNext = leftStairCurve.getPointAt(tNext);
        const nx = side === -1 ? pNext.x : -pNext.x;
        const ny = pNext.y;
        const nz = pNext.z;
        const midX = (midTreadX + (nx + (side === -1 ? -1.08 : 1.08) * rightX + wallFlushX) * 0.5) * 0.5;
        const topOffsetY = i === 0 ? 0.04 : 0.09;
        const midY = (sy + ny) * 0.5 + topOffsetY;
        const midZ = (sz + nz) * 0.5;
        const dxSeg = nx - sx;
        const dySeg = ny - sy;
        const dzSeg = nz - sz;
        const horizLen = Math.max(0.05, Math.hypot(dxSeg, dzSeg));
        const segLen = Math.hypot(horizLen, dySeg);
        const segYaw = Math.atan2(dxSeg, dzSeg);
        const segPitch = -Math.atan2(dySeg, horizLen);
        walkableColliderParts.push({
          geometry: new three.BoxGeometry(treadSpanW + 0.3, 0.14, segLen + 0.34),
          matrix: composeMatrix(three, midX, midY, midZ, segYaw, segPitch),
        });
      } else {
        walkableColliderParts.push({
          geometry: new three.BoxGeometry(treadSpanW + 0.28, 0.14, 1.05),
          matrix: composeMatrix(three, midTreadX, sy + 0.09, sz, sYaw),
        });
      }

      const horizSpeed = Math.max(0.01, Math.hypot(stairSampleTan.x, stairSampleTan.z));
      const stairPitch = -Math.atan2(stairSampleTan.y, horizSpeed);
      if (i % 2 === 0) {
        glassPostMatrices.push(composeMatrix(three, innerBalX, sy + 0.62, innerBalZ));
      }
      // Continuous tempered glass stair balustrade panel + bottom shoe channel + mirror-gold handrail
      glassPanelParts.push({
        geometry: new three.BoxGeometry(0.036, 0.86, 0.86),
        matrix: composeMatrix(three, innerBalX, sy + 0.64, innerBalZ, sYaw, stairPitch),
      });
      mirrorBrassParts.push(
        {
          geometry: new three.BoxGeometry(0.11, 0.065, 0.88),
          matrix: composeMatrix(three, innerBalX, sy + 0.21, innerBalZ, sYaw, stairPitch),
        },
        {
          geometry: new three.BoxGeometry(0.14, 0.085, 0.9),
          matrix: composeMatrix(three, innerBalX, sy + 1.09, innerBalZ, sYaw, stairPitch),
        }
      );

      if (i >= 1) {
        obstacleColliderParts.push({
          geometry: new three.BoxGeometry(0.28, 2.2, 0.84),
          matrix: composeMatrix(three, innerBalX, sy + 1.1, innerBalZ, sYaw),
        });
      }
    }
  }

  for (const side of [-1, 1] as const) {
    contactShadows.push(
      { x: side * 5.2, y: 0.008, z: -0.2, w: 3.1, d: 3.1, rotY: side * 0.6, isRect: 1, opacity: 0.48 },
      { x: side * 9.0, y: 0.008, z: -3.5, w: 3.6, d: 5.0, rotY: side * 0.22, isRect: 1, opacity: 0.52 }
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

  // 5. Enlarged Royal Multi-Tier Crystal Chandeliers (`Jhoomar`, central crown ~1.55x larger)
  const chandelierSpots: readonly { x: number; y: number; z: number; scale: number }[] = [
    { x: 0, y: 8.35, z: -7.2, scale: 1.88 },
    { x: -6.4, y: 8.05, z: -4.4, scale: 1.02 },
    { x: 6.4, y: 8.05, z: -4.4, scale: 1.02 },
    { x: -5.4, y: 8.05, z: -14.8, scale: 1.02 },
    { x: 5.4, y: 8.05, z: -14.8, scale: 1.02 },
  ];

  const chBrassParts: MergeGeometryPart[] = [
    { geometry: new three.CylinderGeometry(0.036, 0.048, 2.05, 8, 1), matrix: composeMatrix(three, 0, 0.72, 0) },
    { geometry: new three.TorusGeometry(0.28, 0.045, 6, 12), matrix: composeMatrix(three, 0, 1.48, 0, 0, Math.PI * 0.5) },
  ];
  const chBulbParts: MergeGeometryPart[] = [];
  const chCrystalParts: MergeGeometryPart[] = [];

  for (const tier of [
    { r: 1.24, dy: -0.18, count: 12 },
    { r: 0.78, dy: -0.58, count: 8 },
    { r: 0.42, dy: -0.92, count: 6 },
  ]) {
    const hoop = new three.TorusGeometry(tier.r, 0.038, 6, 16);
    hoop.rotateX(Math.PI * 0.5);
    chBrassParts.push({ geometry: hoop, matrix: composeMatrix(three, 0, tier.dy, 0) });

    for (let k = 0; k < tier.count; k += 1) {
      const ang = (k / tier.count) * Math.PI * 2;
      const bx = Math.cos(ang) * tier.r;
      const bz = Math.sin(ang) * tier.r;
      chBulbParts.push({
        geometry: new three.OctahedronGeometry(0.068, 0),
        matrix: composeMatrix(three, bx, tier.dy + 0.11, bz),
      });
      chCrystalParts.push({
        geometry: new three.OctahedronGeometry(0.088, 0),
        matrix: composeMatrix(three, bx, tier.dy - 0.17, bz, 0, 0, 0, 0.68, 2.05, 0.68),
      });
    }
  }
  chCrystalParts.push({
    geometry: new three.OctahedronGeometry(0.14, 0),
    matrix: composeMatrix(three, 0, -1.26, 0, 0, 0, 0, 0.78, 2.05, 0.78),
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

  // 6. Royal Planters (8 Brass & Sandstone Gamle with Multi-Frond Emerald Palms)
  const planterLocations: readonly (readonly [number, number])[] = [
    [-2.58, 0.75],
    [2.58, 0.75],
    [-9.8, 1.45],
    [9.8, 1.45],
    [-2.45, -23.0],
    [2.45, -23.0],
    [-10.4, -22.5],
    [10.4, -22.5],
  ];
  for (const [px, pz] of planterLocations) {
    // Sandstone pedestal + hammered brass urn bowl
    moldingParts.push({
      geometry: new three.CylinderGeometry(0.28, 0.34, 0.24, 10, 1),
      matrix: composeMatrix(three, px, 0.12, pz),
    });
    brassParts.push(
      { geometry: new three.CylinderGeometry(0.32, 0.21, 0.42, 12, 1), matrix: composeMatrix(three, px, 0.45, pz) },
      { geometry: new three.TorusGeometry(0.33, 0.032, 6, 14), matrix: composeMatrix(three, px, 0.66, pz, 0, Math.PI * 0.5) }
    );
    // Lush multi-frond indoor palm canopy (below 1.65m FPP sightline)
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
    contactShadows.push({ x: px, y: 0.009, z: pz, w: 1.05, d: 1.05, rotY: 0, isRect: 0, opacity: 0.5 });
    obstacleColliderParts.push({
      geometry: new three.CylinderGeometry(0.45, 0.45, 1.4, 8),
      matrix: composeMatrix(three, px, 0.7, pz),
    });
  }

  // 7. BALANCED RIGHT & LEFT LOUNGE ZONES + FLICKERING RIGHT-WALL FIREPLACE
  // 7A. Flickering Hearth Fireplace on Right Wall (x = +11.45, z = -5.6)
  const fpX = 11.45;
  const fpZ = -5.6;
  carraraParts.push(
    { geometry: new three.BoxGeometry(0.85, 0.14, 3.1), matrix: composeMatrix(three, fpX - 0.25, 0.07, fpZ) },
    { geometry: new three.BoxGeometry(0.65, 1.55, 0.42), matrix: composeMatrix(three, fpX, 0.85, fpZ - 1.15) },
    { geometry: new three.BoxGeometry(0.65, 1.55, 0.42), matrix: composeMatrix(three, fpX, 0.85, fpZ + 1.15) },
    { geometry: new three.BoxGeometry(0.75, 0.32, 2.95), matrix: composeMatrix(three, fpX, 1.72, fpZ) }
  );
  brassParts.push({
    geometry: new three.BoxGeometry(0.14, 1.75, 2.1),
    matrix: composeMatrix(three, fpX + 0.26, 2.9, fpZ),
  });
  ironParts.push({
    geometry: new three.BoxGeometry(0.45, 1.4, 1.88),
    matrix: composeMatrix(three, fpX + 0.18, 0.78, fpZ),
  });
  walnutParts.push(
    { geometry: new three.CylinderGeometry(0.09, 0.1, 1.0, 8), matrix: composeMatrix(three, fpX - 0.06, 0.26, fpZ, 0.18, Math.PI * 0.5) },
    { geometry: new three.CylinderGeometry(0.08, 0.09, 0.9, 8), matrix: composeMatrix(three, fpX - 0.08, 0.34, fpZ + 0.14, -0.24, Math.PI * 0.5) }
  );

  const fireUniforms = { uTime: { value: 0 } };
  const fireGeo = new three.PlaneGeometry(1.42, 1.12, 1, 1);
  const fireMat = new three.ShaderMaterial({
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
        vec2 p = vUv;
        float sway = sin(uTime * 5.2 + p.y * 6.0) * 0.08 * p.y;
        float n = noise(vec2((p.x + sway) * 5.5, p.y * 4.5 - uTime * 3.4));
        float shape = (1.0 - p.y) * smoothstep(0.54, 0.05, abs(p.x - 0.5 + sway));
        float intensity = clamp((shape * 1.45 + n * 0.55 - 0.35) * 1.6, 0.0, 1.0);
        vec3 col = mix(vec3(0.95, 0.25, 0.04), vec3(1.0, 0.72, 0.18), smoothstep(0.15, 0.65, intensity));
        gl_FragColor = vec4(col * 1.35, intensity * smoothstep(0.0, 0.16, p.y));
      }
    `,
  });
  const fireMesh = new three.Mesh(fireGeo, fireMat);
  fireMesh.rotation.y = -Math.PI * 0.5;
  fireMesh.position.set(fpX - 0.12, 0.72, fpZ);
  fireMesh.frustumCulled = false;
  fireplaceAnchor.add(fireMesh);
  obstacleColliderParts.push({
    geometry: new three.BoxGeometry(1.3, 2.4, 3.2),
    matrix: composeMatrix(three, fpX - 0.1, 1.2, fpZ),
  });

  // 7B. Right Lounge: Tufted Leather Sofa + Two Armchairs + Marble-Top Brass Coffee Table + Lamp
  walnutParts.push({ geometry: new three.BoxGeometry(0.98, 0.12, 2.84), matrix: composeMatrix(three, 7.1, 0.16, -5.2) });
  for (const cz of [-6.05, -5.2, -4.35]) {
    leatherParts.push({ geometry: new three.BoxGeometry(0.76, 0.18, 0.8), matrix: composeMatrix(three, 6.99, 0.31, cz) });
  }
  // Velvet throw cushions & rolled bolster details on leather sofa
  emeraldParts.push(
    { geometry: new three.BoxGeometry(0.16, 0.3, 0.34), matrix: composeMatrix(three, 7.12, 0.54, -6.12, -0.25, 0, -0.18) },
    { geometry: new three.BoxGeometry(0.16, 0.3, 0.34), matrix: composeMatrix(three, 7.12, 0.54, -4.28, 0.25, 0, -0.18) }
  );
  leatherParts.push(
    { geometry: new three.BoxGeometry(0.24, 0.56, 2.74), matrix: composeMatrix(three, 7.42, 0.58, -5.2, 0, 0, -0.06) },
    { geometry: new three.CylinderGeometry(0.14, 0.14, 2.78, 8), matrix: composeMatrix(three, 7.46, 0.86, -5.2, 0, Math.PI * 0.5, 0) }
  );
  for (const az of [-6.46, -3.94]) {
    leatherParts.push(
      { geometry: new three.BoxGeometry(0.92, 0.36, 0.22), matrix: composeMatrix(three, 7.07, 0.39, az) },
      { geometry: new three.CylinderGeometry(0.14, 0.14, 0.94, 8), matrix: composeMatrix(three, 7.07, 0.62, az, 0, 0, Math.PI * 0.5) }
    );
  }
  contactShadows.push({ x: 7.1, y: 0.021, z: -5.2, w: 1.55, d: 3.3, rotY: 0, isRect: 1, opacity: 0.58 });
  obstacleColliderParts.push({ geometry: new three.BoxGeometry(1.25, 1.4, 3.0), matrix: composeMatrix(three, 7.1, 0.7, -5.2) });

  // Two Matching Right Armchairs
  for (const ac of [
    { x: 5.05, z: -8.1, rotY: 0.55 },
    { x: 5.05, z: -2.4, rotY: 2.55 },
  ]) {
    const sc = Math.sin(ac.rotY);
    const cc = Math.cos(ac.rotY);
    walnutParts.push({ geometry: new three.BoxGeometry(0.9, 0.12, 0.9), matrix: composeMatrix(three, ac.x, 0.16, ac.z, ac.rotY) });
    leatherParts.push(
      { geometry: new three.BoxGeometry(0.74, 0.18, 0.74), matrix: composeMatrix(three, ac.x, 0.31, ac.z, ac.rotY) },
      { geometry: new three.BoxGeometry(0.82, 0.56, 0.2), matrix: composeMatrix(three, ac.x - sc * 0.33, 0.57, ac.z - cc * 0.33, ac.rotY) },
      { geometry: new three.BoxGeometry(0.16, 0.34, 0.8), matrix: composeMatrix(three, ac.x - cc * 0.36, 0.41, ac.z + sc * 0.36, ac.rotY) },
      { geometry: new three.BoxGeometry(0.16, 0.34, 0.8), matrix: composeMatrix(three, ac.x + cc * 0.36, 0.41, ac.z - sc * 0.36, ac.rotY) }
    );
    contactShadows.push({ x: ac.x, y: 0.021, z: ac.z, w: 1.32, d: 1.32, rotY: ac.rotY, isRect: 1, opacity: 0.54 });
    obstacleColliderParts.push({ geometry: new three.BoxGeometry(1.1, 1.3, 1.1), matrix: composeMatrix(three, ac.x, 0.65, ac.z, ac.rotY) });
  }

  // Low Marble-Top Brass Coffee Table + Side Table with Warm Lamp (Right Lounge)
  carraraParts.push({ geometry: new three.BoxGeometry(0.96, 0.06, 2.0), matrix: composeMatrix(three, 4.95, 0.44, -5.2) });
  brassParts.push({ geometry: new three.BoxGeometry(1.0, 0.04, 2.04), matrix: composeMatrix(three, 4.95, 0.4, -5.2) });
  for (const lx of [4.54, 5.36]) {
    for (const lz of [-6.05, -4.35]) {
      brassParts.push({ geometry: new three.BoxGeometry(0.05, 0.4, 0.05), matrix: composeMatrix(three, lx, 0.2, lz) });
    }
  }
  contactShadows.push({ x: 4.95, y: 0.021, z: -5.2, w: 1.38, d: 2.4, rotY: 0, isRect: 1, opacity: 0.46 });
  obstacleColliderParts.push({ geometry: new three.BoxGeometry(1.12, 1.0, 2.15), matrix: composeMatrix(three, 4.95, 0.5, -5.2) });

  walnutParts.push(
    { geometry: new three.CylinderGeometry(0.35, 0.35, 0.05, 12), matrix: composeMatrix(three, 6.85, 0.64, -7.45) },
    { geometry: new three.CylinderGeometry(0.055, 0.16, 0.62, 8), matrix: composeMatrix(three, 6.85, 0.31, -7.45) }
  );
  brassParts.push({ geometry: new three.CylinderGeometry(0.05, 0.11, 0.28, 10), matrix: composeMatrix(three, 6.85, 0.8, -7.45) });
  coveParts.push({ geometry: new three.CylinderGeometry(0.15, 0.26, 0.3, 12), matrix: composeMatrix(three, 6.85, 1.04, -7.45) });
  contactShadows.push({ x: 6.85, y: 0.021, z: -7.45, w: 1.02, d: 1.02, rotY: 0, isRect: 0, opacity: 0.48 });

  // 7C. Symmetrical Left Lounge: Velvet Loveseat + Pair of Emerald Wingback Armchairs + Console Table with Brass Vase & Lamp
  walnutParts.push({ geometry: new three.BoxGeometry(0.94, 0.12, 2.3), matrix: composeMatrix(three, -7.0, 0.16, -5.2) });
  roseParts.push(
    { geometry: new three.BoxGeometry(0.76, 0.18, 2.08), matrix: composeMatrix(three, -6.9, 0.31, -5.2) },
    { geometry: new three.BoxGeometry(0.24, 0.58, 2.14), matrix: composeMatrix(three, -7.32, 0.58, -5.2) },
    { geometry: new three.BoxGeometry(0.88, 0.36, 0.2), matrix: composeMatrix(three, -6.98, 0.4, -6.24) },
    { geometry: new three.BoxGeometry(0.88, 0.36, 0.2), matrix: composeMatrix(three, -6.98, 0.4, -4.16) }
  );
  contactShadows.push({ x: -7.0, y: 0.021, z: -5.2, w: 1.48, d: 2.7, rotY: 0, isRect: 1, opacity: 0.56 });
  obstacleColliderParts.push({ geometry: new three.BoxGeometry(1.2, 1.4, 2.5), matrix: composeMatrix(three, -7.0, 0.7, -5.2) });

  for (const lc of [
    { x: -5.05, z: -8.0, rotY: -0.58 },
    { x: -5.05, z: -2.4, rotY: -2.55 },
  ]) {
    const sc = Math.sin(lc.rotY);
    const cc = Math.cos(lc.rotY);
    walnutParts.push({ geometry: new three.BoxGeometry(0.9, 0.12, 0.9), matrix: composeMatrix(three, lc.x, 0.16, lc.z, lc.rotY) });
    emeraldParts.push(
      { geometry: new three.BoxGeometry(0.74, 0.18, 0.74), matrix: composeMatrix(three, lc.x, 0.31, lc.z, lc.rotY) },
      { geometry: new three.BoxGeometry(0.82, 0.62, 0.2), matrix: composeMatrix(three, lc.x - sc * 0.33, 0.6, lc.z - cc * 0.33, lc.rotY) },
      { geometry: new three.BoxGeometry(0.16, 0.34, 0.8), matrix: composeMatrix(three, lc.x - cc * 0.36, 0.41, lc.z + sc * 0.36, lc.rotY) },
      { geometry: new three.BoxGeometry(0.16, 0.34, 0.8), matrix: composeMatrix(three, lc.x + cc * 0.36, 0.41, lc.z - sc * 0.36, lc.rotY) }
    );
    contactShadows.push({ x: lc.x, y: 0.021, z: lc.z, w: 1.32, d: 1.32, rotY: lc.rotY, isRect: 1, opacity: 0.54 });
    obstacleColliderParts.push({ geometry: new three.BoxGeometry(1.1, 1.3, 1.1), matrix: composeMatrix(three, lc.x, 0.65, lc.z, lc.rotY) });
  }

  // Inlaid wooden console/side table + decorative brass vase & warm glowing table lamp (Left Lounge)
  walnutParts.push(
    { geometry: new three.BoxGeometry(0.68, 0.06, 1.35), matrix: composeMatrix(three, -4.95, 0.72, -5.2) },
    { geometry: new three.BoxGeometry(0.06, 0.7, 0.06), matrix: composeMatrix(three, -5.22, 0.35, -5.78) },
    { geometry: new three.BoxGeometry(0.06, 0.7, 0.06), matrix: composeMatrix(three, -4.68, 0.35, -5.78) },
    { geometry: new three.BoxGeometry(0.06, 0.7, 0.06), matrix: composeMatrix(three, -5.22, 0.35, -4.62) },
    { geometry: new three.BoxGeometry(0.06, 0.7, 0.06), matrix: composeMatrix(three, -4.68, 0.35, -4.62) }
  );
  // Decorative brass urn vase + glowing lamp on left table
  brassParts.push(
    { geometry: new three.CylinderGeometry(0.08, 0.13, 0.32, 10), matrix: composeMatrix(three, -4.95, 0.91, -4.9) },
    { geometry: new three.CylinderGeometry(0.05, 0.1, 0.24, 10), matrix: composeMatrix(three, -4.95, 0.87, -5.55) }
  );
  coveParts.push({
    geometry: new three.CylinderGeometry(0.14, 0.24, 0.28, 12),
    matrix: composeMatrix(three, -4.95, 1.11, -5.55),
  });
  contactShadows.push({ x: -4.95, y: 0.021, z: -5.2, w: 1.05, d: 1.75, rotY: 0, isRect: 1, opacity: 0.46 });
  obstacleColliderParts.push({ geometry: new three.BoxGeometry(0.88, 1.2, 1.5), matrix: composeMatrix(three, -4.95, 0.6, -5.2) });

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
        matrix: composeMatrix(three, door.x + sinD * (0.1 * s), door.yBase + 3.12 * s, door.z + cosD * (0.1 * s), door.rotY, 0, 0, s, s, s),
      },
      {
        geometry: new three.OctahedronGeometry(0.18, 0),
        matrix: composeMatrix(three, door.x + sinD * (0.24 * s), door.yBase + 3.24 * s, door.z + cosD * (0.24 * s), door.rotY, 0, 0, s * 1.45, s * 0.72, s * 0.45),
      }
    );
  });
  doorSurroundInstanced.instanceMatrix.needsUpdate = true;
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

  sofaLoungeAnchor.position.set(6.0, 0, -5.6);
  chandelierAnchor.position.set(0, 8.15, -7.2);

  // Merge batched Hall Geometries
  const wallMesh = new three.Mesh(mergeStaticGeometries(three, wallParts), materials.creamMarbleWall);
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

  // Articulated hinged raised-panel mahogany exit double door closing vestibule outer face (z = +3.28m) once inside
  const exitLeafLeftGeo = new three.BoxGeometry(1.98, 6.85, 0.14);
  exitLeafLeftGeo.translate(0.99, 3.425, 0);
  const exitLeafRightGeo = new three.BoxGeometry(1.98, 6.85, 0.14);
  exitLeafRightGeo.translate(-0.99, 3.425, 0);
  const exitLeftDoor = new three.Mesh(exitLeafLeftGeo, materials.mahoganyDoorMat);
  const exitRightDoor = new three.Mesh(exitLeafRightGeo, materials.mahoganyDoorMat);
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

  // 10. Moody Contrast Chandelier & Hearth Lighting (strictly <= 1 shadow caster, tight 5-light shader!)
  const hallHemi = new three.HemisphereLight(0xffdfb0, 0x382c20, 0.26);
  const frontChandelierLight = new three.PointLight(0xffcf7d, 74, 42, 1.34);
  frontChandelierLight.position.set(0, 7.2, -6.4);
  frontChandelierLight.castShadow = false;
  const centralChandelierSpot = new three.SpotLight(0xffdca0, 32, 28, Math.PI * 0.44, 0.72, 1.25);
  centralChandelierSpot.position.set(0, 7.9, -7.2);
  centralChandelierSpot.target.position.set(0, 0, -7.2);
  centralChandelierSpot.castShadow = false;
  const hallShadowSize = options?.shadowMapSize ?? 1024;
  centralChandelierSpot.shadow.mapSize.set(hallShadowSize, hallShadowSize);
  centralChandelierSpot.shadow.bias = -0.0006;
  const backHallLight = new three.PointLight(0xffcf7d, 72, 38, 1.32);
  backHallLight.position.set(0, 7.2, -18.2);
  backHallLight.castShadow = false;
  const fireplacePointLight = new three.PointLight(0xff9c3c, 26, 16, 1.48);
  fireplacePointLight.position.set(fpX - 0.85, 1.1, fpZ);
  fireplacePointLight.castShadow = false;
  interiorLightsGroup.add(
    hallHemi,
    frontChandelierLight,
    centralChandelierSpot,
    centralChandelierSpot.target,
    backHallLight,
    fireplacePointLight,
    roomsHandle.clockLightsGroup
  );

  // 11. Articulated Raised-Panel Mahogany & Brass Double Shutters across all 9 flush arched doors
  const shutterGeo = new three.BoxGeometry(0.76, 2.84, 0.12);
  const shutterInstanced = new three.InstancedMesh(
    shutterGeo,
    materials.mahoganyDoorMat,
    HALL_DOOR_PLACEMENTS.length * 2
  );
  shutterInstanced.frustumCulled = false;

  const knobGeo = new three.TorusGeometry(0.068, 0.016, 6, 10);
  const knobInstanced = new three.InstancedMesh(
    knobGeo,
    materials.mirrorGoldBrass,
    HALL_DOOR_PLACEMENTS.length * 2
  );
  knobInstanced.frustumCulled = false;

  // Decorative center meeting-stile astragal attached strictly onto LEFT door leaves (swings 100% clear when open!)
  const astragalGeo = new three.BoxGeometry(0.045, 2.84, 0.145);
  const astragalInstanced = new three.InstancedMesh(
    astragalGeo,
    materials.mirrorGoldBrass,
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
    const swingAngle = openProgress * 1.42;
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
        hx + cosL * knobLocalX + sinL * (0.075 * s),
        door.yBase + 1.15 * s,
        hz - sinL * knobLocalX + cosL * (0.075 * s)
      );
      knobDummy.rotation.set(0, leafYaw, 0);
      knobDummy.scale.setScalar(s);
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

  // 12. Urdu Calligraphy Plaque Atlas across all 9 doors
  const plaqueAtlasCanvas =
    typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (plaqueAtlasCanvas) {
    plaqueAtlasCanvas.width = 4096;
    plaqueAtlasCanvas.height = 512;
  }
  const plaqueTexture: THREE.Texture = plaqueAtlasCanvas
    ? (() => {
        const tex = new three.CanvasTexture(plaqueAtlasCanvas);
        tex.colorSpace = three.SRGBColorSpace;
        tex.minFilter = three.LinearFilter;
        tex.magFilter = three.LinearFilter;
        tex.generateMipmaps = false;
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

        float sweep = exp(-pow(fract(vUv.x * 9.0) - fract(uTime * 0.2), 2.0) * 16.0) * 0.25;
        vec3 col = (tex.rgb + vec3(1.0, 0.94, 0.72) * sweep) * fw;
        gl_FragColor = vec4(col, tex.a * clamp(fw, 0.45, 1.0));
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
      const shouldBlock = (doorOpenState[i] ?? 0) < 0.65;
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
    const targetMats: THREE.Material[] = [plaqueMat, fireMat];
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
    if (Math.abs((doorOpenState[idx] ?? 0) - clamped) < 0.0005) return;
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

    const slotWidth = plaqueAtlasCanvas.width / HALL_DOOR_PLACEMENTS.length;
    const slotHeight = plaqueAtlasCanvas.height;
    ctx2d.clearRect(0, 0, plaqueAtlasCanvas.width, plaqueAtlasCanvas.height);

    for (let slot = 0; slot < HALL_DOOR_PLACEMENTS.length; slot += 1) {
      const target = HALL_DOOR_PLACEMENTS[slot]!;
      const match = entries.find((e) => e.actId === target.actId);
      if (match) {
        ctx2d.drawImage(match.canvas, slot * slotWidth, 0, slotWidth, slotHeight);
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
      Math.sin(elapsedSec * 7.2) * 3.0 +
      Math.cos(elapsedSec * 12.6) * 1.8 +
      Math.sin(elapsedSec * 3.1) * 2.1;
    fireplacePointLight.intensity = 24 + flicker;

    celebrationEffect.update(dtSec, elapsedSec);
    birthdayMoment.update(dtSec, elapsedSec, camera);
    roomsHandle.update(elapsedSec);
  }

  function setInteriorExitDoorVisible(visible: boolean): void {
    exitBackdropGroup.visible = visible;
  }

  function setExitDoorOpenProgress(progress: number): void {
    const clamped = Math.max(0, Math.min(1, progress));
    const swing = clamped * 1.44;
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
    getLeftStairBaseWorld: () => [-4.6, floorOffsetY, 0.35] as const,
    getLeftStairTopWorld: () => [-10.35, floorOffsetY + 3.85, -9.7] as const,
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
