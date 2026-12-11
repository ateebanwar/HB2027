import type * as THREE from 'three';
import { PALACE_PHOTO_FRAME_MANIFEST } from '@core/contracts/photo-frames';
import type { ThreeNamespace } from '../loader';
import type { MansionInteriorMaterialBundle } from '../materials/mansion-interior-materials';
import { mergeStaticGeometries, type MergeGeometryPart } from '../utils/geometry-merge';

export interface RoomDoorPlacement {
  readonly actId: string;
  readonly x: number;
  readonly yBase: number;
  readonly z: number;
  readonly rotY: number;
  readonly scale: number;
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

export interface SuiteNavDescriptor {
  readonly actId: string;
  readonly hallFloorY: number;
  readonly roomFloorY: number;
  readonly doorThresholdPos: readonly [number, number, number];
  readonly foyerEndPos: readonly [number, number, number];
  readonly roomCenterPos: readonly [number, number, number];
}

export interface MansionRoomsAndDecorHandle {
  readonly group: THREE.Group;
  readonly clockLightsGroup: THREE.Group;
  getWalkableObjects(): THREE.Object3D[];
  getObstacleObjects(): THREE.Object3D[];
  getDoorBlockerMesh(actId: string): THREE.Object3D | null;
  getWallTapHitMeshes(): THREE.Object3D[];
  getWallTapTargets(): readonly WallTapTargetSpec[];
  getSuiteNavDescriptors(): readonly SuiteNavDescriptor[];
  getDynamicRoomLightTargets(): readonly {
    readonly actId: string;
    readonly centerX: number;
    readonly centerY: number;
    readonly centerZ: number;
  }[];
  setStencilMasked(enabled: boolean): void;
  update(elapsedSec: number, camera?: THREE.Camera): void;
  dispose(): void;
}

const EYE_HEIGHT = 1.65;
const SUITE_WIDTH = 13.5;
const SUITE_DEPTH = 14.5;
const SUITE_HEIGHT = 5.0;

// Asymmetric lateral offsets (in room local X) preventing ANY overlap between adjacent 13.5m chambers
const SUITE_LATERAL_OFFSETS: Readonly<Record<string, number>> = {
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

function composeMat(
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

/** Paints a 1024x1024 antique ivory Roman-numeral analog clock dial texture. */
function createClockDialCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const cx = 512;
  const cy = 512;

  const grad = ctx.createRadialGradient(cx, cy, 40, cx, cy, 500);
  grad.addColorStop(0, '#f4ebd6');
  grad.addColorStop(0.75, '#e2d2b0');
  grad.addColorStop(1, '#bfa678');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, 504, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#3a2a16';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(cx, cy, 464, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#8b6a2c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 424, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 260, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 60; i += 1) {
    const a = (i / 60) * Math.PI * 2 - Math.PI * 0.5;
    const isHour = i % 5 === 0;
    const r0 = isHour ? 428 : 444;
    const r1 = 460;
    ctx.strokeStyle = isHour ? '#261a0e' : '#5e4628';
    ctx.lineWidth = isHour ? 8 : 3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }

  const romans = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  ctx.fillStyle = '#24180c';
  ctx.font = 'bold 74px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2 - Math.PI * 0.5;
    const tx = cx + Math.cos(a) * 348;
    const ty = cy + Math.sin(a) * 348;
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(a + Math.PI * 0.5);
    ctx.fillText(romans[i]!, 0, 0);
    ctx.restore();
  }

  ctx.fillStyle = '#6c5024';
  ctx.font = 'italic 30px Georgia, serif';
  ctx.fillText('QASR-E-KAINAAT', cx, cy + 145);

  return canvas;
}

interface RoomFramePlacementSpec {
  readonly slotId: string;
  readonly actId?: string;
  readonly pos: readonly [number, number, number];
  readonly rotY: number;
  readonly width: number;
  readonly height: number;
  readonly floorY: number;
}

/**
 * Builds:
 * 1) Real-Time 3D Antique Gold & Ivory Analog Wall Clock (live Date hours/min/sec hands),
 * 2) Sculpted 3D Golden Photo Frames on entrance inner wall, grand hall & all 9 expanded suites,
 * 3) All 9 spacious (9.6m x 10.8m x 4.4m) enclosed walkable suites with zero wall overlap,
 * 4) Interactive raycast hit boxes & viewing standpoints for shortest-path Tap-to-Walk navigation.
 */
export function buildRoomsClockAndFrames(
  three: ThreeNamespace,
  materials: MansionInteriorMaterialBundle,
  doorPlacements: readonly RoomDoorPlacement[],
  maxAnisotropy = 4
): MansionRoomsAndDecorHandle {
  const group = new three.Group();
  group.name = 'mansion-rooms-clock-frames';
  const clockLightsGroup = new three.Group();
  group.add(clockLightsGroup);

  const wallParts: MergeGeometryPart[] = [];
  const moldingParts: MergeGeometryPart[] = [];
  const carraraParts: MergeGeometryPart[] = [];
  const floorParts: MergeGeometryPart[] = [];
  const rugParts: MergeGeometryPart[] = [];
  const walnutParts: MergeGeometryPart[] = [];
  const leatherParts: MergeGeometryPart[] = [];
  const velvetRoseParts: MergeGeometryPart[] = [];
  const velvetEmeraldParts: MergeGeometryPart[] = [];
  const brassParts: MergeGeometryPart[] = [];
  const coveParts: MergeGeometryPart[] = [];
  const palmParts: MergeGeometryPart[] = [];
  const walkableParts: MergeGeometryPart[] = [];
  const obstacleParts: MergeGeometryPart[] = [];

  // ---------------------------------------------------------------------------
  // 1. REAL-TIME 3D ANALOG WALL CLOCKS (Upper Feature Wall + Prominent Ground-Level Clock)
  // ---------------------------------------------------------------------------
  const clockX = 0;
  const clockY = 6.55;
  const clockZ = -23.62;
  const groundClockX = 3.0;
  const groundClockY = 2.25;
  const groundClockZ = -23.62;

  const bezelGeo = new three.TorusGeometry(0.86, 0.075, 10, 32);
  const innerRimGeo = new three.TorusGeometry(0.76, 0.028, 8, 28);
  const clockBackGeo = new three.CylinderGeometry(0.88, 0.88, 0.14, 28);
  clockBackGeo.rotateX(Math.PI * 0.5);
  const finialGeo = new three.OctahedronGeometry(0.16, 0);

  const dialCanvas = createClockDialCanvas();
  const dialTex: THREE.Texture = dialCanvas
    ? (() => {
        const tex = new three.CanvasTexture(dialCanvas);
        tex.colorSpace = three.SRGBColorSpace;
        tex.anisotropy = Math.max(1, maxAnisotropy);
        return tex;
      })()
    : new three.DataTexture(new Uint8Array([240, 230, 200, 255]), 1, 1, three.RGBAFormat);
  dialTex.needsUpdate = true;

  const dialGeo = new three.CircleGeometry(0.78, 32);
  const clockGlassGeo = new three.CircleGeometry(0.79, 32);
  const dialMat = new three.MeshStandardMaterial({
    map: dialTex,
    roughness: 0.36,
    metalness: 0.04,
    envMapIntensity: 0.55,
  });

  const hourHandGeo = new three.BoxGeometry(0.056, 0.42, 0.02);
  hourHandGeo.translate(0, 0.17, 0);
  const minHandGeo = new three.BoxGeometry(0.038, 0.62, 0.018);
  minHandGeo.translate(0, 0.27, 0);
  const secHandGeo = new three.BoxGeometry(0.016, 0.68, 0.012);
  secHandGeo.translate(0, 0.25, 0);
  const bossGeo = new three.CylinderGeometry(0.055, 0.055, 0.04, 12);
  bossGeo.rotateX(Math.PI * 0.5);

  const handDarkMat = new three.MeshStandardMaterial({
    color: 0x1e1610,
    metalness: 0.65,
    roughness: 0.28,
  });
  const secGoldMat = new three.MeshStandardMaterial({
    color: 0xc97b28,
    metalness: 0.85,
    roughness: 0.22,
  });

  const hourPivots: THREE.Group[] = [];
  const minPivots: THREE.Group[] = [];
  const secPivots: THREE.Group[] = [];

  function mountAnalogClock(
    name: string,
    cx: number,
    cy: number,
    cz: number,
    scaleVal = 1.0
  ): THREE.Group {
    const cg = new three.Group();
    cg.name = name;
    cg.position.set(cx, cy, cz);
    cg.scale.setScalar(scaleVal);

    const bezelMesh = new three.Mesh(bezelGeo, materials.mirrorGoldBrass);
    bezelMesh.position.z = 0.05;
    const innerRimMesh = new three.Mesh(innerRimGeo, materials.brushedBrass);
    innerRimMesh.position.z = 0.07;
    const clockBackMesh = new three.Mesh(clockBackGeo, materials.carvedWalnut);
    clockBackMesh.position.z = -0.02;
    const topFinial = new three.Mesh(finialGeo, materials.mirrorGoldBrass);
    topFinial.position.set(0, 1.03, 0.04);
    topFinial.scale.set(0.75, 1.25, 0.55);
    const botFinial = new three.Mesh(finialGeo, materials.mirrorGoldBrass);
    botFinial.position.set(0, -1.03, 0.04);
    botFinial.scale.set(0.65, 1.15, 0.55);

    const dialMesh = new three.Mesh(dialGeo, dialMat);
    dialMesh.position.z = 0.056;
    const glassCoverMesh = new three.Mesh(clockGlassGeo, materials.photoFrameGlassMat);
    glassCoverMesh.position.z = 0.128;

    const hPiv = new three.Group();
    hPiv.position.z = 0.076;
    hPiv.add(new three.Mesh(hourHandGeo, handDarkMat));

    const mPiv = new three.Group();
    mPiv.position.z = 0.092;
    mPiv.add(new three.Mesh(minHandGeo, handDarkMat));

    const sPiv = new three.Group();
    sPiv.position.z = 0.106;
    sPiv.add(new three.Mesh(secHandGeo, secGoldMat));

    const centerBoss = new three.Mesh(bossGeo, materials.mirrorGoldBrass);
    centerBoss.position.z = 0.114;

    hourPivots.push(hPiv);
    minPivots.push(mPiv);
    secPivots.push(sPiv);

    cg.add(
      clockBackMesh,
      bezelMesh,
      innerRimMesh,
      topFinial,
      botFinial,
      dialMesh,
      hPiv,
      mPiv,
      sPiv,
      centerBoss,
      glassCoverMesh
    );
    cg.traverse((o) => {
      o.frustumCulled = false;
    });
    group.add(cg);
    return cg;
  }

  mountAnalogClock('antique-analog-wall-clock', clockX, clockY, clockZ, 1.0);
  mountAnalogClock('ground-analog-wall-clock', groundClockX, groundClockY, groundClockZ, 0.94);

  // ---------------------------------------------------------------------------
  // 2. PHOTO FRAME MOUNT COORDINATES (Inner Entrance Wall, Hall & All 9 Suites)
  // ---------------------------------------------------------------------------
  const frameSpecs: RoomFramePlacementSpec[] = [
    { slotId: 'hall-entrance-left', pos: [-4.6, 1.82, 2.48], rotY: Math.PI, width: 1.55, height: 1.25, floorY: 0 },
    { slotId: 'hall-entrance-right', pos: [4.6, 1.82, 2.48], rotY: Math.PI, width: 1.55, height: 1.25, floorY: 0 },
    { slotId: 'hall-west-1', pos: [-11.73, 1.85, -15.0], rotY: Math.PI * 0.5, width: 1.55, height: 1.25, floorY: 0 },
    { slotId: 'hall-west-2', pos: [-11.73, 5.55, -16.0], rotY: Math.PI * 0.5, width: 1.65, height: 1.3, floorY: 3.85 },
    { slotId: 'hall-east-1', pos: [11.73, 1.85, -17.3], rotY: -Math.PI * 0.5, width: 1.55, height: 1.25, floorY: 0 },
    { slotId: 'hall-east-2', pos: [11.73, 5.55, -16.0], rotY: -Math.PI * 0.5, width: 1.65, height: 1.3, floorY: 3.85 },
    { slotId: 'hall-rear-left', pos: [-4.4, 1.85, -23.76], rotY: 0, width: 1.75, height: 1.35, floorY: 0 },
    { slotId: 'hall-rear-right', pos: [6.2, 1.85, -23.76], rotY: 0, width: 1.75, height: 1.35, floorY: 0 },
  ];

  // ---------------------------------------------------------------------------
  // 3. BUILD ALL 9 EXPANDED ROYAL SUITES (9.6m x 10.8m x 4.4m, ZERO OVERLAP)
  // ---------------------------------------------------------------------------
  const doorBlockerMap = new Map<string, THREE.Mesh>();
  const doorBlockerMat = new three.MeshBasicMaterial();
  const roomLightTargets: Array<{
    readonly actId: string;
    readonly centerX: number;
    readonly centerY: number;
    readonly centerZ: number;
  }> = [];
  const suiteNavDescriptors: SuiteNavDescriptor[] = [];

  function pushRoomBrassPlanter(roomMat: THREE.Matrix4, lx: number, ly: number, lz: number): void {
    const baseMat = roomMat.clone().multiply(composeMat(three, lx, ly, lz));
    brassParts.push(
      { geometry: new three.CylinderGeometry(0.32, 0.22, 0.44, 10, 1), matrix: baseMat.clone().multiply(composeMat(three, 0, 0.22, 0)) },
      { geometry: new three.TorusGeometry(0.32, 0.03, 6, 12), matrix: baseMat.clone().multiply(composeMat(three, 0, 0.44, 0, 0, Math.PI * 0.5)) }
    );
    for (let f = 0; f < 9; f += 1) {
      const ang = (f / 9) * Math.PI * 2;
      const tilt = 0.4 + (f % 3) * 0.18;
      const frondGeo = new three.ConeGeometry(0.14, 0.92, 4);
      frondGeo.translate(0, 0.46, 0);
      palmParts.push({
        geometry: frondGeo,
        matrix: baseMat.clone().multiply(composeMat(three, Math.cos(ang) * 0.1, 0.42, Math.sin(ang) * 0.1, ang, tilt)),
      });
    }
  }

  // Asymmetric doorway hole builder inside a 9.6m x suiteHeight front wall
  function buildSuiteFrontWallGeo(doorLocalXInSuite: number, wallHeight: number): THREE.BufferGeometry {
    const halfW = SUITE_WIDTH * 0.5;
    const shape = new three.Shape();
    shape.moveTo(-halfW, 0);
    shape.lineTo(halfW, 0);
    shape.lineTo(halfW, wallHeight);
    shape.lineTo(-halfW, wallHeight);
    shape.closePath();

    const hole = new three.Path();
    hole.moveTo(doorLocalXInSuite - 0.85, 0);
    hole.lineTo(doorLocalXInSuite - 0.85, 1.94);
    hole.quadraticCurveTo(doorLocalXInSuite - 0.85, 2.96, doorLocalXInSuite, 3.02);
    hole.quadraticCurveTo(doorLocalXInSuite + 0.85, 2.96, doorLocalXInSuite + 0.85, 1.94);
    hole.lineTo(doorLocalXInSuite + 0.85, 0);
    hole.closePath();
    shape.holes.push(hole);

    return new three.ExtrudeGeometry(shape, {
      depth: 0.22,
      bevelEnabled: false,
      curveSegments: 8,
    });
  }

  const LOUNGE_ROOMS = new Set(['act-1', 'act-4', 'upper-2']);
  const STUDY_ROOMS = new Set(['act-2', 'act-5', 'upper-3']);
  const vTmp = new three.Vector3();

  const crystalParts: MergeGeometryPart[] = [];

  for (const door of doorPlacements) {
    const isUpper = door.yBase > 1.0;
    const isSideDoor = Math.abs(door.x) > 10;
    const suiteH = SUITE_HEIGHT;
    const sinD = Math.sin(door.rotY);
    const cosD = Math.cos(door.rotY);

    // Side chambers sit behind a 3.0m foyer so 5.0m tall ground & upper chambers clear 100% without intersection
    const foyerDepth = isSideDoor ? 3.0 : 0.0;
    const suiteFloorRelY = isUpper ? 1.4 : 0.0;
    const worldRoomFloorY = door.yBase + suiteFloorRelY;

    const lateralX = SUITE_LATERAL_OFFSETS[door.actId] ?? 0;
    const rx = door.x - sinD * 0.28;
    const ry = door.yBase;
    const rz = door.z - cosD * 0.28;
    const doorFrameMat = composeMat(three, rx, ry, rz, door.rotY);

    // Suite frame centered laterally at `lateralX` and recessed behind `foyerDepth`
    const suiteOriginMat = doorFrameMat
      .clone()
      .multiply(composeMat(three, lateralX, suiteFloorRelY, -foyerDepth));

    // Dynamic door blocker box spanning archway (removed when doorOpenProgress >= 0.65)
    const blockerGeo = new three.BoxGeometry(1.78, 3.2, 0.45);
    const blockerMesh = new three.Mesh(blockerGeo, doorBlockerMat);
    blockerMesh.position.set(door.x, door.yBase + 1.6, door.z);
    blockerMesh.rotation.y = door.rotY;
    blockerMesh.updateMatrixWorld(true);
    doorBlockerMap.set(door.actId, blockerMesh);

    if (isSideDoor && isUpper) {
      floorParts.push({
        geometry: new three.BoxGeometry(2.3, 0.16, 3.2),
        matrix: doorFrameMat.clone().multiply(composeMat(three, 0, -0.08, -1.5)),
      });
      wallParts.push(
        { geometry: new three.BoxGeometry(3.2, 4.4, 0.2), matrix: doorFrameMat.clone().multiply(composeMat(three, -1.18, 2.2, -1.5, Math.PI * 0.5)) },
        { geometry: new three.BoxGeometry(3.2, 4.4, 0.2), matrix: doorFrameMat.clone().multiply(composeMat(three, 1.18, 2.2, -1.5, Math.PI * 0.5)) },
        { geometry: new three.BoxGeometry(2.5, 0.2, 3.2), matrix: doorFrameMat.clone().multiply(composeMat(three, 0, 4.5, -1.5)) }
      );
      obstacleParts.push(
        { geometry: new three.BoxGeometry(0.28, 4.4, 3.2), matrix: doorFrameMat.clone().multiply(composeMat(three, -1.18, 2.2, -1.5)) },
        { geometry: new three.BoxGeometry(0.28, 4.4, 3.2), matrix: doorFrameMat.clone().multiply(composeMat(three, 1.18, 2.2, -1.5)) }
      );
      // 7 glowing bright white-ivory Carrara marble steps rising smoothly from 3.85m -> 5.25m
      const foyerSteps = 7;
      for (let fsIdx = 0; fsIdx < foyerSteps; fsIdx += 1) {
        const sy = ((fsIdx + 1) / foyerSteps) * suiteFloorRelY;
        const sz = -0.35 - fsIdx * 0.36;
        carraraParts.push({
          geometry: new three.BoxGeometry(2.14, sy + 0.04, 0.38),
          matrix: doorFrameMat.clone().multiply(composeMat(three, 0, sy * 0.5, sz)),
        });
        brassParts.push({
          geometry: new three.BoxGeometry(2.14, 0.03, 0.05),
          matrix: doorFrameMat.clone().multiply(composeMat(three, 0, sy + 0.02, sz + 0.18)),
        });
        walkableParts.push({
          geometry: new three.BoxGeometry(2.2, 0.14, 0.65),
          matrix: doorFrameMat.clone().multiply(composeMat(three, 0, sy - 0.06, sz)),
        });
      }
      walkableParts.push({
        geometry: new three.BoxGeometry(2.3, 0.14, 1.1),
        matrix: doorFrameMat.clone().multiply(composeMat(three, 0, -0.06, 0.1)),
      });
    } else if (isSideDoor) {
      // Ground side portal entry gallery (0..3.55m height so upper 3.85m deck & foyers clear 100%)
      floorParts.push({
        geometry: new three.BoxGeometry(2.3, 0.16, 3.2),
        matrix: doorFrameMat.clone().multiply(composeMat(three, 0, -0.08, -1.5)),
      });
      wallParts.push(
        { geometry: new three.BoxGeometry(3.2, 3.55, 0.2), matrix: doorFrameMat.clone().multiply(composeMat(three, -1.18, 1.775, -1.5, Math.PI * 0.5)) },
        { geometry: new three.BoxGeometry(3.2, 3.55, 0.2), matrix: doorFrameMat.clone().multiply(composeMat(three, 1.18, 1.775, -1.5, Math.PI * 0.5)) },
        { geometry: new three.BoxGeometry(2.5, 0.16, 3.2), matrix: doorFrameMat.clone().multiply(composeMat(three, 0, 3.63, -1.5)) }
      );
      obstacleParts.push(
        { geometry: new three.BoxGeometry(0.28, 3.55, 3.2), matrix: doorFrameMat.clone().multiply(composeMat(three, -1.18, 1.775, -1.5)) },
        { geometry: new three.BoxGeometry(0.28, 3.55, 3.2), matrix: doorFrameMat.clone().multiply(composeMat(three, 1.18, 1.775, -1.5)) }
      );
      walkableParts.push({
        geometry: new three.BoxGeometry(2.3, 0.16, 3.8),
        matrix: doorFrameMat.clone().multiply(composeMat(three, 0, -0.07, -1.3)),
      });
    } else {
      // Smooth ground sill bridge into rear sanctuary chamber
      walkableParts.push({
        geometry: new three.BoxGeometry(2.2, 0.14, 1.2),
        matrix: doorFrameMat.clone().multiply(composeMat(three, 0, -0.06, 0.15)),
      });
    }

    // Grand Palatial Chamber (13.5m wide x 14.5m deep x 5.0m ceiling height)
    const halfW = SUITE_WIDTH * 0.5;
    const midZ = -SUITE_DEPTH * 0.5;
    const doorLocalXInSuite = -lateralX;

    vTmp.set(0, 0, midZ).applyMatrix4(suiteOriginMat);
    const roomCenterWorld: readonly [number, number, number] = [vTmp.x, worldRoomFloorY, vTmp.z];
    roomLightTargets.push({
      actId: door.actId,
      centerX: vTmp.x,
      centerY: worldRoomFloorY + 3.85,
      centerZ: vTmp.z,
    });

    vTmp.set(0, 0, -0.6).applyMatrix4(doorFrameMat);
    const foyerStartPos: readonly [number, number, number] = [vTmp.x, door.yBase, vTmp.z];
    vTmp.set(doorLocalXInSuite, 0, -0.9).applyMatrix4(suiteOriginMat);
    const foyerEndPos: readonly [number, number, number] = [vTmp.x, worldRoomFloorY, vTmp.z];

    suiteNavDescriptors.push({
      actId: door.actId,
      hallFloorY: door.yBase,
      roomFloorY: worldRoomFloorY,
      doorThresholdPos: foyerStartPos,
      foyerEndPos,
      roomCenterPos: roomCenterWorld,
    });

    // Hardwood floor & walkable collider across full 9.6m x 10.8m suite
    floorParts.push({
      geometry: new three.BoxGeometry(SUITE_WIDTH, 0.16, SUITE_DEPTH),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, -0.08, midZ)),
    });
    walkableParts.push({
      geometry: new three.BoxGeometry(SUITE_WIDTH, 0.16, SUITE_DEPTH + 0.5),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, -0.08, midZ + 0.15)),
    });

    // Ceiling + Coffered Crown Molding (clears upper balcony slab at 3.85m cleanly when ground suite)
    wallParts.push({
      geometry: new three.BoxGeometry(SUITE_WIDTH + 0.2, 0.14, SUITE_DEPTH + 0.2),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH + 0.06, midZ)),
    });
    moldingParts.push(
      { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.2, 0.16, 0.14), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.09, -SUITE_DEPTH + 0.12)) },
      { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.2, 0.16, 0.14), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.09, -0.12)) },
      { geometry: new three.BoxGeometry(0.14, 0.16, SUITE_DEPTH - 0.2), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + 0.12, suiteH - 0.09, midZ)) },
      { geometry: new three.BoxGeometry(0.14, 0.16, SUITE_DEPTH - 0.2), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - 0.12, suiteH - 0.09, midZ)) }
    );

    // 4 Enclosed Moody Sandstone Suite Walls + Dado Rails
    const frontWallGeo = buildSuiteFrontWallGeo(doorLocalXInSuite, suiteH);
    wallParts.push(
      { geometry: frontWallGeo, matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0, -0.2)) },
      { geometry: new three.BoxGeometry(SUITE_WIDTH + 0.2, suiteH, 0.22), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH * 0.5, -SUITE_DEPTH - 0.08)) },
      { geometry: new three.BoxGeometry(0.22, suiteH, SUITE_DEPTH + 0.2), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW - 0.08, suiteH * 0.5, midZ)) },
      { geometry: new three.BoxGeometry(0.22, suiteH, SUITE_DEPTH + 0.2), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW + 0.08, suiteH * 0.5, midZ)) }
    );

    // Dado chair rails inside the 9.6m x 10.8m room
    moldingParts.push(
      { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.1, 0.12, 0.08), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 1.0, -SUITE_DEPTH + 0.06)) },
      { geometry: new three.BoxGeometry(0.08, 0.12, SUITE_DEPTH - 0.1), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + 0.06, 1.0, midZ)) },
      { geometry: new three.BoxGeometry(0.08, 0.12, SUITE_DEPTH - 0.1), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - 0.06, 1.0, midZ)) }
    );

    // Wall obstacle colliders leaving the doorway at `doorLocalXInSuite +-0.86` open
    const leftCheekW = Math.max(0.2, doorLocalXInSuite - 0.86 - -halfW);
    const rightCheekW = Math.max(0.2, halfW - (doorLocalXInSuite + 0.86));
    obstacleParts.push(
      { geometry: new three.BoxGeometry(SUITE_WIDTH + 0.4, suiteH, 0.36), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH * 0.5, -SUITE_DEPTH - 0.05)) },
      { geometry: new three.BoxGeometry(0.36, suiteH, SUITE_DEPTH + 0.4), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW - 0.05, suiteH * 0.5, midZ)) },
      { geometry: new three.BoxGeometry(0.36, suiteH, SUITE_DEPTH + 0.4), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW + 0.05, suiteH * 0.5, midZ)) },
      { geometry: new three.BoxGeometry(leftCheekW, suiteH, 0.36), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + leftCheekW * 0.5, suiteH * 0.5, -0.08)) },
      { geometry: new three.BoxGeometry(rightCheekW, suiteH, 0.36), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - rightCheekW * 0.5, suiteH * 0.5, -0.08)) }
    );

    // Grand Tiered Royal Suite Crystal Chandelier + Flanking Wall Sconces
    brassParts.push(
      { geometry: new three.CylinderGeometry(0.036, 0.036, 0.72, 8), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.36, midZ)) },
      { geometry: new three.TorusGeometry(0.92, 0.042, 8, 18), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.88, midZ, 0, Math.PI * 0.5)) },
      { geometry: new three.TorusGeometry(0.54, 0.032, 6, 14), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 1.24, midZ, 0, Math.PI * 0.5)) }
    );
    for (let k = 0; k < 8; k += 1) {
      const a = (k / 8) * Math.PI * 2;
      coveParts.push({
        geometry: new three.OctahedronGeometry(0.075, 0),
        matrix: suiteOriginMat.clone().multiply(composeMat(three, Math.cos(a) * 0.92, suiteH - 0.78, midZ + Math.sin(a) * 0.92)),
      });
      crystalParts.push({
        geometry: new three.OctahedronGeometry(0.095, 0),
        matrix: suiteOriginMat.clone().multiply(composeMat(three, Math.cos(a) * 0.92, suiteH - 1.05, midZ + Math.sin(a) * 0.92, 0, 0, 0, 0.7, 1.85, 0.7)),
      });
    }
    crystalParts.push({
      geometry: new three.OctahedronGeometry(0.14, 0),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 1.54, midZ, 0, 0, 0, 0.85, 1.9, 0.85)),
    });
    for (const sSide of [-1, 1] as const) {
      for (const szOff of [-3.0, 3.0]) {
        brassParts.push({
          geometry: new three.BoxGeometry(0.08, 0.36, 0.16),
          matrix: suiteOriginMat.clone().multiply(composeMat(three, sSide * (halfW - 0.05), 2.45, midZ + szOff)),
        });
        coveParts.push({
          geometry: new three.OctahedronGeometry(0.085, 0),
          matrix: suiteOriginMat.clone().multiply(composeMat(three, sSide * (halfW - 0.14), 2.58, midZ + szOff)),
        });
      }
    }

    // Grand Inlaid Persian Area Carpet inside 13.5m x 14.5m chamber (8.6m x 10.2m)
    rugParts.push({
      geometry: new three.BoxGeometry(8.6, 0.018, 10.2),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.009, midZ)),
    });

    // Helper mounting wall photo frames inside each 13.5m x 14.5m chamber
    const mapFrame = (slotId: string, lx: number, ly: number, lz: number, lRotY: number, w = 1.85, h = 1.42) => {
      vTmp.set(lx, ly, lz).applyMatrix4(suiteOriginMat);
      frameSpecs.push({
        slotId,
        actId: door.actId,
        pos: [vTmp.x, vTmp.y, vTmp.z],
        rotY: door.rotY + lRotY,
        width: w,
        height: h,
        floorY: worldRoomFloorY,
      });
    };

    // 2 prominent ornate golden wall photo frames inside every expanded 13.5m x 14.5m chamber!
    mapFrame(`room-${door.actId}-frame-1`, 0, 2.05, -SUITE_DEPTH + 0.05, 0, 2.15, 1.56);
    mapFrame(`room-${door.actId}-frame-2`, halfW - 0.05, 2.05, midZ, -Math.PI * 0.5, 1.88, 1.42);

    // Proportional Furnishings Across Spacious 9.6m x 10.8m Suites
    if (LOUNGE_ROOMS.has(door.actId)) {
      // Grand Lounge Suite: 3-seater vintage sofa + matching accent chairs + marble-brass coffee table + side lamps + brass planter
      walnutParts.push({
        geometry: new three.BoxGeometry(1.02, 0.14, 3.1),
        matrix: suiteOriginMat.clone().multiply(composeMat(three, -2.55, 0.14, midZ)),
      });
      velvetRoseParts.push(
        { geometry: new three.BoxGeometry(0.84, 0.2, 2.86), matrix: suiteOriginMat.clone().multiply(composeMat(three, -2.48, 0.31, midZ)) },
        { geometry: new three.BoxGeometry(0.24, 0.58, 2.92), matrix: suiteOriginMat.clone().multiply(composeMat(three, -2.92, 0.58, midZ)) },
        { geometry: new three.BoxGeometry(0.92, 0.38, 0.22), matrix: suiteOriginMat.clone().multiply(composeMat(three, -2.52, 0.4, midZ - 1.48)) },
        { geometry: new three.BoxGeometry(0.92, 0.38, 0.22), matrix: suiteOriginMat.clone().multiply(composeMat(three, -2.52, 0.4, midZ + 1.48)) }
      );
      // Coffee table
      carraraParts.push({
        geometry: new three.BoxGeometry(1.05, 0.06, 2.2),
        matrix: suiteOriginMat.clone().multiply(composeMat(three, -0.65, 0.44, midZ)),
      });
      brassParts.push({
        geometry: new three.BoxGeometry(1.08, 0.04, 2.24),
        matrix: suiteOriginMat.clone().multiply(composeMat(three, -0.65, 0.4, midZ)),
      });
      for (const lx of [-1.05, -0.25]) {
        for (const lz of [midZ - 0.95, midZ + 0.95]) {
          brassParts.push({ geometry: new three.BoxGeometry(0.05, 0.4, 0.05), matrix: suiteOriginMat.clone().multiply(composeMat(three, lx, 0.2, lz)) });
        }
      }
      // Side table + glowing warm lamp + emerald corner planter
      walnutParts.push(
        { geometry: new three.CylinderGeometry(0.36, 0.36, 0.05, 12), matrix: suiteOriginMat.clone().multiply(composeMat(three, -2.5, 0.64, midZ - 2.15)) },
        { geometry: new three.CylinderGeometry(0.05, 0.14, 0.62, 8), matrix: suiteOriginMat.clone().multiply(composeMat(three, -2.5, 0.31, midZ - 2.15)) }
      );
      brassParts.push({ geometry: new three.CylinderGeometry(0.045, 0.1, 0.26, 8), matrix: suiteOriginMat.clone().multiply(composeMat(three, -2.5, 0.78, midZ - 2.15)) });
      coveParts.push({ geometry: new three.CylinderGeometry(0.15, 0.26, 0.28, 10), matrix: suiteOriginMat.clone().multiply(composeMat(three, -2.5, 1.02, midZ - 2.15)) });
      pushRoomBrassPlanter(suiteOriginMat, 3.6, 0, -SUITE_DEPTH + 1.15);
      obstacleParts.push(
        { geometry: new three.BoxGeometry(1.3, 1.2, 4.2), matrix: suiteOriginMat.clone().multiply(composeMat(three, -2.55, 0.6, midZ - 0.3)) },
        { geometry: new three.BoxGeometry(1.25, 0.8, 2.4), matrix: suiteOriginMat.clone().multiply(composeMat(three, -0.65, 0.4, midZ)) }
      );
    } else if (STUDY_ROOMS.has(door.actId)) {
      // Grand Study Suite: carved executive walnut desk + leather study chair + guest chair + side lamp + planter (clean library walls left open!)
      walnutParts.push(
        { geometry: new three.BoxGeometry(2.2, 0.08, 1.05), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.76, midZ - 0.4)) },
        { geometry: new three.BoxGeometry(0.54, 0.74, 0.92), matrix: suiteOriginMat.clone().multiply(composeMat(three, -0.78, 0.37, midZ - 0.4)) },
        { geometry: new three.BoxGeometry(0.54, 0.74, 0.92), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0.78, 0.37, midZ - 0.4)) },
        { geometry: new three.BoxGeometry(0.62, 0.08, 0.58), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.44, midZ - 1.35)) },
        { geometry: new three.BoxGeometry(0.06, 0.44, 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(three, -0.25, 0.22, midZ - 1.58)) },
        { geometry: new three.BoxGeometry(0.06, 0.44, 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0.25, 0.22, midZ - 1.58)) },
        { geometry: new three.BoxGeometry(0.06, 0.44, 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(three, -0.25, 0.22, midZ - 1.12)) },
        { geometry: new three.BoxGeometry(0.06, 0.44, 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0.25, 0.22, midZ - 1.12)) }
      );
      leatherParts.push(
        { geometry: new three.BoxGeometry(0.58, 0.1, 0.54), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.51, midZ - 1.34)) },
        { geometry: new three.BoxGeometry(0.6, 0.62, 0.12), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.84, midZ - 1.6)) }
      );
      brassParts.push({ geometry: new three.CylinderGeometry(0.04, 0.1, 0.28, 8), matrix: suiteOriginMat.clone().multiply(composeMat(three, -0.78, 0.94, midZ - 0.25)) });
      coveParts.push({ geometry: new three.CylinderGeometry(0.13, 0.22, 0.22, 10), matrix: suiteOriginMat.clone().multiply(composeMat(three, -0.78, 1.14, midZ - 0.25)) });
      pushRoomBrassPlanter(suiteOriginMat, -3.6, 0, -SUITE_DEPTH + 1.15);
      obstacleParts.push({
        geometry: new three.BoxGeometry(2.4, 1.2, 2.2),
        matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.6, midZ - 0.9)),
      });
    } else {
      // Grand Parlor Suite: twin emerald velvet armchairs + round marble-brass table + glowing lamp + twin brass planters
      for (const side of [-1, 1] as const) {
        const cx = side * 1.95;
        const cz = midZ - 0.4;
        const cRot = -side * 0.5;
        const sc = Math.sin(cRot);
        const cc = Math.cos(cRot);
        walnutParts.push({ geometry: new three.BoxGeometry(0.92, 0.14, 0.92), matrix: suiteOriginMat.clone().multiply(composeMat(three, cx, 0.14, cz, cRot)) });
        velvetEmeraldParts.push(
          { geometry: new three.BoxGeometry(0.78, 0.18, 0.78), matrix: suiteOriginMat.clone().multiply(composeMat(three, cx, 0.3, cz, cRot)) },
          { geometry: new three.BoxGeometry(0.84, 0.62, 0.2), matrix: suiteOriginMat.clone().multiply(composeMat(three, cx - sc * 0.34, 0.6, cz - cc * 0.34, cRot)) },
          { geometry: new three.BoxGeometry(0.16, 0.34, 0.8), matrix: suiteOriginMat.clone().multiply(composeMat(three, cx - cc * 0.38, 0.41, cz + sc * 0.38, cRot)) },
          { geometry: new three.BoxGeometry(0.16, 0.34, 0.8), matrix: suiteOriginMat.clone().multiply(composeMat(three, cx + cc * 0.38, 0.41, cz - sc * 0.38, cRot)) }
        );
      }
      carraraParts.push({ geometry: new three.CylinderGeometry(0.55, 0.55, 0.06, 16), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.58, midZ - 0.8)) });
      brassParts.push(
        { geometry: new three.CylinderGeometry(0.06, 0.18, 0.56, 10), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.28, midZ - 0.8)) },
        { geometry: new three.CylinderGeometry(0.04, 0.09, 0.24, 8), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.72, midZ - 0.8)) }
      );
      coveParts.push({ geometry: new three.CylinderGeometry(0.14, 0.24, 0.24, 10), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.94, midZ - 0.8)) });
      pushRoomBrassPlanter(suiteOriginMat, -3.6, 0, -SUITE_DEPTH + 1.15);
      pushRoomBrassPlanter(suiteOriginMat, 3.6, 0, -SUITE_DEPTH + 1.15);
      obstacleParts.push({
        geometry: new three.BoxGeometry(4.9, 1.2, 1.7),
        matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.6, midZ - 0.5)),
      });
    }
  }

  // Merge room structural & furniture geometries cleanly
  const roomsWallMesh = new three.Mesh(mergeStaticGeometries(three, wallParts), materials.creamMarbleWall);
  const roomsMoldingMesh = new three.Mesh(mergeStaticGeometries(three, moldingParts), materials.ivoryMolding);
  const roomsCarraraMesh = new three.Mesh(mergeStaticGeometries(three, carraraParts), materials.brightStairMarble);
  const roomsFloorMesh = new three.Mesh(mergeStaticGeometries(three, floorParts), materials.hardwoodFloorMat);
  const roomsRugMesh = new three.Mesh(mergeStaticGeometries(three, rugParts), materials.persianCarpet);
  const roomsWalnutMesh = new three.Mesh(mergeStaticGeometries(three, walnutParts), materials.carvedWalnut);
  const roomsLeatherMesh = new three.Mesh(mergeStaticGeometries(three, leatherParts), materials.tuftedLeather);
  const roomsRoseMesh = new three.Mesh(mergeStaticGeometries(three, velvetRoseParts), materials.velvetRose);
  const roomsEmeraldMesh = new three.Mesh(mergeStaticGeometries(three, velvetEmeraldParts), materials.velvetEmerald);
  const roomsBrassMesh = new three.Mesh(mergeStaticGeometries(three, brassParts), materials.brushedBrass);
  const roomsCoveMesh = new three.Mesh(mergeStaticGeometries(three, coveParts), materials.coveLightEmissive);
  const roomsCrystalMesh = new three.Mesh(mergeStaticGeometries(three, crystalParts), materials.chandelierCrystal);
  const roomsPalmMesh = new three.Mesh(mergeStaticGeometries(three, palmParts), materials.palmFoliageMat);

  for (const m of [
    roomsWallMesh,
    roomsMoldingMesh,
    roomsCarraraMesh,
    roomsFloorMesh,
    roomsRugMesh,
    roomsWalnutMesh,
    roomsLeatherMesh,
    roomsRoseMesh,
    roomsEmeraldMesh,
    roomsBrassMesh,
    roomsCoveMesh,
    roomsCrystalMesh,
    roomsPalmMesh,
  ]) {
    m.frustumCulled = false;
    group.add(m);
  }

  const colliderDummyMat = new three.MeshBasicMaterial();
  const roomsWalkableMesh = new three.Mesh(mergeStaticGeometries(three, walkableParts), colliderDummyMat);
  const roomsObstacleMesh = new three.Mesh(mergeStaticGeometries(three, obstacleParts), colliderDummyMat);
  roomsWalkableMesh.updateMatrixWorld(true);
  roomsObstacleMesh.updateMatrixWorld(true);

  // ---------------------------------------------------------------------------
  // 4. ORNATE GOLDEN PHOTO FRAMES + INTERACTIVE TAP HIT VOLUMES (FRAMES & CLOCK)
  // ---------------------------------------------------------------------------
  const manifestMap = new Map(PALACE_PHOTO_FRAME_MANIFEST.map((m) => [m.slotId, m]));
  const texLoader = new three.TextureLoader();
  const loadedFrameTexMap = new Map<string, THREE.Texture>();
  const artworkMaterials: THREE.MeshStandardMaterial[] = [];

  function getCachedFrameTexture(imagePath: string): THREE.Texture {
    const existing = loadedFrameTexMap.get(imagePath);
    if (existing) return existing;
    const tex = texLoader.load(imagePath);
    tex.colorSpace = three.SRGBColorSpace;
    tex.anisotropy = Math.max(1, maxAnisotropy);
    tex.minFilter = three.LinearMipmapLinearFilter;
    tex.magFilter = three.LinearFilter;
    loadedFrameTexMap.set(imagePath, tex);
    return tex;
  }

  const frameGoldParts: MergeGeometryPart[] = [];
  const frameMatParts: MergeGeometryPart[] = [];
  const frameLightParts: MergeGeometryPart[] = [];
  const frameGlassParts: MergeGeometryPart[] = [];
  const artQuadGeo = new three.PlaneGeometry(1, 1);

  const wallTapHitMat = new three.MeshBasicMaterial();
  const wallTapHitMeshes: THREE.Mesh[] = [];
  const wallTapTargets: WallTapTargetSpec[] = [];
  const tapBoxGeo = new three.BoxGeometry(1, 1, 1);

  // Clock raycast hit box + balcony viewing standpoint (3.4m straight across mezzanine bridge facing the dial!)
  const clockHitMesh = new three.Mesh(tapBoxGeo, wallTapHitMat);
  clockHitMesh.position.set(clockX, clockY, clockZ + 0.1);
  clockHitMesh.scale.set(2.1, 2.1, 0.6);
  clockHitMesh.userData.tapTargetId = 'clock';
  clockHitMesh.userData.tapKind = 'clock';
  clockHitMesh.updateMatrixWorld(true);
  wallTapHitMeshes.push(clockHitMesh);
  wallTapTargets.push({
    targetId: 'clock',
    kind: 'clock',
    titleUrdu: 'دیوار گھڑی — اصل وقت',
    floorY: 3.85,
    standPos: [0, 3.85, -20.2],
    targetPos: [clockX, clockY, clockZ],
    lookYawRad: 0,
    lookPitchRad: Math.atan2(clockY - (3.85 + EYE_HEIGHT), Math.abs(clockZ - -20.2)),
  });

  // Prominent Ground-Floor Analog Clock hit box & eye-level viewing standpoint
  const groundClockHitMesh = new three.Mesh(tapBoxGeo, wallTapHitMat);
  groundClockHitMesh.position.set(groundClockX, groundClockY, groundClockZ + 0.1);
  groundClockHitMesh.scale.set(2.05, 2.05, 0.6);
  groundClockHitMesh.userData.tapTargetId = 'ground-clock';
  groundClockHitMesh.userData.tapKind = 'clock';
  groundClockHitMesh.updateMatrixWorld(true);
  wallTapHitMeshes.push(groundClockHitMesh);
  wallTapTargets.push({
    targetId: 'ground-clock',
    kind: 'clock',
    titleUrdu: 'زمینی گھڑی — اصل وقت',
    floorY: 0,
    standPos: [groundClockX, 0, -21.2],
    targetPos: [groundClockX, groundClockY, groundClockZ],
    lookYawRad: 0,
    lookPitchRad: Math.atan2(groundClockY - EYE_HEIGHT, Math.abs(groundClockZ - -21.2)),
  });

  // Inner Main Entrance Gate hit box (so tapping the closed interior doors inside the hall walks smoothly back to it)
  const innerGateHit = new three.Mesh(tapBoxGeo, wallTapHitMat);
  innerGateHit.position.set(0, 2.8, 3.15);
  innerGateHit.scale.set(4.1, 6.2, 0.55);
  innerGateHit.userData.tapTargetId = 'entrance-exit';
  innerGateHit.userData.tapKind = 'gate';
  innerGateHit.updateMatrixWorld(true);
  wallTapHitMeshes.push(innerGateHit);
  wallTapTargets.push({
    targetId: 'entrance-exit',
    kind: 'gate',
    titleUrdu: 'صدر دروازہ — واپسی',
    floorY: 0,
    standPos: [0, 0, 0.85],
    targetPos: [0, 1.85, 3.15],
    lookYawRad: Math.PI,
    lookPitchRad: 0.04,
  });

  for (const spec of frameSpecs) {
    const manifestEntry = manifestMap.get(spec.slotId);
    const imgPath = manifestEntry?.imagePath ?? '/images/frames/frame-01.png';
    const matM = composeMat(three, spec.pos[0], spec.pos[1], spec.pos[2], spec.rotY);

    const outerW = spec.width;
    const outerH = spec.height;
    const barT = 0.085;
    const depth = 0.06;

    frameGoldParts.push(
      { geometry: new three.BoxGeometry(outerW, barT, depth), matrix: matM.clone().multiply(composeMat(three, 0, outerH * 0.5 - barT * 0.5, 0.03)) },
      { geometry: new three.BoxGeometry(outerW, barT, depth), matrix: matM.clone().multiply(composeMat(three, 0, -outerH * 0.5 + barT * 0.5, 0.03)) },
      { geometry: new three.BoxGeometry(barT, outerH, depth), matrix: matM.clone().multiply(composeMat(three, -outerW * 0.5 + barT * 0.5, 0, 0.03)) },
      { geometry: new three.BoxGeometry(barT, outerH, depth), matrix: matM.clone().multiply(composeMat(three, outerW * 0.5 - barT * 0.5, 0, 0.03)) },
      // Inner gilded fillet trim + top brass crest
      { geometry: new three.BoxGeometry(outerW - barT * 1.4, 0.028, depth + 0.015), matrix: matM.clone().multiply(composeMat(three, 0, outerH * 0.5 - barT * 1.02, 0.035)) },
      { geometry: new three.BoxGeometry(outerW - barT * 1.4, 0.028, depth + 0.015), matrix: matM.clone().multiply(composeMat(three, 0, -outerH * 0.5 + barT * 1.02, 0.035)) },
      { geometry: new three.BoxGeometry(outerW * 0.44, 0.035, 0.16), matrix: matM.clone().multiply(composeMat(three, 0, outerH * 0.5 + 0.06, 0.09)) }
    );
    frameGlassParts.push({
      geometry: new three.PlaneGeometry(outerW - barT * 2.1, outerH - barT * 2.1),
      matrix: matM.clone().multiply(composeMat(three, 0, 0, 0.048)),
    });
    frameLightParts.push({
      geometry: new three.BoxGeometry(outerW * 0.36, 0.018, 0.04),
      matrix: matM.clone().multiply(composeMat(three, 0, outerH * 0.5 + 0.04, 0.12)),
    });

    frameMatParts.push({
      geometry: new three.BoxGeometry(outerW - barT * 1.6, outerH - barT * 1.6, 0.025),
      matrix: matM.clone().multiply(composeMat(three, 0, 0, 0.016)),
    });

    const artTex = getCachedFrameTexture(imgPath);
    const artMat = new three.MeshStandardMaterial({
      map: artTex,
      roughness: 0.42,
      metalness: 0.02,
      envMapIntensity: 0.35,
    });
    artworkMaterials.push(artMat);

    const artMesh = new three.Mesh(artQuadGeo, artMat);
    artMesh.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    artMesh.rotation.y = spec.rotY;
    artMesh.translateZ(0.034);
    artMesh.scale.set(outerW - barT * 2.5, outerH - barT * 2.5, 1);
    artMesh.frustumCulled = false;
    group.add(artMesh);

    // Off-graph raycast hit volume & exact 1.65m viewing standpoint for Tap-to-Walk
    const normalX = Math.sin(spec.rotY);
    const normalZ = Math.cos(spec.rotY);
    const standDist = 1.65;
    const standX = spec.pos[0] + normalX * standDist;
    const standZ = spec.pos[2] + normalZ * standDist;
    const lookYaw = Math.atan2(normalX, normalZ); // facing straight INTO the frame (-normal vector!)
    const lookPitch = Math.atan2(spec.pos[1] - (spec.floorY + EYE_HEIGHT), standDist);

    const frameHitMesh = new three.Mesh(tapBoxGeo, wallTapHitMat);
    frameHitMesh.position.set(spec.pos[0] + normalX * 0.08, spec.pos[1], spec.pos[2] + normalZ * 0.08);
    frameHitMesh.rotation.y = spec.rotY;
    frameHitMesh.scale.set(outerW + 0.35, outerH + 0.35, 0.32);
    frameHitMesh.userData.tapTargetId = spec.slotId;
    frameHitMesh.userData.tapKind = 'frame';
    frameHitMesh.updateMatrixWorld(true);
    wallTapHitMeshes.push(frameHitMesh);

    wallTapTargets.push({
      targetId: spec.slotId,
      kind: 'frame',
      actId: spec.actId,
      titleUrdu: manifestEntry?.title ?? 'سنہری تصویر',
      floorY: spec.floorY,
      standPos: [standX, spec.floorY, standZ],
      targetPos: spec.pos,
      lookYawRad: lookYaw,
      lookPitchRad: lookPitch,
      roomFloorY: spec.actId ? spec.floorY : undefined,
    });
  }

  const allFramesGoldMesh = new three.Mesh(mergeStaticGeometries(three, frameGoldParts), materials.mirrorGoldBrass);
  const allFramesMatMesh = new three.Mesh(mergeStaticGeometries(three, frameMatParts), materials.ivoryMolding);
  const allFramesGlowMesh = new three.Mesh(mergeStaticGeometries(three, frameLightParts), materials.coveLightEmissive);
  const allFramesGlassMesh = new three.Mesh(mergeStaticGeometries(three, frameGlassParts), materials.photoFrameGlassMat);
  allFramesGoldMesh.frustumCulled = false;
  allFramesMatMesh.frustumCulled = false;
  allFramesGlowMesh.frustumCulled = false;
  allFramesGlassMesh.frustumCulled = false;
  group.add(allFramesGoldMesh, allFramesMatMesh, allFramesGlowMesh, allFramesGlassMesh);

  const clockLight = new three.PointLight(0xffcf7d, 16, 12, 1.5);
  clockLight.position.set(clockX, clockY + 0.6, clockZ + 1.8);
  const groundClockLight = new three.PointLight(0xffcf7d, 15, 11, 1.5);
  groundClockLight.position.set(groundClockX, groundClockY + 0.5, groundClockZ + 1.8);
  clockLightsGroup.add(clockLight, groundClockLight);

  const primaryRoomLight = new three.PointLight(0xffcf7d, 44, 24, 1.35);
  primaryRoomLight.position.set(roomLightTargets[0]?.centerX ?? -16.8, roomLightTargets[0]?.centerY ?? 3.85, roomLightTargets[0]?.centerZ ?? -8.4);
  const secondaryRoomLight = new three.PointLight(0xffcf7d, 32, 22, 1.35);
  secondaryRoomLight.position.set(roomLightTargets[1]?.centerX ?? 16.8, roomLightTargets[1]?.centerY ?? 3.85, roomLightTargets[1]?.centerZ ?? -11.1);
  clockLightsGroup.add(primaryRoomLight, secondaryRoomLight);

  function setStencilMasked(enabled: boolean): void {
    const mats: THREE.Material[] = [dialMat, handDarkMat, secGoldMat, ...artworkMaterials];
    for (const mat of mats) {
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
  }

  function update(_elapsedSec: number, camera?: THREE.Camera): void {
    const now = new Date();
    const sec = now.getSeconds() + now.getMilliseconds() * 0.001;
    const min = now.getMinutes() + sec / 60;
    const hr = (now.getHours() % 12) + min / 60;
    const hAng = -(hr / 12) * Math.PI * 2;
    const mAng = -(min / 60) * Math.PI * 2;
    const sAng = -(sec / 60) * Math.PI * 2;
    for (const hp of hourPivots) hp.rotation.z = hAng;
    for (const mp of minPivots) mp.rotation.z = mAng;
    for (const sp of secPivots) sp.rotation.z = sAng;

    if (camera && roomLightTargets.length >= 2) {
      const cx = camera.position.x;
      const cy = camera.position.y;
      const cz = camera.position.z;
      let best1 = roomLightTargets[0]!;
      let best2 = roomLightTargets[1]!;
      let d1 = Infinity;
      let d2 = Infinity;
      for (const r of roomLightTargets) {
        const d =
          (r.centerX - cx) * (r.centerX - cx) +
          (r.centerY - cy) * (r.centerY - cy) * 2.2 +
          (r.centerZ - cz) * (r.centerZ - cz);
        if (d < d1) {
          d2 = d1;
          best2 = best1;
          d1 = d;
          best1 = r;
        } else if (d < d2) {
          d2 = d;
          best2 = r;
        }
      }
      primaryRoomLight.position.set(best1.centerX, best1.centerY, best1.centerZ);
      secondaryRoomLight.position.set(best2.centerX, best2.centerY, best2.centerZ);
    }
  }

  function dispose(): void {
    bezelGeo.dispose();
    innerRimGeo.dispose();
    clockBackGeo.dispose();
    finialGeo.dispose();
    dialGeo.dispose();
    clockGlassGeo.dispose();
    dialTex.dispose();
    dialMat.dispose();
    hourHandGeo.dispose();
    minHandGeo.dispose();
    secHandGeo.dispose();
    bossGeo.dispose();
    handDarkMat.dispose();
    secGoldMat.dispose();
    roomsWallMesh.geometry.dispose();
    roomsMoldingMesh.geometry.dispose();
    roomsCarraraMesh.geometry.dispose();
    roomsFloorMesh.geometry.dispose();
    roomsRugMesh.geometry.dispose();
    roomsWalnutMesh.geometry.dispose();
    roomsLeatherMesh.geometry.dispose();
    roomsRoseMesh.geometry.dispose();
    roomsEmeraldMesh.geometry.dispose();
    roomsBrassMesh.geometry.dispose();
    roomsCoveMesh.geometry.dispose();
    roomsCrystalMesh.geometry.dispose();
    roomsPalmMesh.geometry.dispose();
    roomsWalkableMesh.geometry.dispose();
    roomsObstacleMesh.geometry.dispose();
    colliderDummyMat.dispose();
    for (const blocker of doorBlockerMap.values()) {
      blocker.geometry.dispose();
    }
    doorBlockerMat.dispose();
    artQuadGeo.dispose();
    tapBoxGeo.dispose();
    wallTapHitMat.dispose();
    allFramesGoldMesh.geometry.dispose();
    allFramesMatMesh.geometry.dispose();
    allFramesGlowMesh.geometry.dispose();
    allFramesGlassMesh.geometry.dispose();
    for (const m of artworkMaterials) {
      m.dispose();
    }
    for (const t of loadedFrameTexMap.values()) {
      t.dispose();
    }
  }

  update(0);

  return {
    group,
    clockLightsGroup,
    getWalkableObjects: () => [roomsWalkableMesh],
    getObstacleObjects: () => [roomsObstacleMesh],
    getDoorBlockerMesh: (actId: string) => doorBlockerMap.get(actId) ?? null,
    getWallTapHitMeshes: () => wallTapHitMeshes,
    getWallTapTargets: () => wallTapTargets,
    getSuiteNavDescriptors: () => suiteNavDescriptors,
    getDynamicRoomLightTargets: () => roomLightTargets,
    setStencilMasked,
    update,
    dispose,
  };
}
