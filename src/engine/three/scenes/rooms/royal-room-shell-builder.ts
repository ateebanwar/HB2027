import type * as THREE from 'three';
import type { ThreeNamespace } from '../../loader';
import type { MansionInteriorMaterialBundle } from '../../materials/mansion-interior-materials';
import {
  createCarvedDoorLeafGeometry,
  createDoorHardwareGeometry,
} from '../../utils/carved-door-geometry';
import { mergeStaticGeometries, type MergeGeometryPart } from '../../utils/geometry-merge';
import {
  SUITE_DEPTH,
  SUITE_HEIGHT,
  SUITE_LATERAL_OFFSETS,
  SUITE_WIDTH,
  computeSuiteWalkBounds,
  type HallDoorPlacement,
  type WallTapTargetSpec,
} from '../mansion-layout';
import type { MansionSingleRoomHandle } from '../mansion-rooms-builder';

export interface RoomShellShadowSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
  readonly d: number;
  readonly rotY: number;
  readonly isRect: number;
  readonly opacity: number;
}

export interface RoyalRoomShellOptions {
  readonly floorOffsetY?: number;
  readonly shadowMapSize?: number;
  readonly useMarbleFloor?: boolean;
  readonly upperWallColorHex?: number;
  readonly dadoColorHex?: number;
  readonly customWallMat?: THREE.Material;
  readonly customCeilingMat?: THREE.Material;
}

export interface RoyalRoomShellContext {
  readonly group: THREE.Group;
  readonly suiteOriginMat: THREE.Matrix4;
  readonly doorFrameMat: THREE.Matrix4;
  readonly halfW: number;
  readonly midZ: number;
  readonly suiteH: number;
  readonly doorLocalXInSuite: number;
  readonly worldRoomFloorY: number;
  readonly wallParts: MergeGeometryPart[];
  readonly ceilingParts: MergeGeometryPart[];
  readonly wainscotParts: MergeGeometryPart[];
  readonly moldingParts: MergeGeometryPart[];
  readonly goldTrimParts: MergeGeometryPart[];
  readonly carraraParts: MergeGeometryPart[];
  readonly floorParts: MergeGeometryPart[];
  readonly rugParts: MergeGeometryPart[];
  readonly walnutParts: MergeGeometryPart[];
  readonly leatherParts: MergeGeometryPart[];
  readonly velvetRoseParts: MergeGeometryPart[];
  readonly velvetEmeraldParts: MergeGeometryPart[];
  readonly velvetSapphireParts: MergeGeometryPart[];
  readonly brassParts: MergeGeometryPart[];
  readonly coveParts: MergeGeometryPart[];
  readonly crystalParts: MergeGeometryPart[];
  readonly palmParts: MergeGeometryPart[];
  readonly walkableParts: MergeGeometryPart[];
  readonly obstacleParts: MergeGeometryPart[];
  readonly wallTapHitMeshes: THREE.Mesh[];
  readonly wallTapTargets: WallTapTargetSpec[];
  readonly tapBoxGeo: THREE.BoxGeometry;
  readonly wallTapHitMat: THREE.MeshBasicMaterial;
  composeMat(
    x: number,
    y: number,
    z: number,
    rotY?: number,
    rotX?: number,
    rotZ?: number,
    sx?: number,
    sy?: number,
    sz?: number
  ): THREE.Matrix4;
  pushShadow(
    lx: number,
    ly: number,
    lz: number,
    w: number,
    d: number,
    rotY: number,
    isRect: number,
    opacity: number
  ): void;
  pushPlanter(lx: number, lz: number): void;
  trackGeometry(geo: THREE.BufferGeometry): void;
  finalize(onCustomDispose?: () => void): MansionSingleRoomHandle;
}

function makeComposedMat(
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

function buildContactShadowsGeo(
  three: ThreeNamespace,
  specs: readonly RoomShellShadowSpec[]
): THREE.BufferGeometry {
  const geo = new three.BufferGeometry();
  const sc = specs.length;
  if (sc === 0) return geo;
  const sPos = new Float32Array(sc * 6 * 3);
  const sUv = new Float32Array(sc * 6 * 2);
  const sMeta = new Float32Array(sc * 6 * 2);
  const sCorners: readonly (readonly [number, number, number, number])[] = [
    [-0.5, -0.5, 0, 0],
    [-0.5, 0.5, 0, 1],
    [0.5, 0.5, 1, 1],
    [-0.5, -0.5, 0, 0],
    [0.5, 0.5, 1, 1],
    [0.5, -0.5, 1, 0],
  ];
  const sv = new three.Vector3();
  for (let i = 0; i < sc; i += 1) {
    const sh = specs[i]!;
    const mat = makeComposedMat(three, sh.x, sh.y, sh.z, sh.rotY, 0, 0, sh.w, 1, sh.d);
    for (let k = 0; k < 6; k += 1) {
      const [lx, lz, lu, lv] = sCorners[k]!;
      const idx = i * 6 + k;
      sv.set(lx, 0, lz).applyMatrix4(mat);
      sPos[idx * 3] = sv.x;
      sPos[idx * 3 + 1] = sv.y;
      sPos[idx * 3 + 2] = sv.z;
      sUv[idx * 2] = lu;
      sUv[idx * 2 + 1] = lv;
      sMeta[idx * 2] = sh.isRect;
      sMeta[idx * 2 + 1] = sh.opacity;
    }
  }
  geo.setAttribute('position', new three.BufferAttribute(sPos, 3));
  geo.setAttribute('uv', new three.BufferAttribute(sUv, 2));
  geo.setAttribute('aShadowMeta', new three.BufferAttribute(sMeta, 2));
  return geo;
}

/**
 * Modular Photorealistic Suite Architecture Shell Builder:
 * Provides Venetian plaster walls + extrude arched entry portal, stepped crown cornice,
 * honed marble plinths, recessed coffered ceiling + chandelier, brass planters, local exit
 * doors + sunlit hall vista, colliders, and invariant 3-light rig so specialized suites
 * (`ROOM_1` Royal Library, etc.) mount cleanly with zero WebGL shader recompilation.
 */
export function buildPhotorealisticRoomShell(
  three: ThreeNamespace,
  materials: MansionInteriorMaterialBundle,
  door: HallDoorPlacement,
  options?: RoyalRoomShellOptions
): RoyalRoomShellContext {
  const floorOffsetY = options?.floorOffsetY ?? 0;
  const group = new three.Group();
  group.name = `mansion-suite-${door.roomId}`;
  group.position.y = floorOffsetY;

  const isUpper = door.yBase > 1.0;
  const isSideDoor = Math.abs(door.x) > 8.0;
  const suiteH = SUITE_HEIGHT;
  const sinD = Math.sin(door.rotY);
  const cosD = Math.cos(door.rotY);
  const foyerDepth = isSideDoor ? 3.0 : 2.2;
  const suiteFloorRelY = isUpper ? 1.4 : 0.0;
  const worldRoomFloorY = door.yBase + suiteFloorRelY;
  const lateralX = SUITE_LATERAL_OFFSETS[door.actId] ?? 0;

  const rx = door.x - sinD * 0.28;
  const ry = door.yBase;
  const rz = door.z - cosD * 0.28;
  const doorFrameMat = makeComposedMat(three, rx, ry, rz, door.rotY);
  const suiteOriginMat = doorFrameMat
    .clone()
    .multiply(makeComposedMat(three, lateralX, suiteFloorRelY, -foyerDepth));

  const halfW = SUITE_WIDTH * 0.5;
  const midZ = -SUITE_DEPTH * 0.5;
  const doorLocalXInSuite = -lateralX;

  const wallParts: MergeGeometryPart[] = [];
  const ceilingParts: MergeGeometryPart[] = [];
  const wainscotParts: MergeGeometryPart[] = [];
  const moldingParts: MergeGeometryPart[] = [];
  const goldTrimParts: MergeGeometryPart[] = [];
  const carraraParts: MergeGeometryPart[] = [];
  const floorParts: MergeGeometryPart[] = [];
  const rugParts: MergeGeometryPart[] = [];
  const walnutParts: MergeGeometryPart[] = [];
  const leatherParts: MergeGeometryPart[] = [];
  const velvetRoseParts: MergeGeometryPart[] = [];
  const velvetEmeraldParts: MergeGeometryPart[] = [];
  const velvetSapphireParts: MergeGeometryPart[] = [];
  const brassParts: MergeGeometryPart[] = [];
  const coveParts: MergeGeometryPart[] = [];
  const crystalParts: MergeGeometryPart[] = [];
  const palmParts: MergeGeometryPart[] = [];
  const walkableParts: MergeGeometryPart[] = [];
  const obstacleParts: MergeGeometryPart[] = [];
  const shadowSpecs: RoomShellShadowSpec[] = [];
  const trackedGeometries: THREE.BufferGeometry[] = [];
  const vTmp = new three.Vector3();

  function composeLocal(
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
    return makeComposedMat(three, x, y, z, rotY, rotX, rotZ, sx, sy, sz);
  }

  function pushShadow(
    lx: number,
    ly: number,
    lz: number,
    w: number,
    d: number,
    rotY: number,
    isRect: number,
    opacity: number
  ): void {
    vTmp.set(lx, ly, lz).applyMatrix4(suiteOriginMat);
    shadowSpecs.push({
      x: vTmp.x,
      y: vTmp.y,
      z: vTmp.z,
      w,
      d,
      rotY: door.rotY + rotY,
      isRect,
      opacity,
    });
  }

  function pushPlanter(lx: number, lz: number): void {
    const baseMat = suiteOriginMat.clone().multiply(composeLocal(lx, 0, lz));
    brassParts.push(
      { geometry: new three.CylinderGeometry(0.3, 0.2, 0.42, 10, 1), matrix: baseMat.clone().multiply(composeLocal(0, 0.21, 0)) },
      { geometry: new three.TorusGeometry(0.3, 0.028, 6, 12), matrix: baseMat.clone().multiply(composeLocal(0, 0.42, 0, 0, Math.PI * 0.5)) }
    );
    for (let f = 0; f < 8; f += 1) {
      const ang = (f / 8) * Math.PI * 2;
      const tilt = 0.42 + (f % 3) * 0.16;
      const frondGeo = new three.ConeGeometry(0.13, 0.86, 4);
      frondGeo.translate(0, 0.43, 0);
      palmParts.push({
        geometry: frondGeo,
        matrix: baseMat.clone().multiply(composeLocal(Math.cos(ang) * 0.09, 0.4, Math.sin(ang) * 0.09, ang, tilt)),
      });
    }
    pushShadow(lx, 0.012, lz, 0.96, 0.96, 0, 0, 0.44);
  }

  // Foyer entrance bridge & side corridors
  if (isSideDoor && isUpper) {
    floorParts.push({
      geometry: new three.BoxGeometry(2.3, 0.16, 3.2),
      matrix: doorFrameMat.clone().multiply(composeLocal(0, -0.08, -1.5)),
    });
    wallParts.push(
      { geometry: new three.BoxGeometry(3.2, 4.4, 0.2), matrix: doorFrameMat.clone().multiply(composeLocal(-1.18, 2.2, -1.5, Math.PI * 0.5)) },
      { geometry: new three.BoxGeometry(3.2, 4.4, 0.2), matrix: doorFrameMat.clone().multiply(composeLocal(1.18, 2.2, -1.5, Math.PI * 0.5)) },
      { geometry: new three.BoxGeometry(2.5, 0.2, 3.2), matrix: doorFrameMat.clone().multiply(composeLocal(0, 4.5, -1.5)) }
    );
    obstacleParts.push(
      { geometry: new three.BoxGeometry(0.28, 4.4, 3.2), matrix: doorFrameMat.clone().multiply(composeLocal(-1.18, 2.2, -1.5)) },
      { geometry: new three.BoxGeometry(0.28, 4.4, 3.2), matrix: doorFrameMat.clone().multiply(composeLocal(1.18, 2.2, -1.5)) }
    );
    const foyerSteps = 7;
    for (let fsIdx = 0; fsIdx < foyerSteps; fsIdx += 1) {
      const sy = ((fsIdx + 1) / foyerSteps) * suiteFloorRelY;
      const sz = -0.35 - fsIdx * 0.36;
      carraraParts.push({
        geometry: new three.BoxGeometry(2.14, sy + 0.04, 0.38),
        matrix: doorFrameMat.clone().multiply(composeLocal(0, sy * 0.5, sz)),
      });
      brassParts.push({
        geometry: new three.BoxGeometry(2.14, 0.03, 0.05),
        matrix: doorFrameMat.clone().multiply(composeLocal(0, sy + 0.02, sz + 0.18)),
      });
      walkableParts.push({
        geometry: new three.BoxGeometry(2.2, 0.14, 0.65),
        matrix: doorFrameMat.clone().multiply(composeLocal(0, sy - 0.06, sz)),
      });
    }
    walkableParts.push({
      geometry: new three.BoxGeometry(2.3, 0.14, 1.3),
      matrix: doorFrameMat.clone().multiply(composeLocal(0, -0.06, 0.1)),
    });
  } else if (isSideDoor) {
    floorParts.push({
      geometry: new three.BoxGeometry(2.3, 0.16, 3.2),
      matrix: doorFrameMat.clone().multiply(composeLocal(0, -0.08, -1.5)),
    });
    wallParts.push(
      { geometry: new three.BoxGeometry(3.2, 3.55, 0.2), matrix: doorFrameMat.clone().multiply(composeLocal(-1.18, 1.775, -1.5, Math.PI * 0.5)) },
      { geometry: new three.BoxGeometry(3.2, 3.55, 0.2), matrix: doorFrameMat.clone().multiply(composeLocal(1.18, 1.775, -1.5, Math.PI * 0.5)) },
      { geometry: new three.BoxGeometry(2.5, 0.16, 3.2), matrix: doorFrameMat.clone().multiply(composeLocal(0, 3.63, -1.5)) }
    );
    obstacleParts.push(
      { geometry: new three.BoxGeometry(0.28, 3.55, 3.2), matrix: doorFrameMat.clone().multiply(composeLocal(-1.18, 1.775, -1.5)) },
      { geometry: new three.BoxGeometry(0.28, 3.55, 3.2), matrix: doorFrameMat.clone().multiply(composeLocal(1.18, 1.775, -1.5)) }
    );
    walkableParts.push({
      geometry: new three.BoxGeometry(2.3, 0.16, 4.0),
      matrix: doorFrameMat.clone().multiply(composeLocal(0, -0.07, -1.3)),
    });
  } else {
    const vestibuleLen = foyerDepth;
    const vestibuleCenterZ = -vestibuleLen * 0.5;
    floorParts.push({
      geometry: new three.BoxGeometry(2.3, 0.16, vestibuleLen + 0.25),
      matrix: doorFrameMat.clone().multiply(composeLocal(0, -0.08, vestibuleCenterZ)),
    });
    wallParts.push(
      { geometry: new three.BoxGeometry(vestibuleLen + 0.25, 3.55, 0.2), matrix: doorFrameMat.clone().multiply(composeLocal(-1.18, 1.775, vestibuleCenterZ, Math.PI * 0.5)) },
      { geometry: new three.BoxGeometry(vestibuleLen + 0.25, 3.55, 0.2), matrix: doorFrameMat.clone().multiply(composeLocal(1.18, 1.775, vestibuleCenterZ, Math.PI * 0.5)) },
      { geometry: new three.BoxGeometry(2.5, 0.16, vestibuleLen + 0.25), matrix: doorFrameMat.clone().multiply(composeLocal(0, 3.63, vestibuleCenterZ)) }
    );
    obstacleParts.push(
      { geometry: new three.BoxGeometry(0.28, 3.55, vestibuleLen + 0.25), matrix: doorFrameMat.clone().multiply(composeLocal(-1.18, 1.775, vestibuleCenterZ)) },
      { geometry: new three.BoxGeometry(0.28, 3.55, vestibuleLen + 0.25), matrix: doorFrameMat.clone().multiply(composeLocal(1.18, 1.775, vestibuleCenterZ)) }
    );
    walkableParts.push({
      geometry: new three.BoxGeometry(2.3, 0.14, vestibuleLen + 1.0),
      matrix: doorFrameMat.clone().multiply(composeLocal(0, -0.06, vestibuleCenterZ + 0.2)),
    });
  }

  // Front Wall with arched doorway cutout
  const frontShape = new three.Shape();
  frontShape.moveTo(-halfW, 0);
  frontShape.lineTo(halfW, 0);
  frontShape.lineTo(halfW, suiteH);
  frontShape.lineTo(-halfW, suiteH);
  frontShape.closePath();

  const doorHole = new three.Path();
  doorHole.moveTo(doorLocalXInSuite - 0.85, 0);
  doorHole.lineTo(doorLocalXInSuite - 0.85, 1.94);
  doorHole.quadraticCurveTo(doorLocalXInSuite - 0.85, 2.96, doorLocalXInSuite, 3.02);
  doorHole.quadraticCurveTo(doorLocalXInSuite + 0.85, 2.96, doorLocalXInSuite + 0.85, 1.94);
  doorHole.lineTo(doorLocalXInSuite + 0.85, 0);
  doorHole.closePath();
  frontShape.holes.push(doorHole);

  const frontWallGeo = new three.ExtrudeGeometry(frontShape, {
    depth: 0.22,
    bevelEnabled: false,
    curveSegments: 8,
  });

  floorParts.push({
    geometry: new three.BoxGeometry(SUITE_WIDTH, 0.16, SUITE_DEPTH),
    matrix: suiteOriginMat.clone().multiply(composeLocal(0, -0.08, midZ)),
  });
  walkableParts.push(
    {
      geometry: new three.BoxGeometry(SUITE_WIDTH, 0.16, SUITE_DEPTH + 0.5),
      matrix: suiteOriginMat.clone().multiply(composeLocal(0, -0.08, midZ + 0.15)),
    },
    {
      geometry: new three.BoxGeometry(2.8, 0.16, 2.2),
      matrix: suiteOriginMat.clone().multiply(composeLocal(doorLocalXInSuite, -0.08, 0.35)),
    }
  );

  wallParts.push(
    { geometry: frontWallGeo, matrix: suiteOriginMat.clone().multiply(composeLocal(0, 0, -0.2)) },
    { geometry: new three.BoxGeometry(SUITE_WIDTH + 0.2, suiteH, 0.22), matrix: suiteOriginMat.clone().multiply(composeLocal(0, suiteH * 0.5, -SUITE_DEPTH - 0.08)) },
    { geometry: new three.BoxGeometry(0.22, suiteH, SUITE_DEPTH + 0.2), matrix: suiteOriginMat.clone().multiply(composeLocal(-halfW - 0.08, suiteH * 0.5, midZ)) },
    { geometry: new three.BoxGeometry(0.22, suiteH, SUITE_DEPTH + 0.2), matrix: suiteOriginMat.clone().multiply(composeLocal(halfW + 0.08, suiteH * 0.5, midZ)) }
  );
  ceilingParts.push({
    geometry: new three.BoxGeometry(SUITE_WIDTH + 0.2, 0.14, SUITE_DEPTH + 0.2),
    matrix: suiteOriginMat.clone().multiply(composeLocal(0, suiteH + 0.06, midZ)),
  });

  // Architectural dado, baseboard plinths, stepped crown cornice, and coffered ceiling
  const dadoH = 0.96;
  const frontLeftSpan = Math.max(0.2, doorLocalXInSuite - 0.92 - (-halfW + 0.05));
  const frontRightSpan = Math.max(0.2, halfW - 0.05 - (doorLocalXInSuite + 0.92));
  wainscotParts.push(
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.04, dadoH, 0.06), matrix: suiteOriginMat.clone().multiply(composeLocal(0, dadoH * 0.5, -SUITE_DEPTH + 0.04)) },
    { geometry: new three.BoxGeometry(0.06, dadoH, SUITE_DEPTH - 0.04), matrix: suiteOriginMat.clone().multiply(composeLocal(-halfW + 0.04, dadoH * 0.5, midZ)) },
    { geometry: new three.BoxGeometry(0.06, dadoH, SUITE_DEPTH - 0.04), matrix: suiteOriginMat.clone().multiply(composeLocal(halfW - 0.04, dadoH * 0.5, midZ)) },
    { geometry: new three.BoxGeometry(frontLeftSpan, dadoH, 0.06), matrix: suiteOriginMat.clone().multiply(composeLocal(-halfW + 0.05 + frontLeftSpan * 0.5, dadoH * 0.5, -0.02)) },
    { geometry: new three.BoxGeometry(frontRightSpan, dadoH, 0.06), matrix: suiteOriginMat.clone().multiply(composeLocal(halfW - 0.05 - frontRightSpan * 0.5, dadoH * 0.5, -0.02)) }
  );
  goldTrimParts.push(
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.06, 0.08, 0.09), matrix: suiteOriginMat.clone().multiply(composeLocal(0, dadoH + 0.04, -SUITE_DEPTH + 0.055)) },
    { geometry: new three.BoxGeometry(0.09, 0.08, SUITE_DEPTH - 0.06), matrix: suiteOriginMat.clone().multiply(composeLocal(-halfW + 0.055, dadoH + 0.04, midZ)) },
    { geometry: new three.BoxGeometry(0.09, 0.08, SUITE_DEPTH - 0.06), matrix: suiteOriginMat.clone().multiply(composeLocal(halfW - 0.055, dadoH + 0.04, midZ)) },
    { geometry: new three.BoxGeometry(frontLeftSpan, 0.08, 0.09), matrix: suiteOriginMat.clone().multiply(composeLocal(-halfW + 0.05 + frontLeftSpan * 0.5, dadoH + 0.04, -0.02)) },
    { geometry: new three.BoxGeometry(frontRightSpan, 0.08, 0.09), matrix: suiteOriginMat.clone().multiply(composeLocal(halfW - 0.05 - frontRightSpan * 0.5, dadoH + 0.04, -0.02)) },
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.22, 0.05, 0.07), matrix: suiteOriginMat.clone().multiply(composeLocal(0, suiteH - 0.2, -SUITE_DEPTH + 0.07)) },
    { geometry: new three.BoxGeometry(0.07, 0.05, SUITE_DEPTH - 0.22), matrix: suiteOriginMat.clone().multiply(composeLocal(-halfW + 0.07, suiteH - 0.2, midZ)) },
    { geometry: new three.BoxGeometry(0.07, 0.05, SUITE_DEPTH - 0.22), matrix: suiteOriginMat.clone().multiply(composeLocal(halfW - 0.07, suiteH - 0.2, midZ)) }
  );
  moldingParts.push(
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.16, 0.18, 0.16), matrix: suiteOriginMat.clone().multiply(composeLocal(0, suiteH - 0.09, -SUITE_DEPTH + 0.11)) },
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.16, 0.18, 0.16), matrix: suiteOriginMat.clone().multiply(composeLocal(0, suiteH - 0.09, -0.11)) },
    { geometry: new three.BoxGeometry(0.16, 0.18, SUITE_DEPTH - 0.16), matrix: suiteOriginMat.clone().multiply(composeLocal(-halfW + 0.11, suiteH - 0.09, midZ)) },
    { geometry: new three.BoxGeometry(0.16, 0.18, SUITE_DEPTH - 0.16), matrix: suiteOriginMat.clone().multiply(composeLocal(halfW - 0.11, suiteH - 0.09, midZ)) }
  );
  for (const cz of [-3.6, -7.25, -10.9]) {
    moldingParts.push({
      geometry: new three.BoxGeometry(SUITE_WIDTH - 0.4, 0.18, 0.26),
      matrix: suiteOriginMat.clone().multiply(composeLocal(0, suiteH - 0.09, cz)),
    });
  }
  for (const cx of [-3.35, 3.35]) {
    moldingParts.push({
      geometry: new three.BoxGeometry(0.26, 0.18, SUITE_DEPTH - 0.4),
      matrix: suiteOriginMat.clone().multiply(composeLocal(cx, suiteH - 0.09, midZ)),
    });
  }

  // Room outer perimeter wall obstacles
  const leftCheekW = Math.max(0.2, doorLocalXInSuite - 0.98 - -halfW);
  const rightCheekW = Math.max(0.2, halfW - (doorLocalXInSuite + 0.98));
  obstacleParts.push(
    { geometry: new three.BoxGeometry(SUITE_WIDTH + 0.4, suiteH, 0.36), matrix: suiteOriginMat.clone().multiply(composeLocal(0, suiteH * 0.5, -SUITE_DEPTH - 0.05)) },
    { geometry: new three.BoxGeometry(0.36, suiteH, SUITE_DEPTH + 0.4), matrix: suiteOriginMat.clone().multiply(composeLocal(-halfW - 0.05, suiteH * 0.5, midZ)) },
    { geometry: new three.BoxGeometry(0.36, suiteH, SUITE_DEPTH + 0.4), matrix: suiteOriginMat.clone().multiply(composeLocal(halfW + 0.05, suiteH * 0.5, midZ)) },
    { geometry: new three.BoxGeometry(leftCheekW, suiteH, 0.36), matrix: suiteOriginMat.clone().multiply(composeLocal(-halfW + leftCheekW * 0.5, suiteH * 0.5, -0.08)) },
    { geometry: new three.BoxGeometry(rightCheekW, suiteH, 0.36), matrix: suiteOriginMat.clone().multiply(composeLocal(halfW - rightCheekW * 0.5, suiteH * 0.5, -0.08)) }
  );

  // Enlarged Grand Crystal Chandelier (`~1.40x`) + Wall Sconces
  brassParts.push(
    { geometry: new three.CylinderGeometry(0.04, 0.04, 0.62, 8), matrix: suiteOriginMat.clone().multiply(composeLocal(0, suiteH - 0.31, midZ)) },
    { geometry: new three.TorusGeometry(1.30, 0.048, 8, 22), matrix: suiteOriginMat.clone().multiply(composeLocal(0, suiteH - 0.78, midZ, 0, Math.PI * 0.5)) },
    { geometry: new three.TorusGeometry(0.84, 0.036, 6, 16), matrix: suiteOriginMat.clone().multiply(composeLocal(0, suiteH - 1.12, midZ, 0, Math.PI * 0.5)) },
    { geometry: new three.TorusGeometry(0.44, 0.028, 6, 14), matrix: suiteOriginMat.clone().multiply(composeLocal(0, suiteH - 1.42, midZ, 0, Math.PI * 0.5)) }
  );
  for (let k = 0; k < 12; k += 1) {
    const a = (k / 12) * Math.PI * 2;
    coveParts.push({
      geometry: new three.OctahedronGeometry(0.088, 0),
      matrix: suiteOriginMat.clone().multiply(composeLocal(Math.cos(a) * 1.30, suiteH - 0.66, midZ + Math.sin(a) * 1.30)),
    });
    crystalParts.push({
      geometry: new three.OctahedronGeometry(0.11, 0),
      matrix: suiteOriginMat.clone().multiply(composeLocal(Math.cos(a) * 1.30, suiteH - 0.98, midZ + Math.sin(a) * 1.30, 0, 0, 0, 0.7, 2.0, 0.7)),
    });
  }
  for (let k = 0; k < 8; k += 1) {
    const a = (k / 8) * Math.PI * 2;
    coveParts.push({
      geometry: new three.OctahedronGeometry(0.072, 0),
      matrix: suiteOriginMat.clone().multiply(composeLocal(Math.cos(a) * 0.84, suiteH - 1.01, midZ + Math.sin(a) * 0.84)),
    });
    crystalParts.push({
      geometry: new three.OctahedronGeometry(0.092, 0),
      matrix: suiteOriginMat.clone().multiply(composeLocal(Math.cos(a) * 0.84, suiteH - 1.30, midZ + Math.sin(a) * 0.84, 0, 0, 0, 0.68, 1.9, 0.68)),
    });
  }
  crystalParts.push({
    geometry: new three.OctahedronGeometry(0.17, 0),
    matrix: suiteOriginMat.clone().multiply(composeLocal(0, suiteH - 1.66, midZ, 0, 0, 0, 0.85, 2.05, 0.85)),
  });

  const tapBoxGeo = new three.BoxGeometry(1, 1, 1);
  const wallTapHitMat = new three.MeshBasicMaterial();
  const wallTapHitMeshes: THREE.Mesh[] = [];
  const wallTapTargets: WallTapTargetSpec[] = [];

  // Carved Room-Local Exit Door Shutters + Brass Hardware
  const ds = door.scale;
  const shutterGeo = createCarvedDoorLeafGeometry(three, 0.76 * ds, 2.84 * ds, 0.12 * ds);
  shutterGeo.translate(0.38 * ds, 1.42 * ds, 0);
  const leftExitLeaf = new three.Mesh(shutterGeo, materials.mahoganyDoorMat);
  const rightExitGeo = createCarvedDoorLeafGeometry(three, 0.76 * ds, 2.84 * ds, 0.12 * ds);
  rightExitGeo.translate(-0.38 * ds, 1.42 * ds, 0);
  const rightExitLeaf = new three.Mesh(rightExitGeo, materials.mahoganyDoorMat);
  const hardwareGeo = createDoorHardwareGeometry(three);
  const leftHardware = new three.Mesh(hardwareGeo, materials.mirrorSilverHardware);
  leftHardware.position.set(0.62 * ds, 1.2 * ds, 0);
  leftHardware.scale.setScalar(ds);
  leftExitLeaf.add(leftHardware);
  const rightHardware = new three.Mesh(hardwareGeo, materials.mirrorSilverHardware);
  rightHardware.position.set(-0.62 * ds, 1.2 * ds, 0);
  rightHardware.scale.set(-ds, ds, ds);
  rightExitLeaf.add(rightHardware);
  trackedGeometries.push(hardwareGeo);
  const hingeOffset = 0.77 * ds;
  leftExitLeaf.position.set(
    door.x + sinD * (0.12 * ds) - cosD * hingeOffset,
    door.yBase,
    door.z + cosD * (0.12 * ds) + sinD * hingeOffset
  );
  rightExitLeaf.position.set(
    door.x + sinD * (0.12 * ds) + cosD * hingeOffset,
    door.yBase,
    door.z + cosD * (0.12 * ds) - sinD * hingeOffset
  );
  leftExitLeaf.rotation.y = door.rotY;
  rightExitLeaf.rotation.y = door.rotY;
  leftExitLeaf.frustumCulled = false;
  rightExitLeaf.frustumCulled = false;
  leftExitLeaf.visible = false;
  rightExitLeaf.visible = false;
  group.add(leftExitLeaf, rightExitLeaf);

  // Sunlit Grand Hall Vista Alcove visible through open doorway while GRAND_HALL is hibernated
  const hallVistaGroup = new three.Group();
  const hvBackWall = new three.Mesh(tapBoxGeo, materials.creamMarbleWall);
  hvBackWall.position.set(door.x + sinD * (3.6 * ds), door.yBase + 2.0 * ds, door.z + cosD * (3.6 * ds));
  hvBackWall.rotation.y = door.rotY;
  hvBackWall.scale.set(4.6, 4.2, 0.14);
  const hvFloor = new three.Mesh(tapBoxGeo, materials.inlaidFloorMarble);
  hvFloor.position.set(door.x + sinD * (1.8 * ds), door.yBase - 0.06, door.z + cosD * (1.8 * ds));
  hvFloor.rotation.y = door.rotY;
  hvFloor.scale.set(4.4, 0.12, 3.8);
  const hvLeftWall = new three.Mesh(tapBoxGeo, materials.creamMarbleWall);
  hvLeftWall.position.set(door.x + sinD * (1.8 * ds) - cosD * 2.1, door.yBase + 2.0 * ds, door.z + cosD * (1.8 * ds) + sinD * 2.1);
  hvLeftWall.rotation.y = door.rotY;
  hvLeftWall.scale.set(0.14, 4.2, 3.8);
  const hvRightWall = new three.Mesh(tapBoxGeo, materials.creamMarbleWall);
  hvRightWall.position.set(door.x + sinD * (1.8 * ds) + cosD * 2.1, door.yBase + 2.0 * ds, door.z + cosD * (1.8 * ds) - sinD * 2.1);
  hvRightWall.rotation.y = door.rotY;
  hvRightWall.scale.set(0.14, 4.2, 3.8);
  const hvCeiling = new three.Mesh(tapBoxGeo, materials.suiteCeilingMat);
  hvCeiling.position.set(door.x + sinD * (1.8 * ds), door.yBase + 3.65 * ds, door.z + cosD * (1.8 * ds));
  hvCeiling.rotation.y = door.rotY;
  hvCeiling.scale.set(4.4, 0.14, 3.8);
  hallVistaGroup.add(hvBackWall, hvFloor, hvCeiling, hvLeftWall, hvRightWall);
  for (const child of hallVistaGroup.children) {
    child.frustumCulled = false;
  }
  hallVistaGroup.frustumCulled = false;
  hallVistaGroup.visible = false;
  group.add(hallVistaGroup);

  const roomExitHitMesh = new three.Mesh(tapBoxGeo, wallTapHitMat);
  roomExitHitMesh.position.set(
    door.x - sinD * (0.36 * ds),
    door.yBase + 1.72 * ds,
    door.z - cosD * (0.36 * ds)
  );
  roomExitHitMesh.rotation.y = door.rotY;
  roomExitHitMesh.scale.set(2.2, 3.3, 0.9);
  roomExitHitMesh.userData.roomExitDoorActId = door.actId;
  roomExitHitMesh.updateMatrixWorld(true);
  wallTapHitMeshes.push(roomExitHitMesh);

  // Invariant 3-light glare-free room rig
  const roomShadowSize = options?.shadowMapSize ?? 1024;
  vTmp.set(0, suiteH - 0.85, midZ).applyMatrix4(suiteOriginMat);
  const roomLight = new three.PointLight(0xffdf9e, 52, 36, 2.0);
  roomLight.position.set(vTmp.x, vTmp.y, vTmp.z);
  roomLight.castShadow = false;
  roomLight.shadow.mapSize.set(roomShadowSize, roomShadowSize);
  roomLight.shadow.bias = -0.0008;

  const roomFillHemi = new three.HemisphereLight(0xfffdf8, 0xf2eadc, 1.32);
  vTmp.set(-halfW * 0.45, suiteH - 1.15, -SUITE_DEPTH * 0.72).applyMatrix4(suiteOriginMat);
  const roomAccentLight = new three.PointLight(0xffdf9e, 18, 24, 2.0);
  roomAccentLight.position.set(vTmp.x, vTmp.y, vTmp.z);
  roomAccentLight.castShadow = false;
  const roomLightsGroup = new three.Group();
  roomLightsGroup.name = `room-lights-${door.roomId}`;
  roomLightsGroup.add(roomLight, roomFillHemi, roomAccentLight);
  group.add(roomLightsGroup);

  function setLightsVisible(visible: boolean): void {
    roomLightsGroup.visible = visible;
    roomLight.visible = visible;
    roomFillHemi.visible = visible;
    roomAccentLight.visible = visible;
  }

  function finalize(onCustomDispose?: () => void): MansionSingleRoomHandle {
    const addMergedIfNonEmpty = (parts: MergeGeometryPart[], mat: THREE.Material) => {
      if (parts.length === 0) return null;
      const mesh = new three.Mesh(mergeStaticGeometries(three, parts), mat);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      group.add(mesh);
      return mesh;
    };
    const trackMesh = (m: THREE.Mesh | null) => {
      if (m) trackedGeometries.push(m.geometry);
    };

    trackMesh(addMergedIfNonEmpty(wallParts, options?.customWallMat ?? materials.suiteWallUpperMat));
    trackMesh(addMergedIfNonEmpty(ceilingParts, options?.customCeilingMat ?? materials.suiteCeilingMat));
    trackMesh(addMergedIfNonEmpty(wainscotParts, materials.suiteWainscotMat));
    trackMesh(addMergedIfNonEmpty(moldingParts, materials.ivoryMolding));
    trackMesh(addMergedIfNonEmpty(goldTrimParts, materials.mirrorGoldBrass));
    trackMesh(addMergedIfNonEmpty(carraraParts, materials.brightStairMarble));
    trackMesh(
      addMergedIfNonEmpty(
        floorParts,
        options?.useMarbleFloor ? materials.inlaidFloorMarble : materials.hardwoodFloorMat
      )
    );
    trackMesh(addMergedIfNonEmpty(rugParts, materials.persianCarpet));
    trackMesh(addMergedIfNonEmpty(walnutParts, materials.carvedWalnut));
    trackMesh(addMergedIfNonEmpty(leatherParts, materials.tuftedLeather));
    trackMesh(addMergedIfNonEmpty(velvetRoseParts, materials.velvetRose));
    trackMesh(addMergedIfNonEmpty(velvetEmeraldParts, materials.velvetEmerald));
    trackMesh(addMergedIfNonEmpty(velvetSapphireParts, materials.suiteVelvetSapphire));
    trackMesh(addMergedIfNonEmpty(brassParts, materials.brushedBrass));
    trackMesh(addMergedIfNonEmpty(coveParts, materials.coveLightEmissive));
    trackMesh(addMergedIfNonEmpty(crystalParts, materials.chandelierCrystal));
    trackMesh(addMergedIfNonEmpty(palmParts, materials.palmFoliageMat));

    const shadowGeo = buildContactShadowsGeo(three, shadowSpecs);
    if (shadowSpecs.length > 0) {
      const contactMesh = new three.Mesh(shadowGeo, materials.contactShadowMat);
      contactMesh.frustumCulled = false;
      contactMesh.renderOrder = 1;
      group.add(contactMesh);
    }
    trackedGeometries.push(shadowGeo);

    const colliderDummyMat = new three.MeshBasicMaterial();
    const walkableMesh = new three.Mesh(mergeStaticGeometries(three, walkableParts), colliderDummyMat);
    walkableMesh.name = `room-walkable-${door.roomId}`;
    walkableMesh.position.y = floorOffsetY;
    walkableMesh.updateMatrixWorld(true);
    const obstacleMesh = new three.Mesh(mergeStaticGeometries(three, obstacleParts), colliderDummyMat);
    obstacleMesh.name = `room-obstacle-${door.roomId}`;
    obstacleMesh.position.y = floorOffsetY;
    obstacleMesh.updateMatrixWorld(true);

    const defaultWalkBounds = computeSuiteWalkBounds(door, floorOffsetY);

    return {
      actId: door.actId,
      roomId: door.roomId,
      group,
      roomLight,
      floorY: worldRoomFloorY + floorOffsetY,
      getWalkableObjects: () => [walkableMesh],
      getObstacleObjects: () => [obstacleMesh],
      getWallTapHitMeshes: () => wallTapHitMeshes,
      getWallTapTargets: () => wallTapTargets,
      getWalkBounds: () => defaultWalkBounds,
      setLightsVisible,
      setExitDoorOpenProgress(progress: number): void {
        const p = Math.max(0, Math.min(1, progress));
        const swing = p * 1.68;
        leftExitLeaf.rotation.y = door.rotY + swing;
        rightExitLeaf.rotation.y = door.rotY - swing;
      },
      setExitDoorVisible(visible: boolean): void {
        leftExitLeaf.visible = visible;
        rightExitLeaf.visible = visible;
        hallVistaGroup.visible = visible;
      },
      dispose(): void {
        onCustomDispose?.();
        for (const geo of trackedGeometries) {
          geo.dispose();
        }
        shutterGeo.dispose();
        rightExitGeo.dispose();
        walkableMesh.geometry.dispose();
        obstacleMesh.geometry.dispose();
        colliderDummyMat.dispose();
        tapBoxGeo.dispose();
        wallTapHitMat.dispose();
        roomLight.dispose();
        roomFillHemi.dispose();
        roomAccentLight.dispose();
      },
    };
  }

  return {
    group,
    suiteOriginMat,
    doorFrameMat,
    halfW,
    midZ,
    suiteH,
    doorLocalXInSuite,
    worldRoomFloorY,
    wallParts,
    ceilingParts,
    wainscotParts,
    moldingParts,
    goldTrimParts,
    carraraParts,
    floorParts,
    rugParts,
    walnutParts,
    leatherParts,
    velvetRoseParts,
    velvetEmeraldParts,
    velvetSapphireParts,
    brassParts,
    coveParts,
    crystalParts,
    palmParts,
    walkableParts,
    obstacleParts,
    wallTapHitMeshes,
    wallTapTargets,
    tapBoxGeo,
    wallTapHitMat,
    composeMat: composeLocal,
    pushShadow,
    pushPlanter,
    trackGeometry: (geo) => trackedGeometries.push(geo),
    finalize,
  };
}
