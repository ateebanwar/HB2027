import type * as THREE from 'three';
import type {
  WingDoorAnchor,
  WingDoorPlaqueCanvasEntry,
} from '@core/contracts/three-stage';
import type { ReflectorConstructor, ThreeNamespace } from '../loader';
import type { MansionInteriorMaterialBundle } from '../materials/mansion-interior-materials';
import { mergeStaticGeometries, type MergeGeometryPart } from '../utils/geometry-merge';

export interface MansionHallDoorSpec extends WingDoorAnchor {
  readonly isUpperFloor: boolean;
  readonly rotY: number;
  readonly slotIndex: number;
}

export interface MansionPropAnchors {
  readonly sofaLoungeAnchor: THREE.Group;
  readonly fireplaceAnchor: THREE.Group;
  readonly chandelierAnchor: THREE.Group;
}

export interface MansionHallHandle {
  readonly group: THREE.Group;
  readonly interiorLightsGroup: THREE.Group;
  readonly propAnchors: MansionPropAnchors;
  getWingDoorWorldAnchors(): readonly MansionHallDoorSpec[];
  getRaycastHitMeshes(): THREE.Object3D[];
  getWalkableObjects(): THREE.Object3D[];
  getObstacleObjects(): THREE.Object3D[];
  getDoorDepthSpreadZ(): number;
  getLeftStairSample(t: number, outPos: THREE.Vector3, outTangent: THREE.Vector3): void;
  getLeftStairBaseWorld(): readonly [number, number, number];
  getLeftStairTopWorld(): readonly [number, number, number];
  countVisibleWingDoors(camera: THREE.Camera): number;
  setWingDoorNamesCanvases(entries: readonly WingDoorPlaqueCanvasEntry[]): void;
  setDoorOpenProgress(actId: string, progress: number): void;
  setFocusedDoor(actId: string | null): void;
  setStencilMasked(enabled: boolean): void;
  update(elapsedSec: number): void;
  dispose(): void;
}

interface HallDoorPlacement {
  readonly actId: string;
  readonly titleUrdu: string;
  readonly x: number;
  readonly yBase: number;
  readonly z: number;
  readonly rotY: number;
  readonly scale: number;
  readonly isUpperFloor: boolean;
}

// 5 ground-floor flush Act portals + 4 upper-balcony flush room doors (zero floating geometry)
const HALL_DOOR_PLACEMENTS: readonly HallDoorPlacement[] = [
  { actId: 'act-1', titleUrdu: 'بابِ اول — طلوعِ سحر', x: -11.78, yBase: 0.0, z: -11.8, rotY: Math.PI * 0.5, scale: 0.92, isUpperFloor: false },
  { actId: 'act-2', titleUrdu: 'بابِ دوم — کہکشاں', x: 11.78, yBase: 0.0, z: -14.6, rotY: -Math.PI * 0.5, scale: 0.92, isUpperFloor: false },
  { actId: 'act-3', titleUrdu: 'بابِ سوم — آئینہ خانہ', x: 0.0, yBase: 0.18, z: -23.78, rotY: 0.0, scale: 1.14, isUpperFloor: false },
  { actId: 'act-4', titleUrdu: 'بابِ چہارم — صدائے گمشدہ', x: -11.78, yBase: 0.0, z: -18.2, rotY: Math.PI * 0.5, scale: 0.92, isUpperFloor: false },
  { actId: 'act-5', titleUrdu: 'بابِ پنجم — عرشِ نور', x: 11.78, yBase: 0.0, z: -20.0, rotY: -Math.PI * 0.5, scale: 0.92, isUpperFloor: false },
  { actId: 'upper-1', titleUrdu: 'بالاخانہ — خلوتِ سحر', x: -11.78, yBase: 3.85, z: -13.2, rotY: Math.PI * 0.5, scale: 0.88, isUpperFloor: true },
  { actId: 'upper-2', titleUrdu: 'بالاخانہ — ایوانِ مہتاب', x: -11.78, yBase: 3.85, z: -18.8, rotY: Math.PI * 0.5, scale: 0.88, isUpperFloor: true },
  { actId: 'upper-3', titleUrdu: 'بالاخانہ — دیوانِ خاص', x: 11.78, yBase: 3.85, z: -13.2, rotY: -Math.PI * 0.5, scale: 0.88, isUpperFloor: true },
  { actId: 'upper-4', titleUrdu: 'بالاخانہ — حجرۂ نور', x: 11.78, yBase: 3.85, z: -18.8, rotY: -Math.PI * 0.5, scale: 0.88, isUpperFloor: true },
];

const GROUND_DOOR_ZS = HALL_DOOR_PLACEMENTS.filter((d) => !d.isUpperFloor).map((d) => d.z);
const DOOR_DEPTH_SPREAD_Z = Math.max(...GROUND_DOOR_ZS) - Math.min(...GROUND_DOOR_ZS);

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
  const q = new three.Quaternion().setFromEuler(new three.Euler(rotX, rotY, rotZ));
  m.compose(new three.Vector3(x, y, z), q, new three.Vector3(sx, sy, sz));
  return m;
}

function createArchPath(
  three: ThreeNamespace,
  halfSpan: number,
  springY: number,
  apexY: number,
  baseY: number
): THREE.Path {
  const path = new three.Path();
  path.moveTo(-halfSpan, baseY);
  path.lineTo(-halfSpan, springY);
  path.bezierCurveTo(
    -halfSpan,
    springY + (apexY - springY) * 0.56,
    -halfSpan * 0.42,
    apexY - 0.08,
    0,
    apexY
  );
  path.bezierCurveTo(
    halfSpan * 0.42,
    apexY - 0.08,
    halfSpan,
    springY + (apexY - springY) * 0.56,
    halfSpan,
    springY
  );
  path.lineTo(halfSpan, baseY);
  path.closePath();
  return path;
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

function createDoorPortalBackingsGeo(
  three: ThreeNamespace,
  placements: readonly HallDoorPlacement[]
): THREE.BufferGeometry {
  const w = 1.56;
  const h = 2.92;
  const count = placements.length;
  const positions = new Float32Array(count * 6 * 3);
  const uvs = new Float32Array(count * 6 * 2);
  const slots = new Float32Array(count * 6);

  const corners: readonly (readonly [number, number, number, number])[] = [
    [-w * 0.5, h, 0, 1],
    [-w * 0.5, 0, 0, 0],
    [w * 0.5, 0, 1, 0],
    [-w * 0.5, h, 0, 1],
    [w * 0.5, 0, 1, 0],
    [w * 0.5, h, 1, 1],
  ];

  const vTmp = new three.Vector3();
  for (let slot = 0; slot < count; slot += 1) {
    const p = placements[slot]!;
    const s = p.scale;
    const sinR = Math.sin(p.rotY);
    const cosR = Math.cos(p.rotY);
    const mat = composeMatrix(
      three,
      p.x - sinR * (0.08 * s),
      p.yBase,
      p.z - cosR * (0.08 * s),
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
      positions[idx * 3] = vTmp.x;
      positions[idx * 3 + 1] = vTmp.y;
      positions[idx * 3 + 2] = vTmp.z;
      uvs[idx * 2] = lu;
      uvs[idx * 2 + 1] = lv;
      slots[idx] = slot;
    }
  }

  const geo = new three.BufferGeometry();
  geo.setAttribute('position', new three.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new three.BufferAttribute(uvs, 2));
  geo.setAttribute('aSlot', new three.BufferAttribute(slots, 1));
  return geo;
}

/**
 * Builds the brightly illuminated, human-scale 2-story Photorealistic Mansion Interior Hall
 * directly behind the entrance portal at Z = +8.25m, featuring cream-and-gold marble,
 * Persian rugs, crystal chandeliers, burning fireplace, curved staircases, and flush doors.
 */
export function buildMansionHall(
  three: ThreeNamespace,
  materials: MansionInteriorMaterialBundle,
  options?: {
    readonly floorOffsetY?: number;
    readonly ReflectorCtor?: ReflectorConstructor;
    readonly reflectorResolution?: number;
  }
): MansionHallHandle {
  const floorOffsetY = options?.floorOffsetY ?? 0;
  const group = new three.Group();
  group.name = 'photorealistic-mansion-hall';
  group.position.y = floorOffsetY;
  const interiorLightsGroup = new three.Group();
  interiorLightsGroup.name = 'mansion-interior-lights';
  group.add(interiorLightsGroup);

  // Clean modular prop anchor groups so custom .glb furniture props can swap cleanly later
  const sofaLoungeAnchor = new three.Group();
  sofaLoungeAnchor.name = 'sofaLoungeAnchor';
  const fireplaceAnchor = new three.Group();
  fireplaceAnchor.name = 'fireplaceAnchor';
  const chandelierAnchor = new three.Group();
  chandelierAnchor.name = 'chandelierAnchor';
  group.add(sofaLoungeAnchor, fireplaceAnchor, chandelierAnchor);

  const wallParts: MergeGeometryPart[] = [];
  const walnutParts: MergeGeometryPart[] = [];
  const brassParts: MergeGeometryPart[] = [];
  const ironParts: MergeGeometryPart[] = [];
  const roseParts: MergeGeometryPart[] = [];
  const emeraldParts: MergeGeometryPart[] = [];
  const crystalParts: MergeGeometryPart[] = [];
  const bulbParts: MergeGeometryPart[] = [];
  const windowParts: MergeGeometryPart[] = [];
  const walkableColliderParts: MergeGeometryPart[] = [];
  const obstacleColliderParts: MergeGeometryPart[] = [];

  // 1. Real-Time Planar Floor Mirror (Reflector) + Inlaid Calacatta Marble Floor (Z = +2.90 -> -24.10, Y = 0)
  const floorLength = 27.0;
  const floorCenterZ = -10.6;
  const floorGeo = new three.PlaneGeometry(24, floorLength, 2, 2);
  const floorMesh = new three.Mesh(floorGeo, materials.inlaidFloorMarble);
  floorMesh.rotation.x = -Math.PI * 0.5;
  floorMesh.position.set(0, 0.003, floorCenterZ);
  floorMesh.receiveShadow = true;
  group.add(floorMesh);

  let floorReflector: InstanceType<ReflectorConstructor> | null = null;
  if (options?.ReflectorCtor) {
    const refSize = options.reflectorResolution ?? 512;
    const refGeo = new three.PlaneGeometry(24, floorLength);
    floorReflector = new options.ReflectorCtor(refGeo, {
      clipBias: 0.003,
      textureWidth: refSize,
      textureHeight: refSize,
      color: 0x5c554c,
    });
    floorReflector.rotation.x = -Math.PI * 0.5;
    floorReflector.position.set(0, -0.004, floorCenterZ);
    group.add(floorReflector);
  }

  // Plush Persian Rugs under lounge & grand hall axis
  const loungeCarpetMesh = new three.Mesh(
    new three.BoxGeometry(7.8, 0.025, 8.8),
    materials.persianCarpet
  );
  loungeCarpetMesh.position.set(6.4, 0.015, -3.8);
  loungeCarpetMesh.receiveShadow = true;
  const runnerCarpetMesh = new three.Mesh(
    new three.BoxGeometry(4.4, 0.025, 19.5),
    materials.persianCarpet
  );
  runnerCarpetMesh.position.set(0, 0.015, -12.6);
  runnerCarpetMesh.receiveShadow = true;
  group.add(loungeCarpetMesh, runnerCarpetMesh);

  // 2. Architectural Hall Shell Walls (Front Entrance Wall flush at Z = +2.84m matching exterior.glb archway)
  const frontWallShape = new three.Shape();
  frontWallShape.moveTo(-12.0, 0);
  frontWallShape.lineTo(12.0, 0);
  frontWallShape.lineTo(12.0, 9.6);
  frontWallShape.lineTo(-12.0, 9.6);
  frontWallShape.closePath();
  frontWallShape.holes.push(createArchPath(three, 1.85, 3.45, 5.15, 0));

  wallParts.push({
    geometry: new three.ExtrudeGeometry(frontWallShape, {
      depth: 0.36,
      bevelEnabled: false,
      curveSegments: 16,
    }),
    matrix: composeMatrix(three, 0, 0, 2.52),
  });

  // Left, Right & Back Interior Walls + Vaulted Skylight Coffered Ceiling (Y = 9.6m)
  wallParts.push({
    geometry: new three.BoxGeometry(0.45, 9.6, floorLength + 0.5),
    matrix: composeMatrix(three, -12.0, 4.8, floorCenterZ),
  });
  wallParts.push({
    geometry: new three.BoxGeometry(0.45, 9.6, floorLength + 0.5),
    matrix: composeMatrix(three, 12.0, 4.8, floorCenterZ),
  });
  wallParts.push({
    geometry: new three.BoxGeometry(24.4, 9.6, 0.45),
    matrix: composeMatrix(three, 0, 4.8, -24.05),
  });
  wallParts.push({
    geometry: new three.BoxGeometry(24.4, 0.4, floorLength + 0.5),
    matrix: composeMatrix(three, 0, 9.7, floorCenterZ),
  });

  // Front wall obstacle wings leaving x: [-1.85..+1.85] doorway open
  obstacleColliderParts.push(
    { geometry: new three.BoxGeometry(10.1, 9.0, 0.6), matrix: composeMatrix(three, -6.9, 4.5, 2.75) },
    { geometry: new three.BoxGeometry(10.1, 9.0, 0.6), matrix: composeMatrix(three, 6.9, 4.5, 2.75) },
    { geometry: new three.BoxGeometry(0.8, 9.0, floorLength), matrix: composeMatrix(three, -11.65, 4.5, floorCenterZ) },
    { geometry: new three.BoxGeometry(0.8, 9.0, floorLength), matrix: composeMatrix(three, 11.65, 4.5, floorCenterZ) },
    { geometry: new three.BoxGeometry(24.0, 9.0, 0.8), matrix: composeMatrix(three, 0, 4.5, -23.75) }
  );

  // Coffered golden ceiling beams + sunlit central clerestory skylight dome glazing
  for (const bz of [-0.5, -5.2, -10.0, -14.8, -19.6]) {
    wallParts.push({
      geometry: new three.BoxGeometry(23.6, 0.42, 0.48),
      matrix: composeMatrix(three, 0, 9.35, bz),
    });
    brassParts.push({
      geometry: new three.BoxGeometry(23.4, 0.1, 0.54),
      matrix: composeMatrix(three, 0, 9.1, bz),
    });
  }
  windowParts.push({
    geometry: new three.BoxGeometry(8.5, 0.12, 14.5),
    matrix: composeMatrix(three, 0, 9.48, -8.5),
  });

  // Tall glowing daylight clerestory windows along upper left/right walls (Y = 5.0 -> 8.2m)
  for (const side of [-1, 1] as const) {
    const wx = side * 11.72;
    for (const wz of [-2.0, -7.8, -15.8]) {
      windowParts.push({
        geometry: new three.BoxGeometry(0.1, 3.0, 2.2),
        matrix: composeMatrix(three, wx, 6.7, wz),
      });
      brassParts.push({
        geometry: new three.BoxGeometry(0.16, 3.16, 2.38),
        matrix: composeMatrix(three, wx + side * 0.04, 6.7, wz),
      });
    }
  }

  // 3. Second-Floor Wrap-Around Balcony Gallery (Deck top strictly at Y = 3.85m, soffit Y = 3.57m)
  wallParts.push({
    geometry: new three.BoxGeometry(4.8, 0.28, 15.2),
    matrix: composeMatrix(three, -9.6, 3.71, -16.4),
  });
  wallParts.push({
    geometry: new three.BoxGeometry(4.8, 0.28, 15.2),
    matrix: composeMatrix(three, 9.6, 3.71, -16.4),
  });
  wallParts.push({
    geometry: new three.BoxGeometry(14.6, 0.28, 4.8),
    matrix: composeMatrix(three, 0, 3.71, -21.6),
  });

  // Exact Walkable Balcony Deck Colliders (Y = 3.85m top)
  walkableColliderParts.push(
    { geometry: new three.BoxGeometry(4.8, 0.12, 15.2), matrix: composeMatrix(three, -9.6, 3.79, -16.4) },
    { geometry: new three.BoxGeometry(4.8, 0.12, 15.2), matrix: composeMatrix(three, 9.6, 3.79, -16.4) },
    { geometry: new three.BoxGeometry(14.6, 0.12, 4.8), matrix: composeMatrix(three, 0, 3.79, -21.6) }
  );

  // Balcony Marble Support Columns + Gilded Balustrade Handrails + Balustrade Collision Guards
  for (const side of [-1, 1] as const) {
    for (const pz of [-9.0, -14.2, -19.2]) {
      wallParts.push({
        geometry: new three.CylinderGeometry(0.22, 0.27, 3.58, 14, 1),
        matrix: composeMatrix(three, side * 7.45, 1.79, pz),
      });
      brassParts.push({
        geometry: new three.CylinderGeometry(0.32, 0.24, 0.22, 14, 1),
        matrix: composeMatrix(three, side * 7.45, 3.48, pz),
      });
    }
    walnutParts.push({
      geometry: new three.BoxGeometry(0.16, 0.1, 10.4),
      matrix: composeMatrix(three, side * 7.32, 4.83, -14.1),
    });
    brassParts.push({
      geometry: new three.BoxGeometry(0.14, 0.12, 10.4),
      matrix: composeMatrix(three, side * 7.32, 3.91, -14.1),
    });
    obstacleColliderParts.push({
      geometry: new three.BoxGeometry(0.38, 1.8, 10.4),
      matrix: composeMatrix(three, side * 7.32, 4.75, -14.1),
    });
    for (let bz = -9.1; bz >= -19.1; bz -= 0.45) {
      ironParts.push({
        geometry: new three.CylinderGeometry(0.024, 0.024, 0.9, 6, 1),
        matrix: composeMatrix(three, side * 7.32, 4.37, bz),
      });
    }
  }
  // Front wing ends of balcony + Rear Mezzanine Bridge Railing
  walnutParts.push({
    geometry: new three.BoxGeometry(14.7, 0.1, 0.16),
    matrix: composeMatrix(three, 0, 4.83, -19.22),
  });
  obstacleColliderParts.push({
    geometry: new three.BoxGeometry(14.7, 1.8, 0.38),
    matrix: composeMatrix(three, 0, 4.75, -19.22),
  });
  for (let bx = -7.1; bx <= 7.1; bx += 0.48) {
    ironParts.push({
      geometry: new three.CylinderGeometry(0.024, 0.024, 0.9, 6, 1),
      matrix: composeMatrix(three, bx, 4.37, -19.22),
    });
  }

  // 4. Twin Sweeping Curved Grand Staircases (Y = 0.0 -> 3.85m, with continuous overlapping step colliders!)
  const leftStairCurve = new three.CatmullRomCurve3([
    new three.Vector3(-4.4, 0.0, 0.2),
    new three.Vector3(-7.7, 1.16, -2.0),
    new three.Vector3(-9.5, 2.58, -5.8),
    new three.Vector3(-9.4, 3.85, -9.8),
  ]);
  const stairSamplePos = new three.Vector3();
  const stairSampleTan = new three.Vector3();
  const stairStepCount = 24;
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

      // Visible Marble tread + gilded nosing strip
      wallParts.push({
        geometry: new three.BoxGeometry(2.25, 0.18, 0.58),
        matrix: composeMatrix(three, sx, sy + 0.08, sz, sYaw),
      });
      // Overlapping invisible walkable collider box ensuring smooth raycast climbs on every curved step
      walkableColliderParts.push({
        geometry: new three.BoxGeometry(2.55, 0.16, 0.92),
        matrix: composeMatrix(three, sx, sy + 0.09, sz, sYaw),
      });

      brassParts.push({
        geometry: new three.BoxGeometry(2.28, 0.04, 0.08),
        matrix: composeMatrix(
          three,
          sx - Math.sin(sYaw) * 0.25,
          sy + 0.16,
          sz - Math.cos(sYaw) * 0.25,
          sYaw
        ),
      });
      if (i % 4 === 0 && i > 0 && i < stairStepCount && sy > 0.25) {
        wallParts.push({
          geometry: new three.BoxGeometry(2.05, sy, 0.45),
          matrix: composeMatrix(three, sx, sy * 0.5, sz, sYaw),
        });
      }
      const balX = sx + rightX * (side === -1 ? -1.04 : 1.04);
      const balZ = sz + rightZ * (side === -1 ? -1.04 : 1.04);
      const outX = sx + rightX * (side === -1 ? 1.15 : -1.15);
      const outZ = sz + rightZ * (side === -1 ? 1.15 : -1.15);
      ironParts.push({
        geometry: new three.CylinderGeometry(0.028, 0.032, 0.95, 6, 1),
        matrix: composeMatrix(three, balX, sy + 0.62, balZ),
      });
      walnutParts.push({
        geometry: new three.BoxGeometry(0.14, 0.1, 0.62),
        matrix: composeMatrix(three, balX, sy + 1.08, balZ, sYaw),
      });
      // Balustrade guard collider strips along stair edges (leave i = 0 mouth clear for easy entry)
      if (i >= 1) {
        obstacleColliderParts.push({
          geometry: new three.BoxGeometry(0.28, 2.2, 0.72),
          matrix: composeMatrix(three, balX, sy + 1.1, balZ, sYaw),
        });
        obstacleColliderParts.push({
          geometry: new three.BoxGeometry(0.28, 2.2, 0.72),
          matrix: composeMatrix(three, outX, sy + 1.1, outZ, sYaw),
        });
      }
    }
  }

  // 5. Dual Central Grand Crystal Chandeliers + 4 Flanking Balcony Chandeliers
  const chandelierSpots: readonly { x: number; y: number; z: number; scale: number }[] = [
    { x: 0, y: 7.9, z: 0.4, scale: 1.4 },
    { x: 0, y: 7.9, z: -10.2, scale: 1.25 },
    { x: -9.5, y: 7.6, z: -14.2, scale: 0.72 },
    { x: 9.5, y: 7.6, z: -14.2, scale: 0.72 },
    { x: -5.2, y: 7.7, z: -19.2, scale: 0.78 },
    { x: 5.2, y: 7.7, z: -19.2, scale: 0.78 },
  ];

  for (const ch of chandelierSpots) {
    const sc = ch.scale;
    brassParts.push({
      geometry: new three.CylinderGeometry(0.035 * sc, 0.035 * sc, 2.1 * sc, 8, 1),
      matrix: composeMatrix(three, ch.x, ch.y + 0.9 * sc, ch.z),
    });

    for (const ring of [
      { r: 1.15 * sc, dy: -0.25 * sc, bulbs: 12 },
      { r: 0.72 * sc, dy: -0.68 * sc, bulbs: 8 },
      { r: 0.34 * sc, dy: -1.08 * sc, bulbs: 4 },
    ]) {
      const hoop = new three.TorusGeometry(ring.r, 0.042 * sc, 8, 24);
      hoop.rotateX(Math.PI * 0.5);
      brassParts.push({
        geometry: hoop,
        matrix: composeMatrix(three, ch.x, ch.y + ring.dy, ch.z),
      });
      for (let b = 0; b < ring.bulbs; b += 1) {
        const ang = (b / ring.bulbs) * Math.PI * 2;
        const bx = ch.x + Math.cos(ang) * ring.r;
        const bz = ch.z + Math.sin(ang) * ring.r;
        bulbParts.push({
          geometry: new three.SphereGeometry(0.075 * sc, 8, 8),
          matrix: composeMatrix(three, bx, ch.y + ring.dy + 0.12 * sc, bz),
        });
        crystalParts.push({
          geometry: new three.OctahedronGeometry(0.085 * sc, 0),
          matrix: composeMatrix(three, bx, ch.y + ring.dy - 0.16 * sc, bz, 0, 0, 0, 0.7, 1.8, 0.7),
        });
      }
    }
  }

  // 6. Right-Wall Cozy Fireplace + Ornate Gold Wall Mirror + Animated Flames & Embers
  const fpX = 11.45;
  const fpZ = -3.8;
  // Marble surround mantel & hearth apron
  wallParts.push({
    geometry: new three.BoxGeometry(0.85, 0.14, 3.2),
    matrix: composeMatrix(three, fpX - 0.25, 0.07, fpZ),
  });
  wallParts.push({
    geometry: new three.BoxGeometry(0.65, 1.55, 0.42),
    matrix: composeMatrix(three, fpX, 0.85, fpZ - 1.15),
  });
  wallParts.push({
    geometry: new three.BoxGeometry(0.65, 1.55, 0.42),
    matrix: composeMatrix(three, fpX, 0.85, fpZ + 1.15),
  });
  wallParts.push({
    geometry: new three.BoxGeometry(0.75, 0.32, 2.95),
    matrix: composeMatrix(three, fpX, 1.72, fpZ),
  });
  walnutParts.push({
    geometry: new three.BoxGeometry(0.82, 0.12, 3.15),
    matrix: composeMatrix(three, fpX, 1.92, fpZ),
  });
  // Gilded arched mantel mirror
  brassParts.push({
    geometry: new three.BoxGeometry(0.14, 1.85, 2.2),
    matrix: composeMatrix(three, fpX + 0.26, 2.95, fpZ),
  });
  windowParts.push({
    geometry: new three.BoxGeometry(0.08, 1.62, 1.96),
    matrix: composeMatrix(three, fpX + 0.21, 2.95, fpZ),
  });
  // Dark firebox & charred logs
  ironParts.push({
    geometry: new three.BoxGeometry(0.45, 1.4, 1.88),
    matrix: composeMatrix(three, fpX + 0.18, 0.78, fpZ),
  });
  walnutParts.push({
    geometry: new three.CylinderGeometry(0.09, 0.1, 1.1, 8, 1),
    matrix: composeMatrix(three, fpX - 0.06, 0.26, fpZ, 0.18, Math.PI * 0.5),
  });
  walnutParts.push({
    geometry: new three.CylinderGeometry(0.08, 0.09, 0.95, 8, 1),
    matrix: composeMatrix(three, fpX - 0.08, 0.34, fpZ + 0.14, -0.24, Math.PI * 0.5),
  });

  // Animated crackling firelight shader quad inside firebox
  const fireUniforms = { uTime: { value: 0 } };
  const fireGeo = new three.PlaneGeometry(1.45, 1.15, 1, 1);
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

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }

      void main() {
        vec2 p = vUv;
        float sway = sin(uTime * 5.2 + p.y * 6.0) * 0.08 * p.y;
        float n = noise(vec2((p.x + sway) * 5.5, p.y * 4.5 - uTime * 3.4));
        float shape = (1.0 - p.y) * smoothstep(0.54, 0.05, abs(p.x - 0.5 + sway));
        float intensity = clamp((shape * 1.45 + n * 0.55 - 0.35) * 1.6, 0.0, 1.0);
        vec3 ember = vec3(0.95, 0.25, 0.04);
        vec3 flame = vec3(1.0, 0.68, 0.16);
        vec3 core = vec3(1.0, 0.94, 0.72);
        vec3 col = mix(ember, flame, smoothstep(0.15, 0.6, intensity));
        col = mix(col, core, smoothstep(0.6, 0.95, intensity));
        gl_FragColor = vec4(col * 1.4, intensity * smoothstep(0.0, 0.16, p.y));
      }
    `,
  });
  const fireMesh = new three.Mesh(fireGeo, fireMat);
  fireMesh.rotation.y = -Math.PI * 0.5;
  fireMesh.position.set(fpX - 0.12, 0.72, fpZ);
  group.add(fireMesh);

  // 7. Human-Scale Vintage Lounge Furniture (below 1.65m eye height, warm walnut + velvet)
  // Main 3-seat vintage sofa at (x = 4.6, z = -3.8) facing +X fireplace
  walnutParts.push({
    geometry: new three.BoxGeometry(0.95, 0.24, 2.75),
    matrix: composeMatrix(three, 4.6, 0.22, -3.8),
  });
  walnutParts.push({
    geometry: new three.BoxGeometry(0.18, 0.85, 2.82),
    matrix: composeMatrix(three, 4.18, 0.58, -3.8),
  });
  roseParts.push({
    geometry: new three.BoxGeometry(0.76, 0.18, 2.52),
    matrix: composeMatrix(three, 4.65, 0.42, -3.8),
  });
  roseParts.push({
    geometry: new three.BoxGeometry(0.22, 0.52, 2.52),
    matrix: composeMatrix(three, 4.3, 0.72, -3.8, 0, 0, -0.08),
  });
  for (const armZ of [-5.12, -2.48]) {
    walnutParts.push({
      geometry: new three.BoxGeometry(0.92, 0.48, 0.18),
      matrix: composeMatrix(three, 4.6, 0.48, armZ),
    });
  }

  // Two Vintage Wingback Armchairs angled nicely toward hearth
  for (const chair of [
    { x: 7.0, z: -1.15, rotY: 2.55 },
    { x: 7.0, z: -6.45, rotY: 0.58 },
  ]) {
    const sinC = Math.sin(chair.rotY);
    const cosC = Math.cos(chair.rotY);
    walnutParts.push({
      geometry: new three.BoxGeometry(0.88, 0.22, 0.88),
      matrix: composeMatrix(three, chair.x, 0.22, chair.z, chair.rotY),
    });
    emeraldParts.push({
      geometry: new three.BoxGeometry(0.78, 0.16, 0.78),
      matrix: composeMatrix(three, chair.x, 0.41, chair.z, chair.rotY),
    });
    emeraldParts.push({
      geometry: new three.BoxGeometry(0.8, 0.56, 0.2),
      matrix: composeMatrix(three, chair.x - sinC * 0.32, 0.72, chair.z - cosC * 0.32, chair.rotY),
    });
    walnutParts.push({
      geometry: new three.BoxGeometry(0.84, 0.62, 0.12),
      matrix: composeMatrix(three, chair.x - sinC * 0.42, 0.68, chair.z - cosC * 0.42, chair.rotY),
    });
  }

  // Oval Walnut & Brass Coffee Table + Crystal Decanter Set (x = 7.1, z = -3.8)
  walnutParts.push({
    geometry: new three.CylinderGeometry(0.82, 0.82, 0.08, 18, 1),
    matrix: composeMatrix(three, 7.1, 0.44, -3.8, 0, 0, 0, 0.82, 1, 1.35),
  });
  brassParts.push({
    geometry: new three.CylinderGeometry(0.14, 0.32, 0.4, 10, 1),
    matrix: composeMatrix(three, 7.1, 0.21, -3.8),
  });
  crystalParts.push({
    geometry: new three.CylinderGeometry(0.06, 0.1, 0.24, 10, 1),
    matrix: composeMatrix(three, 7.1, 0.6, -3.6),
  });
  bulbParts.push({
    geometry: new three.SphereGeometry(0.06, 8, 8),
    matrix: composeMatrix(three, 7.1, 0.56, -4.0),
  });

  // Two Turned Side Lamp Tables flanking Sofa
  for (const lz of [-5.8, -1.8]) {
    walnutParts.push({
      geometry: new three.CylinderGeometry(0.32, 0.32, 0.06, 12, 1),
      matrix: composeMatrix(three, 4.6, 0.66, lz),
    });
    walnutParts.push({
      geometry: new three.CylinderGeometry(0.06, 0.16, 0.64, 8, 1),
      matrix: composeMatrix(three, 4.6, 0.33, lz),
    });
    brassParts.push({
      geometry: new three.CylinderGeometry(0.04, 0.08, 0.32, 8, 1),
      matrix: composeMatrix(three, 4.6, 0.85, lz),
    });
    windowParts.push({
      geometry: new three.CylinderGeometry(0.14, 0.22, 0.28, 12, 1),
      matrix: composeMatrix(three, 4.6, 1.12, lz),
    });
  }

  // 8. All 9 Flush Architectural Recessed Doors (5 Ground + 4 Upper Balcony, ZERO floating portals!)
  const flushDoorArchShape = new three.Shape();
  flushDoorArchShape.moveTo(-1.12, 0);
  flushDoorArchShape.lineTo(1.12, 0);
  flushDoorArchShape.lineTo(1.12, 3.1);
  flushDoorArchShape.lineTo(-1.12, 3.1);
  flushDoorArchShape.closePath();
  flushDoorArchShape.holes.push(createArchPath(three, 0.78, 1.92, 2.92, 0));

  for (const door of HALL_DOOR_PLACEMENTS) {
    const s = door.scale;
    const sinD = Math.sin(door.rotY);
    const cosD = Math.cos(door.rotY);

    if (door.yBase > 0.01 && door.yBase < 1.0) {
      // Raised marble threshold sill for Act III terminus
      wallParts.push({
        geometry: new three.BoxGeometry(2.85 * s, door.yBase + 0.04, 0.9 * s),
        matrix: composeMatrix(
          three,
          door.x + sinD * (0.28 * s),
          door.yBase * 0.5,
          door.z + cosD * (0.28 * s),
          door.rotY
        ),
      });
    }

    // Thick flush marble architrave jamb extruded cleanly from the interior wall face
    wallParts.push({
      geometry: new three.ExtrudeGeometry(flushDoorArchShape, {
        depth: 0.32,
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.03,
        bevelSegments: 1,
        curveSegments: 12,
      }),
      matrix: composeMatrix(
        three,
        door.x - sinD * (0.06 * s),
        door.yBase,
        door.z - cosD * (0.06 * s),
        door.rotY,
        0,
        0,
        s,
        s,
        s
      ),
    });

    // Brass arch highlight rim + cornice crown directly flush on door surround
    brassParts.push({
      geometry: new three.TorusGeometry(0.84, 0.048, 8, 18, Math.PI),
      matrix: composeMatrix(
        three,
        door.x + sinD * (0.28 * s),
        door.yBase + 1.96 * s,
        door.z + cosD * (0.28 * s),
        door.rotY,
        0,
        0,
        s,
        s,
        s
      ),
    });
    brassParts.push({
      geometry: new three.BoxGeometry(2.38, 0.12, 0.42),
      matrix: composeMatrix(
        three,
        door.x + sinD * (0.1 * s),
        door.yBase + 3.12 * s,
        door.z + cosD * (0.1 * s),
        door.rotY,
        0,
        0,
        s,
        s,
        s
      ),
    });
  }

  // Add fireplace hearth collider + shadow-receiving batched meshes + modular anchor attachments
  obstacleColliderParts.push({
    geometry: new three.BoxGeometry(1.4, 2.4, 3.4),
    matrix: composeMatrix(three, fpX - 0.1, 1.2, fpZ),
  });
  fireplaceAnchor.add(fireMesh);
  sofaLoungeAnchor.position.set(6.4, 0, -3.8);
  chandelierAnchor.position.set(0, 7.9, 0.4);

  const wallMesh = new three.Mesh(mergeStaticGeometries(three, wallParts), materials.creamMarbleWall);
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;
  const walnutMesh = new three.Mesh(mergeStaticGeometries(three, walnutParts), materials.carvedWalnut);
  walnutMesh.castShadow = true;
  walnutMesh.receiveShadow = true;
  const brassMesh = new three.Mesh(mergeStaticGeometries(three, brassParts), materials.brushedBrass);
  const ironMesh = new three.Mesh(mergeStaticGeometries(three, ironParts), materials.wroughtIron);
  const roseMesh = new three.Mesh(mergeStaticGeometries(three, roseParts), materials.velvetRose);
  roseMesh.castShadow = true;
  const emeraldMesh = new three.Mesh(mergeStaticGeometries(three, emeraldParts), materials.velvetEmerald);
  emeraldMesh.castShadow = true;
  const crystalMesh = new three.Mesh(mergeStaticGeometries(three, crystalParts), materials.chandelierCrystal);
  const bulbMesh = new three.Mesh(mergeStaticGeometries(three, bulbParts), materials.warmBulbEmissive);
  const windowMesh = new three.Mesh(mergeStaticGeometries(three, windowParts), materials.daylightGlass);

  group.add(
    wallMesh,
    walnutMesh,
    brassMesh,
    ironMesh,
    roseMesh,
    emeraldMesh,
    crystalMesh,
    bulbMesh,
    windowMesh
  );

  // Off-graph merged physics colliders (0 extra draw calls)
  const physicsDummyMat = new three.MeshBasicMaterial();
  const walkableColliderMesh = new three.Mesh(
    mergeStaticGeometries(three, walkableColliderParts),
    physicsDummyMat
  );
  walkableColliderMesh.position.y = floorOffsetY;
  walkableColliderMesh.updateMatrixWorld(true);

  const obstacleColliderMesh = new three.Mesh(
    mergeStaticGeometries(three, obstacleColliderParts),
    physicsDummyMat
  );
  obstacleColliderMesh.position.y = floorOffsetY;
  obstacleColliderMesh.updateMatrixWorld(true);

  // 9. Calibrated Rich Architectural Lighting + PCFSoftShadowMap on Grand Chandelier
  const hallHemi = new three.HemisphereLight(0xfbe8cc, 0x624e38, 0.48);
  const frontChandelierLight = new three.PointLight(0xffe1b5, 11.5, 30, 1.5);
  frontChandelierLight.position.set(0, 6.8, -0.4);
  frontChandelierLight.castShadow = true;
  frontChandelierLight.shadow.mapSize.set(1024, 1024);
  frontChandelierLight.shadow.bias = -0.0008;
  const backHallLight = new three.PointLight(0xffe4c2, 10.5, 28, 1.5);
  backHallLight.position.set(0, 6.8, -14.5);
  const fireplacePointLight = new three.PointLight(0xff8c2b, 10.5, 14, 1.6);
  fireplacePointLight.position.set(fpX - 0.8, 1.0, fpZ);
  interiorLightsGroup.add(hallHemi, frontChandelierLight, backHallLight, fireplacePointLight);

  // 10. Recessed Door Sanctuary Portal Backings (1 batched draw call)
  const doorGlowValues = new Array<number>(HALL_DOOR_PLACEMENTS.length).fill(0.28);
  const portalUniforms = {
    uTime: { value: 0 },
    uDoorGlows: { value: doorGlowValues },
  };
  const portalGeo = createDoorPortalBackingsGeo(three, HALL_DOOR_PLACEMENTS);
  const portalMat = new three.ShaderMaterial({
    transparent: true,
    uniforms: portalUniforms,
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
      uniform float uTime;
      uniform float uDoorGlows[9];

      void main() {
        int idx = int(clamp(floor(vSlot + 0.5), 0.0, 8.0));
        float glow = 0.28;
        if (idx == 0) glow = uDoorGlows[0];
        else if (idx == 1) glow = uDoorGlows[1];
        else if (idx == 2) glow = uDoorGlows[2];
        else if (idx == 3) glow = uDoorGlows[3];
        else if (idx == 4) glow = uDoorGlows[4];
        else if (idx == 5) glow = uDoorGlows[5];
        else if (idx == 6) glow = uDoorGlows[6];
        else if (idx == 7) glow = uDoorGlows[7];
        else if (idx == 8) glow = uDoorGlows[8];

        float archY = clamp((vUv.y - 0.64) / 0.36, 0.0, 1.0);
        float halfW = pow(max(0.0, 1.0 - archY * archY), 0.55) * 0.49;
        float alpha = 1.0 - smoothstep(halfW - 0.03, halfW + 0.015, abs(vUv.x - 0.5));
        if (alpha < 0.01) discard;

        vec2 c = vec2((vUv.x - 0.5) * 1.4, (vUv.y - 0.44) * 1.15);
        float rad = exp(-dot(c, c) * 3.0);
        vec3 warmCream = vec3(0.95, 0.82, 0.58);
        vec3 amberDepth = vec3(0.18, 0.14, 0.11);
        vec3 col = mix(amberDepth, warmCream, rad * (0.42 + 0.48 * glow));
        float flicker = 0.96 + 0.04 * sin(uTime * 2.2 + vSlot);
        gl_FragColor = vec4(col * flicker, 0.98 * alpha);
      }
    `,
  });
  group.add(new three.Mesh(portalGeo, portalMat));

  // 11. Articulated Carved Walnut & Brass Double Shutters across all 9 flush doors (2 instanced draw calls)
  const shutterGeo = new three.BoxGeometry(0.76, 2.84, 0.12);
  const shutterInstanced = new three.InstancedMesh(
    shutterGeo,
    materials.carvedWalnut,
    HALL_DOOR_PLACEMENTS.length * 2
  );
  shutterInstanced.frustumCulled = false;

  const knobGeo = new three.OctahedronGeometry(0.11, 0);
  const knobInstanced = new three.InstancedMesh(
    knobGeo,
    materials.brushedBrass,
    HALL_DOOR_PLACEMENTS.length * 2
  );
  knobInstanced.frustumCulled = false;
  group.add(shutterInstanced, knobInstanced);

  const shutterDummy = new three.Object3D();
  const knobDummy = new three.Object3D();
  const doorOpenState = new Array<number>(HALL_DOOR_PLACEMENTS.length).fill(0);
  let activeFocusedActId: string | null = null;

  function applyDoorShutters(slotIndex: number, openProgress: number): void {
    const door = HALL_DOOR_PLACEMENTS[slotIndex]!;
    const s = door.scale;
    const swingAngle = openProgress * 1.48;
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

      knobDummy.position.set(
        hx + cosL * localMidX + sinL * (0.08 * s),
        door.yBase + 1.32 * s,
        hz - sinL * localMidX + cosL * (0.08 * s)
      );
      knobDummy.rotation.set(0, leafYaw, 0);
      knobDummy.scale.setScalar(s);
      knobDummy.updateMatrix();
      knobInstanced.setMatrixAt(slotIndex * 2 + leafIdx, knobDummy.matrix);
    }
    shutterInstanced.instanceMatrix.needsUpdate = true;
    knobInstanced.instanceMatrix.needsUpdate = true;
  }

  for (let i = 0; i < HALL_DOOR_PLACEMENTS.length; i += 1) {
    applyDoorShutters(i, 0);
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

  const anchors: MansionHallDoorSpec[] = HALL_DOOR_PLACEMENTS.map((p, slotIndex) => {
    const sinR = Math.sin(p.rotY);
    const cosR = Math.cos(p.rotY);
    const standOff = p.isUpperFloor ? 3.2 : 4.2 * p.scale;
    const eyeY = floorOffsetY + (p.isUpperFloor ? 5.45 : 1.65);
    return {
      actId: p.actId,
      titleUrdu: p.titleUrdu,
      isUpperFloor: p.isUpperFloor,
      rotY: p.rotY,
      slotIndex,
      worldPosition: [p.x, floorOffsetY + p.yBase + 1.75 * p.scale, p.z] as const,
      focusTarget: [
        Number((p.x + sinR * standOff).toFixed(2)),
        eyeY,
        Number((p.z + cosR * standOff).toFixed(2)),
      ] as const,
    };
  });

  const projTmp = new three.Vector3();

  function setStencilMasked(enabled: boolean): void {
    materials.setInteriorStencilEnabled(enabled);
    const targetMats: THREE.Material[] = [portalMat, plaqueMat, fireMat];
    if (floorReflector) {
      targetMats.push(floorReflector.material as THREE.Material);
    }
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
      obj.renderOrder = targetOrder;
    });
  }

  function refreshUniformStates(): void {
    for (let i = 0; i < HALL_DOOR_PLACEMENTS.length; i += 1) {
      const p = HALL_DOOR_PLACEMENTS[i]!;
      const openVal = doorOpenState[i] ?? 0;
      if (activeFocusedActId === null) {
        focusWeights[i] = 1.0;
        doorGlowValues[i] = 0.28 + openVal * 0.72;
      } else if (p.actId === activeFocusedActId) {
        focusWeights[i] = 1.25;
        doorGlowValues[i] = 0.55 + openVal * 0.65;
      } else {
        focusWeights[i] = 0.65;
        doorGlowValues[i] = 0.16 + openVal * 0.5;
      }
    }
  }

  function setDoorOpenProgress(actId: string, progress: number): void {
    const idx = HALL_DOOR_PLACEMENTS.findIndex((p) => p.actId === actId);
    if (idx < 0) return;
    const clamped = Math.max(0, Math.min(1, progress));
    if (Math.abs((doorOpenState[idx] ?? 0) - clamped) < 0.0005) return;
    doorOpenState[idx] = clamped;
    applyDoorShutters(idx, clamped);
    refreshUniformStates();
  }

  function setFocusedDoor(actId: string | null): void {
    activeFocusedActId = actId;
    refreshUniformStates();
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

  function update(elapsedSec: number): void {
    fireUniforms.uTime.value = elapsedSec;
    portalUniforms.uTime.value = elapsedSec;
    plaqueUniforms.uTime.value = elapsedSec;

    // Warm crackling firelight flicker on fireplace hearth & sofa lounge
    const flicker =
      Math.sin(elapsedSec * 7.2) * 2.4 +
      Math.cos(elapsedSec * 12.6) * 1.4 +
      Math.sin(elapsedSec * 3.1) * 1.8;
    fireplacePointLight.intensity = 16 + flicker;
  }

  function dispose(): void {
    floorReflector?.dispose();
    plaqueTexture.dispose();
    plaqueGeo.dispose();
    plaqueMat.dispose();
    portalGeo.dispose();
    portalMat.dispose();
    fireGeo.dispose();
    fireMat.dispose();
    shutterGeo.dispose();
    knobGeo.dispose();
    hitGeo.dispose();
    hitMat.dispose();
    walkableColliderMesh.geometry.dispose();
    obstacleColliderMesh.geometry.dispose();
    physicsDummyMat.dispose();
  }

  return {
    group,
    interiorLightsGroup,
    propAnchors: {
      sofaLoungeAnchor,
      fireplaceAnchor,
      chandelierAnchor,
    },
    getWingDoorWorldAnchors: () => anchors,
    getRaycastHitMeshes: () => doorHitMeshes,
    getWalkableObjects: () => [floorMesh, walkableColliderMesh],
    getObstacleObjects: () => [obstacleColliderMesh],
    getDoorDepthSpreadZ: () => Number(DOOR_DEPTH_SPREAD_Z.toFixed(2)),
    getLeftStairSample(t: number, outPos: THREE.Vector3, outTangent: THREE.Vector3) {
      const ct = Math.max(0, Math.min(1, t));
      leftStairCurve.getPointAt(ct, outPos);
      outPos.y += floorOffsetY;
      leftStairCurve.getTangentAt(ct, outTangent);
    },
    getLeftStairBaseWorld: () => [-4.4, floorOffsetY, 0.2] as const,
    getLeftStairTopWorld: () => [-9.4, floorOffsetY + 3.85, -9.8] as const,
    countVisibleWingDoors,
    setWingDoorNamesCanvases,
    setDoorOpenProgress,
    setFocusedDoor,
    setStencilMasked,
    update,
    dispose,
  };
}
