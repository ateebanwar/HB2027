import type * as THREE from 'three';
import type {
  WingDoorAnchor,
  WingDoorPlaqueCanvasEntry,
} from '@core/contracts/three-stage';
import type { ThreeNamespace } from '../loader';
import type { PalaceMaterialBundle } from '../materials/palace-materials';
import { mergeStaticGeometries, type MergeGeometryPart } from '../utils/geometry-merge';

export interface MansionCourtyardHandle {
  readonly group: THREE.Group;
  getWingDoorWorldAnchors(): readonly WingDoorAnchor[];
  getRaycastHitMeshes(): THREE.Object3D[];
  getDoorDepthSpreadZ(): number;
  countVisibleWingDoors(camera: THREE.Camera): number;
  setWingDoorNamesCanvases(entries: readonly WingDoorPlaqueCanvasEntry[]): void;
  setWingDoorOpenProgress(actId: string, progress: number): void;
  setFocusedWingDoor(actId: string | null, strength?: number): void;
  update(elapsedSec: number): void;
  dispose(): void;
}

interface WingDoorPlacement {
  readonly actId: string;
  readonly titleUrdu: string;
  readonly x: number;
  readonly yBase: number;
  readonly z: number;
  readonly rotY: number;
  readonly scale: number;
}

// Staggered architectural placement aligned unobstructed inside wide bays (23.2 units Z-depth spread)
const WING_DOOR_PLACEMENTS: readonly WingDoorPlacement[] = [
  { actId: 'act-1', titleUrdu: 'بابِ اول — طلوعِ سحر', x: -8.6, yBase: -2.0, z: -12.4, rotY: 0.96, scale: 1.0 },
  { actId: 'act-2', titleUrdu: 'بابِ دوم — کہکشاں', x: 8.6, yBase: -2.0, z: -18.6, rotY: -0.96, scale: 1.0 },
  { actId: 'act-3', titleUrdu: 'بابِ سوم — آئینہ خانہ', x: 0.0, yBase: -1.72, z: -35.6, rotY: 0.0, scale: 1.18 },
  { actId: 'act-4', titleUrdu: 'بابِ چہارم — صدائے گمشدہ', x: -8.6, yBase: -2.0, z: -24.8, rotY: 0.92, scale: 1.0 },
  { actId: 'act-5', titleUrdu: 'بابِ پنجم — عرشِ نور', x: 8.6, yBase: -2.0, z: -30.2, rotY: -0.92, scale: 1.0 },
];

const DOOR_DEPTH_SPREAD_Z =
  Math.max(...WING_DOOR_PLACEMENTS.map((p) => p.z)) -
  Math.min(...WING_DOOR_PLACEMENTS.map((p) => p.z));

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

function createPointedArchPath(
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

function createWingArchPlaqueGeometries(
  three: ThreeNamespace,
  placements: readonly WingDoorPlacement[]
): THREE.BufferGeometry {
  const quadW = 1.95;
  const quadH = 0.65;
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
      p.x + sinR * (0.38 * s),
      p.yBase + 4.38 * s,
      p.z + cosR * (0.38 * s),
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

function createPortalBackingGeometries(
  three: ThreeNamespace,
  placements: readonly WingDoorPlacement[]
): THREE.BufferGeometry {
  const w = 1.54;
  const h = 3.25;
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
    const cosR = Math.cos(p.rotY);
    const sinR = Math.sin(p.rotY);
    const mat = composeMatrix(
      three,
      p.x - sinR * (0.16 * s),
      p.yBase,
      p.z - cosR * (0.16 * s),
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

function createAoQuad(
  three: ThreeNamespace,
  x: number,
  z: number,
  width: number,
  depth: number,
  rotY = 0
): MergeGeometryPart {
  const geo = new three.PlaneGeometry(width, depth);
  geo.rotateX(-Math.PI * 0.5);
  return {
    geometry: geo,
    matrix: composeMatrix(three, x, -1.998, z, rotY),
  };
}

/**
 * Builds the luxury ACES/IBL-calibrated 3D Royal Mansion Hall (Markazi Sehan) with grounded AO
 * contact shadows, sculpted masnad divans, ripple-sheen mirror Hauz, hanging fanoos lanterns,
 * and 5 articulated Grand Wing Doors featuring swinging shutters and thumb raycast hit boxes.
 */
export function buildMansionCourtyard(
  three: ThreeNamespace,
  materials: PalaceMaterialBundle
): MansionCourtyardHandle {
  const group = new three.Group();
  group.name = 'mansion-markazi-sehan';

  const emeraldParts: MergeGeometryPart[] = [];
  const obsidianParts: MergeGeometryPart[] = [];
  const goldParts: MergeGeometryPart[] = [];
  const velvetParts: MergeGeometryPart[] = [];
  const lanternParts: MergeGeometryPart[] = [];
  const aoParts: MergeGeometryPart[] = [];

  // 1. Reflective Emerald Marble Hall Floor (extended z: -2.2 -> -39.0)
  const hallFloorGeo = new three.PlaneGeometry(26, 37.5, 2, 2);
  const hallFloorMesh = new three.Mesh(hallFloorGeo, materials.courtyardFloor);
  hallFloorMesh.rotation.x = -Math.PI * 0.5;
  hallFloorMesh.position.set(0, -2.01, -20.5);
  group.add(hallFloorMesh);

  for (const rx of [-2.45, 2.45]) {
    goldParts.push({
      geometry: new three.BoxGeometry(0.11, 0.024, 30.5),
      matrix: composeMatrix(three, rx, -1.99, -18.5),
    });
  }

  // 2. Sculpted Colonnade Pillars, Pointed Arcade Vaults, Transverse Ribs & Oculus Canopy
  const pillarZs = [-4.2, -9.2, -14.4, -20.6, -26.8, -32.6] as const;
  for (const side of [-1, 1] as const) {
    const px = side * 7.0;
    for (let i = 0; i < pillarZs.length; i += 1) {
      const pz = pillarZs[i]!;
      obsidianParts.push({
        geometry: new three.BoxGeometry(0.92, 0.32, 0.92),
        matrix: composeMatrix(three, px, -1.85, pz),
      });
      goldParts.push({
        geometry: new three.BoxGeometry(0.76, 0.14, 0.76),
        matrix: composeMatrix(three, px, -1.62, pz),
      });
      emeraldParts.push({
        geometry: new three.CylinderGeometry(0.26, 0.32, 6.2, 14, 2),
        matrix: composeMatrix(three, px, 1.56, pz),
      });
      goldParts.push({
        geometry: new three.CylinderGeometry(0.44, 0.29, 0.36, 14, 1),
        matrix: composeMatrix(three, px, 4.82, pz),
      });
      aoParts.push(createAoQuad(three, px, pz, 2.2, 2.2));

      if (i < pillarZs.length - 1) {
        const nextZ = pillarZs[i + 1]!;
        const midZ = (pz + nextZ) * 0.5;
        const spanRadius = Math.abs(pz - nextZ) * 0.46;
        emeraldParts.push({
          geometry: new three.TorusGeometry(spanRadius, 0.15, 8, 18, Math.PI),
          matrix: composeMatrix(three, px, 4.78, midZ, Math.PI * 0.5),
        });
      }
    }

    emeraldParts.push({
      geometry: new three.BoxGeometry(0.92, 0.56, 33.5),
      matrix: composeMatrix(three, px, 7.05, -20.2),
    });
    // Outer gallery enclosure walls set back cleanly behind staggered pavilion doors
    obsidianParts.push({
      geometry: new three.BoxGeometry(0.4, 9.6, 37.0),
      matrix: composeMatrix(three, side * 10.8, 2.6, -20.5),
    });
  }

  // Coffered overhead architectural cross beams spanning the soaring nave above eye level
  for (const bz of [-8.0, -14.5, -21.0, -27.5, -33.2]) {
    emeraldParts.push({
      geometry: new three.BoxGeometry(14.0, 0.38, 0.45),
      matrix: composeMatrix(three, 0, 7.12, bz),
    });
    goldParts.push({
      geometry: new three.BoxGeometry(13.4, 0.09, 0.52),
      matrix: composeMatrix(three, 0, 6.9, bz),
    });
  }

  const oculusOuterGeo = new three.TorusGeometry(4.4, 0.28, 10, 28);
  oculusOuterGeo.rotateX(Math.PI * 0.5);
  emeraldParts.push({
    geometry: oculusOuterGeo,
    matrix: composeMatrix(three, 0, 7.25, -17.5),
  });
  const oculusInnerGeo = new three.TorusGeometry(4.12, 0.1, 8, 28);
  oculusInnerGeo.rotateX(Math.PI * 0.5);
  goldParts.push({
    geometry: oculusInnerGeo,
    matrix: composeMatrix(three, 0, 7.21, -17.5),
  });

  // 3. Alternating Royal Masnad Divan Lounges + Brass Tea Tables nestled opposite side doors
  const sofaSpecs = [
    { x: 4.7, z: -11.6, rotY: -Math.PI * 0.44 },
    { x: -4.7, z: -16.8, rotY: Math.PI * 0.44 },
    { x: 4.7, z: -22.2, rotY: -Math.PI * 0.44 },
    { x: -4.7, z: -27.4, rotY: Math.PI * 0.44 },
  ] as const;

  for (const sofa of sofaSpecs) {
    const cosR = Math.cos(sofa.rotY);
    const sinR = Math.sin(sofa.rotY);

    aoParts.push(createAoQuad(three, sofa.x, sofa.z, 4.4, 2.6, sofa.rotY));

    // Stepped obsidian base with turned gold corner posts
    obsidianParts.push({
      geometry: new three.BoxGeometry(3.2, 0.26, 1.32),
      matrix: composeMatrix(three, sofa.x, -1.87, sofa.z, sofa.rotY),
    });
    goldParts.push({
      geometry: new three.BoxGeometry(3.3, 0.08, 1.4),
      matrix: composeMatrix(three, sofa.x, -1.7, sofa.z, sofa.rotY),
    });

    // Sculpted lower plush seat cushion + quilted slanted crest backrest
    velvetParts.push({
      geometry: new three.BoxGeometry(3.02, 0.26, 1.14),
      matrix: composeMatrix(three, sofa.x, -1.52, sofa.z, sofa.rotY),
    });
    velvetParts.push({
      geometry: new three.BoxGeometry(3.02, 0.64, 0.24),
      matrix: composeMatrix(
        three,
        sofa.x - sinR * 0.46,
        -1.08,
        sofa.z - cosR * 0.46,
        sofa.rotY,
        -0.1
      ),
    });
    // Gilded upper backrest rail
    goldParts.push({
      geometry: new three.BoxGeometry(3.16, 0.07, 0.28),
      matrix: composeMatrix(
        three,
        sofa.x - sinR * 0.48,
        -0.74,
        sofa.z - cosR * 0.48,
        sofa.rotY
      ),
    });

    // Turned golden corner armrest posts & bolster cushions
    for (const endSign of [-1, 1] as const) {
      const ex = sofa.x + cosR * (endSign * 1.38);
      const ez = sofa.z - sinR * (endSign * 1.38);
      goldParts.push({
        geometry: new three.CylinderGeometry(0.055, 0.07, 0.72, 10, 1),
        matrix: composeMatrix(three, ex, -1.32, ez),
      });

      const bx = sofa.x + cosR * (endSign * 1.18);
      const bz = sofa.z - sinR * (endSign * 1.18);
      velvetParts.push({
        geometry: new three.CylinderGeometry(0.15, 0.15, 0.88, 12, 1),
        matrix: composeMatrix(three, bx, -1.26, bz, sofa.rotY, Math.PI * 0.5),
      });
      goldParts.push({
        geometry: new three.CylinderGeometry(0.16, 0.16, 0.05, 12, 1),
        matrix: composeMatrix(
          three,
          bx + sinR * 0.44,
          -1.26,
          bz + cosR * 0.44,
          sofa.rotY,
          Math.PI * 0.5
        ),
      });
    }
  }

  // Twin low octagonal brass royal tea tables with miniature amber oil lanterns
  for (const side of [-1, 1] as const) {
    const tx = side * 2.95;
    const tz = -14.3;
    aoParts.push(createAoQuad(three, tx, tz, 1.3, 1.3));
    obsidianParts.push({
      geometry: new three.CylinderGeometry(0.32, 0.42, 0.36, 8, 1),
      matrix: composeMatrix(three, tx, -1.82, tz),
    });
    goldParts.push({
      geometry: new three.CylinderGeometry(0.56, 0.52, 0.06, 8, 1),
      matrix: composeMatrix(three, tx, -1.62, tz),
    });
    lanternParts.push({
      geometry: new three.SphereGeometry(0.085, 8, 8),
      matrix: composeMatrix(three, tx, -1.5, tz),
    });
  }

  // 4. Elongated Royal Mughal Mirror Hauz Water Channel running down the central vista (z: -9.8 -> -25.8)
  const hauzZ = -17.8;
  aoParts.push(createAoQuad(three, 0, hauzZ, 4.2, 17.6));
  obsidianParts.push({
    geometry: new three.BoxGeometry(2.96, 0.3, 16.4),
    matrix: composeMatrix(three, 0, -1.86, hauzZ),
  });
  for (const rimSide of [-1, 1] as const) {
    goldParts.push({
      geometry: new three.BoxGeometry(0.12, 0.08, 16.44),
      matrix: composeMatrix(three, rimSide * 1.44, -1.68, hauzZ),
    });
  }
  for (const rimEndZ of [hauzZ - 8.16, hauzZ + 8.16]) {
    goldParts.push({
      geometry: new three.BoxGeometry(3.0, 0.08, 0.12),
      matrix: composeMatrix(three, 0, -1.68, rimEndZ),
    });
  }

  const waterUniforms = { uTime: { value: 0 } };
  const hauzWaterGeo = new three.PlaneGeometry(2.68, 16.0, 2, 2);
  const hauzWaterMat = new three.ShaderMaterial({
    transparent: true,
    uniforms: waterUniforms,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;

      void main() {
        float edge = max(abs(vUv.x), abs(vUv.y));
        float wave1 = sin(vUv.y * 28.0 - uTime * 2.0 + abs(vUv.x) * 4.0);
        float wave2 = cos((vUv.x * 12.0 - vUv.y * 16.0) + uTime * 1.4);
        float ripple = (wave1 * 0.65 + wave2 * 0.35) * 0.5 + 0.5;
        vec3 deepEmerald = vec3(0.024, 0.105, 0.128);
        vec3 turquoise = vec3(0.135, 0.415, 0.465);
        vec3 goldReflect = vec3(0.96, 0.82, 0.48);

        vec3 col = mix(deepEmerald, turquoise, 0.28 + ripple * 0.25);
        float shimmer = pow(ripple, 5.5) * smoothstep(1.0, 0.15, edge);
        col = mix(col, goldReflect, shimmer * 0.45);
        gl_FragColor = vec4(col, 0.94);
      }
    `,
  });
  const hauzWaterMesh = new three.Mesh(hauzWaterGeo, hauzWaterMat);
  hauzWaterMesh.rotation.x = -Math.PI * 0.5;
  hauzWaterMesh.position.set(0, -1.67, hauzZ);
  group.add(hauzWaterMesh);

  // 5. Twelve Hanging Brass Fanoos Lanterns along the soaring perspective colonnade
  for (const side of [-1, 1] as const) {
    for (const lz of [-7.4, -12.6, -17.8, -23.0, -28.2, -32.2]) {
      const lx = side * 5.2;
      goldParts.push({
        geometry: new three.CylinderGeometry(0.015, 0.015, 2.4, 6, 1),
        matrix: composeMatrix(three, lx, 5.4, lz),
      });
      goldParts.push({
        geometry: new three.OctahedronGeometry(0.24, 0),
        matrix: composeMatrix(three, lx, 4.15, lz),
      });
      lanternParts.push({
        geometry: new three.OctahedronGeometry(0.17, 0),
        matrix: composeMatrix(three, lx, 4.15, lz),
      });
    }
  }

  // Twin slender sanctuary torches flanking Monumental Act III Terminus (z = -34.2)
  for (const side of [-1, 1] as const) {
    const tx = side * 2.45;
    obsidianParts.push({
      geometry: new three.CylinderGeometry(0.11, 0.18, 2.5, 8, 1),
      matrix: composeMatrix(three, tx, -0.75, -34.2),
    });
    goldParts.push({
      geometry: new three.CylinderGeometry(0.22, 0.12, 0.22, 8, 1),
      matrix: composeMatrix(three, tx, 0.55, -34.2),
    });
    lanternParts.push({
      geometry: new three.OctahedronGeometry(0.18, 0),
      matrix: composeMatrix(three, tx, 0.8, -34.2),
    });
  }

  // 6. All 5 Staggered Grand Wing Doors with Proportional Scaling & Sculpted Reveals
  const doorOuterShape = new three.Shape();
  doorOuterShape.moveTo(-1.02, 0);
  doorOuterShape.lineTo(1.02, 0);
  doorOuterShape.lineTo(1.02, 3.85);
  doorOuterShape.lineTo(-1.02, 3.85);
  doorOuterShape.closePath();
  doorOuterShape.holes.push(createPointedArchPath(three, 0.78, 2.1, 3.25, 0));

  for (const door of WING_DOOR_PLACEMENTS) {
    const s = door.scale;
    const sinD = Math.sin(door.rotY);
    const cosD = Math.cos(door.rotY);

    if (door.yBase > -1.99) {
      obsidianParts.push({
        geometry: new three.BoxGeometry(2.55 * s, door.yBase + 2.02, 1.45 * s),
        matrix: composeMatrix(
          three,
          door.x + sinD * (0.15 * s),
          -2.01 + (door.yBase + 2.02) * 0.5,
          door.z + cosD * (0.15 * s),
          door.rotY
        ),
      });
    }

    // Bay shroud frame behind each angled wing door so oblique gallery views never see raw wall gaps
    obsidianParts.push({
      geometry: new three.BoxGeometry(3.5 * s, 4.6 * s, 0.22 * s),
      matrix: composeMatrix(
        three,
        door.x - sinD * (0.36 * s),
        door.yBase + 2.3 * s,
        door.z - cosD * (0.36 * s),
        door.rotY
      ),
    });

    obsidianParts.push({
      geometry: new three.ExtrudeGeometry(doorOuterShape, {
        depth: 0.42,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: 0.04,
        bevelSegments: 1,
        curveSegments: 12,
      }),
      matrix: composeMatrix(
        three,
        door.x - sinD * (0.12 * s),
        door.yBase,
        door.z - cosD * (0.12 * s),
        door.rotY,
        0,
        0,
        s,
        s,
        s
      ),
    });

    goldParts.push({
      geometry: new three.TorusGeometry(0.84, 0.055, 8, 18, Math.PI),
      matrix: composeMatrix(
        three,
        door.x + sinD * (0.3 * s),
        door.yBase + 2.18 * s,
        door.z + cosD * (0.3 * s),
        door.rotY,
        0,
        0,
        s,
        s,
        s
      ),
    });
    goldParts.push({
      geometry: new three.BoxGeometry(2.16, 0.14, 0.56),
      matrix: composeMatrix(
        three,
        door.x + sinD * (0.08 * s),
        door.yBase + 3.92 * s,
        door.z + cosD * (0.08 * s),
        door.rotY,
        0,
        0,
        s,
        s,
        s
      ),
    });

    lanternParts.push({
      geometry: new three.SphereGeometry(0.14, 10, 8),
      matrix: composeMatrix(
        three,
        door.x + sinD * (0.34 * s),
        door.yBase + 3.6 * s,
        door.z + cosD * (0.34 * s),
        door.rotY,
        0,
        0,
        s,
        s,
        s
      ),
    });
  }

  // Far obsidian sanctuary backing wall + gilded frieze molding at z = -38.6
  obsidianParts.push({
    geometry: new three.BoxGeometry(24.0, 10.0, 0.6),
    matrix: composeMatrix(three, 0, 2.6, -38.6),
  });
  goldParts.push({
    geometry: new three.BoxGeometry(16.0, 0.16, 0.35),
    matrix: composeMatrix(three, 0, 5.4, -38.2),
  });

  // Batch static geometry by material + grounded AO decals (6 draw calls)
  group.add(new three.Mesh(mergeStaticGeometries(three, emeraldParts), materials.emeraldMarble));
  group.add(new three.Mesh(mergeStaticGeometries(three, obsidianParts), materials.obsidianStone));
  group.add(new three.Mesh(mergeStaticGeometries(three, goldParts), materials.liquidGold));
  group.add(new three.Mesh(mergeStaticGeometries(three, velvetParts), materials.velvetEmerald));
  group.add(new three.Mesh(mergeStaticGeometries(three, lanternParts), materials.emberGlow));
  group.add(new three.Mesh(mergeStaticGeometries(three, aoParts), materials.contactAo));

  // 7. Luminous Sanctuary Backing Inside Each Open Doorway (1 draw call via aSlot attribute)
  const doorGlowValues = [0.22, 0.22, 0.22, 0.22, 0.22];
  const portalUniforms = {
    uTime: { value: 0 },
    uDoorGlows: { value: doorGlowValues },
  };
  const portalGeo = createPortalBackingGeometries(three, WING_DOOR_PLACEMENTS);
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
      uniform float uDoorGlows[5];

      void main() {
        int idx = int(clamp(floor(vSlot + 0.5), 0.0, 4.0));
        float glow = uDoorGlows[0];
        if (idx == 1) glow = uDoorGlows[1];
        else if (idx == 2) glow = uDoorGlows[2];
        else if (idx == 3) glow = uDoorGlows[3];
        else if (idx == 4) glow = uDoorGlows[4];

        float archY = clamp((vUv.y - 0.62) / 0.38, 0.0, 1.0);
        float halfWidth = pow(max(0.0, 1.0 - archY * archY), 0.56) * 0.49;
        float archAlpha = 1.0 - smoothstep(halfWidth - 0.03, halfWidth + 0.015, abs(vUv.x - 0.5));
        if (archAlpha < 0.01) discard;

        // Atmospheric recessed sanctuary corridor gradient: deep obsidian outer reveal -> moody emerald -> muted lantern warmth
        float vignette = smoothstep(0.0, 0.46, 0.5 - abs(vUv.x - 0.5)) * smoothstep(0.0, 0.25, vUv.y);
        vec2 c = vec2((vUv.x - 0.5) * 1.45, (vUv.y - 0.42) * 1.15);
        float rad = exp(-dot(c, c) * 3.4);

        vec3 obsidianWall = vec3(0.018, 0.055, 0.068);
        vec3 deepEmerald = vec3(0.055, 0.185, 0.215);
        vec3 warmLantern = vec3(0.76, 0.58, 0.24);
        vec3 col = mix(obsidianWall, deepEmerald, rad * vignette);
        col = mix(col, warmLantern, pow(rad, 2.2) * (0.34 + 0.46 * glow) * vignette);
        float shimmer = 0.94 + 0.06 * sin(uTime * 2.2 + vSlot);
        gl_FragColor = vec4(col * (0.48 + glow * 0.52) * shimmer, 0.96 * archAlpha);
      }
    `,
  });
  group.add(new three.Mesh(portalGeo, portalMat));

  // 8. Articulated 10 Swinging Shutters (2 per door across 5 Grand Wing Doors -> 2 instanced draw calls!)
  const shutterGeo = new three.BoxGeometry(0.76, 3.12, 0.12);
  const shutterInstanced = new three.InstancedMesh(shutterGeo, materials.obsidianStone, 10);
  shutterInstanced.frustumCulled = false;

  const shutterTrimGeo = new three.OctahedronGeometry(0.14, 0);
  const shutterTrimInstanced = new three.InstancedMesh(shutterTrimGeo, materials.girihTrim, 10);
  shutterTrimInstanced.frustumCulled = false;

  group.add(shutterInstanced, shutterTrimInstanced);

  const shutterDummy = new three.Object3D();
  const shutterTrimDummy = new three.Object3D();
  const doorOpenState = [0, 0, 0, 0, 0];
  let activeFocusedActId: string | null = null;
  let activeFocusStrength = 1;

  function applyDoorShutterMatrices(slotIndex: number, openProgress: number): void {
    const door = WING_DOOR_PLACEMENTS[slotIndex]!;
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
        door.yBase + 1.56 * s,
        hz - sinL * localMidX
      );
      shutterDummy.rotation.set(0, leafYaw, 0);
      shutterDummy.scale.setScalar(s);
      shutterDummy.updateMatrix();
      shutterInstanced.setMatrixAt(slotIndex * 2 + leafIdx, shutterDummy.matrix);

      shutterTrimDummy.position.set(
        hx + cosL * localMidX + sinL * (0.08 * s),
        door.yBase + 1.52 * s,
        hz - sinL * localMidX + cosL * (0.08 * s)
      );
      shutterTrimDummy.rotation.set(0, leafYaw, 0);
      shutterTrimDummy.scale.setScalar(s);
      shutterTrimDummy.updateMatrix();
      shutterTrimInstanced.setMatrixAt(slotIndex * 2 + leafIdx, shutterTrimDummy.matrix);
    }

    shutterInstanced.instanceMatrix.needsUpdate = true;
    shutterTrimInstanced.instanceMatrix.needsUpdate = true;
  }

  for (let i = 0; i < WING_DOOR_PLACEMENTS.length; i += 1) {
    applyDoorShutterMatrices(i, 0);
  }

  // 9. Single 2048x512 Urdu Nastaleeq Plaque Atlas (1 draw call) with per-door focus boost
  const plaqueAtlasCanvas =
    typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (plaqueAtlasCanvas) {
    plaqueAtlasCanvas.width = 2048;
    plaqueAtlasCanvas.height = 512;
  }

  let plaqueTexture: THREE.Texture;
  if (plaqueAtlasCanvas) {
    const tex = new three.CanvasTexture(plaqueAtlasCanvas);
    tex.colorSpace = three.SRGBColorSpace;
    tex.minFilter = three.LinearFilter;
    tex.magFilter = three.LinearFilter;
    tex.generateMipmaps = false;
    plaqueTexture = tex;
  } else {
    plaqueTexture = new three.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, three.RGBAFormat);
  }
  plaqueTexture.needsUpdate = true;

  const focusWeights = [1, 1, 1, 1, 1];
  const plaqueUniforms = {
    uAtlas: { value: plaqueTexture },
    uTime: { value: 0 },
    uHasAtlas: { value: 0 },
    uFocusWeights: { value: focusWeights },
  };
  const plaqueGeo = createWingArchPlaqueGeometries(three, WING_DOOR_PLACEMENTS);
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
      uniform float uFocusWeights[5];

      void main() {
        if (uHasAtlas < 0.5) discard;
        vec4 tex = texture2D(uAtlas, vUv);
        if (tex.a < 0.04) discard;
        int idx = int(clamp(floor(vSlot + 0.5), 0.0, 4.0));
        float fWeight = uFocusWeights[0];
        if (idx == 1) fWeight = uFocusWeights[1];
        else if (idx == 2) fWeight = uFocusWeights[2];
        else if (idx == 3) fWeight = uFocusWeights[3];
        else if (idx == 4) fWeight = uFocusWeights[4];

        float sweep = exp(-pow(fract(vUv.x * 5.0) - fract(uTime * 0.2), 2.0) * 18.0) * 0.32;
        vec3 col = (tex.rgb + vec3(1.0, 0.95, 0.78) * sweep) * fWeight;
        gl_FragColor = vec4(col, tex.a * clamp(fWeight, 0.35, 1.0));
      }
    `,
  });
  const plaqueMesh = new three.Mesh(plaqueGeo, plaqueMat);
  plaqueMesh.frustumCulled = false;
  group.add(plaqueMesh);

  // Invisible off-graph Raycast Hit Boxes (0 GPU draw calls, generous thumb size for 320-430px phones)
  const hitGeo = new three.BoxGeometry(2.6, 4.8, 1.1);
  const hitMat = new three.MeshBasicMaterial();
  const doorHitMeshes: THREE.Mesh[] = WING_DOOR_PLACEMENTS.map((door) => {
    const s = door.scale;
    const sinR = Math.sin(door.rotY);
    const cosR = Math.cos(door.rotY);
    const hitMesh = new three.Mesh(hitGeo, hitMat);
    hitMesh.position.set(door.x + sinR * (0.15 * s), door.yBase + 2.2 * s, door.z + cosR * (0.15 * s));
    hitMesh.rotation.set(0, door.rotY, 0);
    hitMesh.scale.setScalar(s);
    hitMesh.userData.actId = door.actId;
    hitMesh.updateMatrixWorld(true);
    return hitMesh;
  });

  // FPP human eye-level focus targets aligned along each staggered door's exact outward normal
  const anchors: WingDoorAnchor[] = WING_DOOR_PLACEMENTS.map((p) => {
    const sinR = Math.sin(p.rotY);
    const cosR = Math.cos(p.rotY);
    const standOff = 6.2 * p.scale;
    const fppEyeY = p.actId === 'act-3' ? 1.68 : 1.66;
    return {
      actId: p.actId,
      titleUrdu: p.titleUrdu,
      worldPosition: [p.x, p.yBase + 2.45 * p.scale, p.z] as const,
      focusTarget: [
        Number((p.x + sinR * standOff).toFixed(2)),
        fppEyeY,
        Number((p.z + cosR * standOff).toFixed(2)),
      ] as const,
    };
  });

  const projCheckVec = new three.Vector3();

  function refreshUniformFocusAndGlow(): void {
    for (let i = 0; i < WING_DOOR_PLACEMENTS.length; i += 1) {
      const p = WING_DOOR_PLACEMENTS[i]!;
      const openVal = doorOpenState[i] ?? 0;
      if (activeFocusedActId === null) {
        focusWeights[i] = 1.0;
        doorGlowValues[i] = 0.22 + openVal * 0.95;
      } else if (p.actId === activeFocusedActId) {
        focusWeights[i] = 1.0 + activeFocusStrength * 0.35;
        doorGlowValues[i] = 0.55 + openVal * 1.15;
      } else {
        focusWeights[i] = 0.42;
        doorGlowValues[i] = 0.08 + openVal * 0.65;
      }
    }
  }

  function setWingDoorOpenProgress(actId: string, progress: number): void {
    const idx = WING_DOOR_PLACEMENTS.findIndex((p) => p.actId === actId);
    if (idx < 0) return;
    const clamped = Math.max(0, Math.min(1, progress));
    if (Math.abs((doorOpenState[idx] ?? 0) - clamped) < 0.0005) {
      return;
    }
    doorOpenState[idx] = clamped;
    applyDoorShutterMatrices(idx, clamped);
    refreshUniformFocusAndGlow();
  }

  function setFocusedWingDoor(actId: string | null, strength = 1): void {
    activeFocusedActId = actId;
    activeFocusStrength = Math.max(0, Math.min(1, strength));
    refreshUniformFocusAndGlow();
  }

  function setWingDoorNamesCanvases(entries: readonly WingDoorPlaqueCanvasEntry[]): void {
    if (!plaqueAtlasCanvas) return;
    const ctx2d = plaqueAtlasCanvas.getContext('2d');
    if (!ctx2d) return;

    const slotWidth = plaqueAtlasCanvas.width / WING_DOOR_PLACEMENTS.length;
    const slotHeight = plaqueAtlasCanvas.height;
    ctx2d.clearRect(0, 0, plaqueAtlasCanvas.width, plaqueAtlasCanvas.height);

    for (let slot = 0; slot < WING_DOOR_PLACEMENTS.length; slot += 1) {
      const target = WING_DOOR_PLACEMENTS[slot]!;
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
    let visibleCount = 0;
    for (const p of WING_DOOR_PLACEMENTS) {
      projCheckVec.set(p.x, p.yBase + 2.0, p.z).project(camera);
      if (
        projCheckVec.z >= -1 &&
        projCheckVec.z <= 1 &&
        Math.abs(projCheckVec.x) <= 0.98 &&
        Math.abs(projCheckVec.y) <= 0.98
      ) {
        visibleCount += 1;
      }
    }
    return visibleCount;
  }

  function update(elapsedSec: number): void {
    waterUniforms.uTime.value = elapsedSec;
    plaqueUniforms.uTime.value = elapsedSec;
    portalUniforms.uTime.value = elapsedSec;
  }

  function dispose(): void {
    plaqueTexture.dispose();
    plaqueGeo.dispose();
    plaqueMat.dispose();
    portalGeo.dispose();
    portalMat.dispose();
    shutterGeo.dispose();
    shutterTrimGeo.dispose();
    hauzWaterGeo.dispose();
    hauzWaterMat.dispose();
    hitGeo.dispose();
    hitMat.dispose();
  }

  return {
    group,
    getWingDoorWorldAnchors: () => anchors,
    getRaycastHitMeshes: () => doorHitMeshes,
    getDoorDepthSpreadZ: () => Number(DOOR_DEPTH_SPREAD_Z.toFixed(2)),
    countVisibleWingDoors,
    setWingDoorNamesCanvases,
    setWingDoorOpenProgress,
    setFocusedWingDoor,
    update,
    dispose,
  };
}
