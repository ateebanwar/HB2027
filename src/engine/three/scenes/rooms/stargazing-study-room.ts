import type * as THREE from 'three';
import {
  createInactiveStargazingHudSnapshot,
  SHARED_MOON_SKY_CONFIG,
  STARGAZING_GAZE_LOCK_DURATION_SEC,
  STARGAZING_STAR_DESCENT_DURATION_SEC,
  STARGAZING_TITLE_URDU,
  type StargazingHudSnapshot,
} from '@core/contracts/stargazing-room';
import { createCarvedDoorLeafGeometry, createDoorHardwareGeometry } from '../../utils/carved-door-geometry';
import { mergeStaticGeometries, type MergeGeometryPart } from '../../utils/geometry-merge';
import type { ThreeNamespace } from '../../loader';
import type { MansionInteriorMaterialBundle } from '../../materials/mansion-interior-materials';
import { SUITE_LATERAL_OFFSETS, type HallDoorPlacement, type WallTapTargetSpec } from '../mansion-layout';
import type { MansionSingleRoomHandle } from '../mansion-rooms-builder';
import { createCelestialSkyBundle } from './celestial-sky-builder';

function composeMatWithThree(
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

function buildParchmentSheetTexture(three: ThreeNamespace, filledText = ''): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 640;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(256, 320, 40, 256, 320, 360);
  grad.addColorStop(0, '#f7ebd2');
  grad.addColorStop(0.75, '#ead4ac');
  grad.addColorStop(1, '#c8a675');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 640);

  // Subtle vintage filigree frame + ruled calligrapher baselines
  ctx.strokeStyle = 'rgba(138, 92, 42, 0.36)';
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, 464, 592);
  ctx.strokeStyle = 'rgba(155, 112, 58, 0.16)';
  ctx.lineWidth = 1.2;
  for (let y = 110; y < 560; y += 44) {
    ctx.beginPath();
    ctx.moveTo(56, y);
    ctx.lineTo(456, y);
    ctx.stroke();
  }

  if (filledText.trim().length > 0) {
    ctx.fillStyle = '#3b2413';
    ctx.textAlign = 'center';
    ctx.font = 'italic 26px "Noto Nastaliq Urdu", Georgia, serif';
    ctx.fillText(filledText.slice(0, 36), 256, 260);
  }

  const tex = new three.CanvasTexture(canvas);
  tex.colorSpace = three.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildSkyChartTexture(three: ThreeNamespace): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#0d192b';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(256, 256, 210, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.45)';
  ctx.beginPath();
  ctx.arc(256, 256, 148, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(46, 256);
  ctx.lineTo(466, 256);
  ctx.moveTo(256, 46);
  ctx.lineTo(256, 466);
  ctx.stroke();
  ctx.fillStyle = '#ffe5a3';
  const pts: Array<readonly [number, number, number]> = [
    [195, 195, 4], [256, 198, 3.5], [220, 240, 3], [238, 236, 3], [255, 232, 3], [202, 298, 3.5], [268, 290, 4.5], [326, 286, 5.5],
  ];
  for (const [x, y, r] of pts) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new three.CanvasTexture(canvas);
  tex.colorSpace = three.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds `ROOM_3` ("ستاروں کا جہاں" / 23 Jan 2006 Stargazing Study & Open Balcony):
 * - Compact royal cozy walnut-and-ivory study room (~4.4m x 4.6m) behind vestibule
 * - Central walnut & marble desk with unlit 3D antique brass-and-glass lantern + blank vintage parchment
 * - Dim initial illumination (`0.22` moonlit ambient fill) transforming warm `#ffb347` when lantern tapped
 * - Tapping `"محفوظ کریں"` seals wish parchment with ribbon & wax, swings open glass balcony French doors,
 *   and floats the sealed wish letter out toward the Moon
 * - Open white-marble & brass stargazing balcony overlooking pitch-black `#02040a` night sky with Moon,
 *   Orion + Sirius constellations, meteor shower, and radiant Unique Star ("Sitara-e-Rukhsar")
 * - Interactive 3D Telescope with `4.5s` continuous gaze-lock resonance -> slow star descent + glowing Urdu sky calligraphy
 */
export function buildStargazingStudyRoom(
  three: ThreeNamespace,
  materials: MansionInteriorMaterialBundle,
  door: HallDoorPlacement,
  floorOffsetY = 0,
  options?: {
    readonly onLanternLit?: () => void;
    readonly onLetterSealed?: () => void;
    readonly onStarDescended?: () => void;
  }
): MansionSingleRoomHandle {
  const group = new three.Group();
  group.name = `mansion-suite-${door.roomId}`;
  group.position.y = floorOffsetY;

  const composeMat = (
    x: number,
    y: number,
    z: number,
    rotY = 0,
    rotX = 0,
    rotZ = 0,
    sx = 1,
    sy = 1,
    sz = 1
  ): THREE.Matrix4 => composeMatWithThree(three, x, y, z, rotY, rotX, rotZ, sx, sy, sz);

  const sinD = Math.sin(door.rotY);
  const cosD = Math.cos(door.rotY);
  const foyerDepth = 2.2;
  const worldRoomFloorY = door.yBase;
  const lateralX = SUITE_LATERAL_OFFSETS[door.actId] ?? 0;

  const rx = door.x - sinD * 0.28;
  const ry = door.yBase;
  const rz = door.z - cosD * 0.28;
  const doorFrameMat = composeMat(rx, ry, rz, door.rotY);
  const suiteOriginMat = doorFrameMat.clone().multiply(composeMat(lateralX, 0, -foyerDepth));

  // Study dimensions: compact ~4.76m wide x 4.6m deep x 4.0m ceiling (comfortable right walkway past desk)
  const halfStudyW = 2.38;
  const studyDepth = 4.6;
  const studyH = 4.0;
  // Open Balcony dimensions: 5.8m wide x 4.3m deep directly behind zLocal = -4.60
  const halfBalconyW = 2.9;
  const balconyDepth = 4.3;
  const balconyEndZ = -studyDepth - balconyDepth; // -8.90m

  const wallParts: MergeGeometryPart[] = [];
  const ceilingParts: MergeGeometryPart[] = [];
  const wainscotParts: MergeGeometryPart[] = [];
  const moldingParts: MergeGeometryPart[] = [];
  const goldTrimParts: MergeGeometryPart[] = [];
  const carraraParts: MergeGeometryPart[] = [];
  const floorParts: MergeGeometryPart[] = [];
  const rugParts: MergeGeometryPart[] = [];
  const walnutParts: MergeGeometryPart[] = [];
  const velvetEmeraldParts: MergeGeometryPart[] = [];
  const velvetSapphireParts: MergeGeometryPart[] = [];
  const velvetRoseParts: MergeGeometryPart[] = [];
  const brassParts: MergeGeometryPart[] = [];
  const crystalParts: MergeGeometryPart[] = [];
  const glassParts: MergeGeometryPart[] = [];
  const walkableParts: MergeGeometryPart[] = [];
  const obstacleParts: MergeGeometryPart[] = [];
  const trackedGeos: THREE.BufferGeometry[] = [];
  const wallTapHitMeshes: THREE.Mesh[] = [];
  const wallTapTargets: WallTapTargetSpec[] = [];
  const vTmp = new three.Vector3();

  // 1. Entry Vestibule Corridor (`zLocal: 0 .. +2.2`, width `2.46m`) + Solid Perimeter + Walkable Floor
  const vestibuleHalfW = 1.23;
  const foyerHalfLen = foyerDepth * 0.5;
  wallParts.push(
    { geometry: new three.BoxGeometry(0.18, studyH, foyerDepth), matrix: suiteOriginMat.clone().multiply(composeMat(-vestibuleHalfW, studyH * 0.5, foyerHalfLen)) },
    { geometry: new three.BoxGeometry(0.18, studyH, foyerDepth), matrix: suiteOriginMat.clone().multiply(composeMat(vestibuleHalfW, studyH * 0.5, foyerHalfLen)) },
    { geometry: new three.BoxGeometry(2.46, 0.95, 0.22), matrix: doorFrameMat.clone().multiply(composeMat(0, 3.35, 0.02)) }
  );
  ceilingParts.push({
    geometry: new three.BoxGeometry(2.6, 0.14, foyerDepth + 0.1),
    matrix: suiteOriginMat.clone().multiply(composeMat(0, studyH - 0.05, foyerHalfLen)),
  });
  carraraParts.push({
    geometry: new three.BoxGeometry(2.6, 0.04, foyerDepth + 0.35),
    matrix: suiteOriginMat.clone().multiply(composeMat(0, -0.02, foyerHalfLen)),
  });
  wainscotParts.push(
    { geometry: new three.BoxGeometry(0.05, 1.12, foyerDepth - 0.1), matrix: suiteOriginMat.clone().multiply(composeMat(-vestibuleHalfW + 0.1, 0.56, foyerHalfLen)) },
    { geometry: new three.BoxGeometry(0.05, 1.12, foyerDepth - 0.1), matrix: suiteOriginMat.clone().multiply(composeMat(vestibuleHalfW - 0.1, 0.56, foyerHalfLen)) }
  );

  // Room-side animated exit double doors + warm enclosed hall vista behind vestibule
  const exitLeafW = 1.02;
  const exitLeafH = 2.86;
  const exitLeafGeo = createCarvedDoorLeafGeometry(three, exitLeafW, exitLeafH, 0.12);
  exitLeafGeo.translate(exitLeafW * 0.5, exitLeafH * 0.5, 0);
  const rightExitGeo = createCarvedDoorLeafGeometry(three, exitLeafW, exitLeafH, 0.12);
  rightExitGeo.translate(-exitLeafW * 0.5, exitLeafH * 0.5, 0);
  const exitTrimGeo = createDoorHardwareGeometry(three);
  exitTrimGeo.translate(exitLeafW * 0.88, 1.04, 0);
  const exitTrimRightGeo = createDoorHardwareGeometry(three);
  exitTrimRightGeo.translate(-exitLeafW * 0.88, 1.04, 0);

  const leftExitLeaf = new three.Mesh(exitLeafGeo, materials.mahoganyDoorMat);
  const leftExitPos = new three.Vector3(-exitLeafW, 0, 0).applyMatrix4(doorFrameMat);
  leftExitLeaf.position.set(leftExitPos.x, leftExitPos.y, leftExitPos.z);
  leftExitLeaf.rotation.y = door.rotY;
  leftExitLeaf.add(new three.Mesh(exitTrimGeo, materials.mirrorGoldBrass));

  const rightExitLeaf = new three.Mesh(rightExitGeo, materials.mahoganyDoorMat);
  const rightExitPos = new three.Vector3(exitLeafW, 0, 0).applyMatrix4(doorFrameMat);
  rightExitLeaf.position.set(rightExitPos.x, rightExitPos.y, rightExitPos.z);
  rightExitLeaf.rotation.y = door.rotY;
  rightExitLeaf.add(new three.Mesh(exitTrimRightGeo, materials.mirrorGoldBrass));
  group.add(leftExitLeaf, rightExitLeaf);

  const hallVistaGroup = new three.Group();
  const vistaBack = new three.Mesh(new three.PlaneGeometry(5.0, 4.2), materials.creamMarbleWall);
  const vistaFloor = new three.Mesh(new three.PlaneGeometry(5.0, 4.8), materials.inlaidFloorMarble);
  const vBackPos = new three.Vector3(0, 2.0, 4.2).applyMatrix4(doorFrameMat);
  const vFloorPos = new three.Vector3(0, 0.002, 2.2).applyMatrix4(doorFrameMat);
  vistaBack.position.copy(vBackPos);
  vistaBack.rotation.y = door.rotY + Math.PI;
  vistaFloor.position.copy(vFloorPos);
  vistaFloor.rotation.x = -Math.PI * 0.5;
  hallVistaGroup.add(vistaBack, vistaFloor);
  group.add(hallVistaGroup);

  // 2. Compact Cozy Study Room (`x: -2.2..+2.2`, `z: 0..-4.6`, `y: 0..4.0`)
  const studyMidZ = -studyDepth * 0.5;
  floorParts.push({
    geometry: new three.BoxGeometry(halfStudyW * 2 + 0.16, 0.08, studyDepth + 0.12),
    matrix: suiteOriginMat.clone().multiply(composeMat(0, -0.04, studyMidZ)),
  });
  rugParts.push({
    geometry: new three.BoxGeometry(2.85, 0.02, 2.95),
    matrix: suiteOriginMat.clone().multiply(composeMat(0, 0.01, -2.52)),
  });
  ceilingParts.push(
    { geometry: new three.BoxGeometry(halfStudyW * 2 + 0.2, 0.16, studyDepth + 0.14), matrix: suiteOriginMat.clone().multiply(composeMat(0, studyH - 0.04, studyMidZ)) },
    // Coffered walnut overhead beams
    { geometry: new three.BoxGeometry(halfStudyW * 2 - 0.2, 0.16, 0.22), matrix: suiteOriginMat.clone().multiply(composeMat(0, studyH - 0.18, -1.5)) },
    { geometry: new three.BoxGeometry(halfStudyW * 2 - 0.2, 0.16, 0.22), matrix: suiteOriginMat.clone().multiply(composeMat(0, studyH - 0.18, -3.5)) }
  );

  // Front entrance wall (with vestibule opening x: -1.14..+1.14) + Side Walls + Rear Wall framing Glass French Doors
  wallParts.push(
    { geometry: new three.BoxGeometry(1.28, studyH, 0.22), matrix: suiteOriginMat.clone().multiply(composeMat(-1.77, studyH * 0.5, 0)) },
    { geometry: new three.BoxGeometry(1.28, studyH, 0.22), matrix: suiteOriginMat.clone().multiply(composeMat(1.77, studyH * 0.5, 0)) },
    { geometry: new three.BoxGeometry(2.36, 1.14, 0.22), matrix: suiteOriginMat.clone().multiply(composeMat(0, 3.43, 0)) },
    { geometry: new three.BoxGeometry(0.2, studyH, studyDepth), matrix: suiteOriginMat.clone().multiply(composeMat(-halfStudyW, studyH * 0.5, studyMidZ)) },
    { geometry: new three.BoxGeometry(0.2, studyH, studyDepth), matrix: suiteOriginMat.clone().multiply(composeMat(halfStudyW, studyH * 0.5, studyMidZ)) },
    // Rear wall framing arched glass double French doors (open portal x: -1.06..+1.06, y: 0..2.98)
    { geometry: new three.BoxGeometry(1.34, studyH, 0.22), matrix: suiteOriginMat.clone().multiply(composeMat(-1.73, studyH * 0.5, -studyDepth)) },
    { geometry: new three.BoxGeometry(1.34, studyH, 0.22), matrix: suiteOriginMat.clone().multiply(composeMat(1.73, studyH * 0.5, -studyDepth)) },
    { geometry: new three.BoxGeometry(2.2, 1.02, 0.22), matrix: suiteOriginMat.clone().multiply(composeMat(0, 3.49, -studyDepth)) }
  );

  // Rich walnut wainscoting & golden picture-rail moldings along left & right study walls
  for (const side of [-1, 1] as const) {
    wainscotParts.push({
      geometry: new three.BoxGeometry(0.06, 1.24, studyDepth - 0.2),
      matrix: suiteOriginMat.clone().multiply(composeMat(side * (halfStudyW - 0.11), 0.62, studyMidZ)),
    });
    moldingParts.push({
      geometry: new three.BoxGeometry(0.08, 0.08, studyDepth - 0.16),
      matrix: suiteOriginMat.clone().multiply(composeMat(side * (halfStudyW - 0.12), 1.26, studyMidZ)),
    });
    goldTrimParts.push({
      geometry: new three.BoxGeometry(0.05, 0.04, studyDepth - 0.2),
      matrix: suiteOriginMat.clone().multiply(composeMat(side * (halfStudyW - 0.13), 3.72, studyMidZ)),
    });
  }

  // Side Velvet Reading Armchair (left corner) & Bookshelf with Brass Astrolabe + Star Atlases
  const chairMat = suiteOriginMat.clone().multiply(composeMat(-1.66, 0, -1.78, Math.PI * 0.34));
  walnutParts.push(
    { geometry: new three.BoxGeometry(0.76, 0.12, 0.72), matrix: chairMat.clone().multiply(composeMat(0, 0.36, 0)) },
    { geometry: new three.BoxGeometry(0.08, 0.32, 0.08), matrix: chairMat.clone().multiply(composeMat(-0.32, 0.16, -0.28)) },
    { geometry: new three.BoxGeometry(0.08, 0.32, 0.08), matrix: chairMat.clone().multiply(composeMat(0.32, 0.16, -0.28)) },
    { geometry: new three.BoxGeometry(0.08, 0.32, 0.08), matrix: chairMat.clone().multiply(composeMat(-0.32, 0.16, 0.28)) },
    { geometry: new three.BoxGeometry(0.08, 0.32, 0.08), matrix: chairMat.clone().multiply(composeMat(0.32, 0.16, 0.28)) }
  );
  velvetEmeraldParts.push(
    { geometry: new three.BoxGeometry(0.72, 0.14, 0.68), matrix: chairMat.clone().multiply(composeMat(0, 0.48, 0.02)) },
    { geometry: new three.BoxGeometry(0.74, 0.66, 0.16), matrix: chairMat.clone().multiply(composeMat(0, 0.84, -0.28)) },
    { geometry: new three.BoxGeometry(0.12, 0.28, 0.64), matrix: chairMat.clone().multiply(composeMat(-0.34, 0.64, -0.02)) },
    { geometry: new three.BoxGeometry(0.12, 0.28, 0.64), matrix: chairMat.clone().multiply(composeMat(0.34, 0.64, -0.02)) }
  );

  // Side Shelf with Brass Astrolabe & Star Atlases (x = -1.90, z = -3.45)
  const shelfMat = suiteOriginMat.clone().multiply(composeMat(-1.90, 0, -3.45, Math.PI * 0.5));
  walnutParts.push(
    { geometry: new three.BoxGeometry(1.18, 1.05, 0.44), matrix: shelfMat.clone().multiply(composeMat(0, 0.525, 0)) },
    { geometry: new three.BoxGeometry(1.26, 0.06, 0.5), matrix: shelfMat.clone().multiply(composeMat(0, 1.06, 0)) }
  );
  // Star Atlases stacked on shelf
  velvetSapphireParts.push(
    { geometry: new three.BoxGeometry(0.28, 0.05, 0.22), matrix: shelfMat.clone().multiply(composeMat(-0.32, 1.115, 0.02, 0.12)) },
    { geometry: new three.BoxGeometry(0.26, 0.045, 0.21), matrix: shelfMat.clone().multiply(composeMat(-0.31, 1.162, 0.02, -0.08)) }
  );
  velvetRoseParts.push({
    geometry: new three.BoxGeometry(0.25, 0.045, 0.20),
    matrix: shelfMat.clone().multiply(composeMat(-0.30, 1.207, 0.01, 0.24)),
  });
  // Antique Brass Astrolabe Armillary Sphere on shelf right
  brassParts.push(
    { geometry: new three.CylinderGeometry(0.08, 0.11, 0.05, 12), matrix: shelfMat.clone().multiply(composeMat(0.28, 1.115, 0)) },
    { geometry: new three.CylinderGeometry(0.02, 0.025, 0.14, 8), matrix: shelfMat.clone().multiply(composeMat(0.28, 1.20, 0)) },
    { geometry: new three.TorusGeometry(0.14, 0.014, 8, 22), matrix: shelfMat.clone().multiply(composeMat(0.28, 1.38, 0, 0.2)) },
    { geometry: new three.TorusGeometry(0.12, 0.012, 8, 20), matrix: shelfMat.clone().multiply(composeMat(0.28, 1.38, 0, 1.35, 0.65)) },
    { geometry: new three.SphereGeometry(0.032, 10, 8), matrix: shelfMat.clone().multiply(composeMat(0.28, 1.38, 0)) }
  );

  // Right wall console chest + celestial star map frame
  const chestMat = suiteOriginMat.clone().multiply(composeMat(2.06, 0, -2.35, -Math.PI * 0.5));
  walnutParts.push({
    geometry: new three.BoxGeometry(1.42, 0.88, 0.30),
    matrix: chestMat.clone().multiply(composeMat(0, 0.44, 0)),
  });
  goldTrimParts.push({
    geometry: new three.BoxGeometry(1.18, 1.18, 0.05),
    matrix: suiteOriginMat.clone().multiply(composeMat(2.24, 2.02, -2.35, -Math.PI * 0.5)),
  });
  const skyChartTex = buildSkyChartTexture(three);
  const skyChartMat = new three.MeshBasicMaterial({ map: skyChartTex ?? undefined, color: 0xffffff });
  const skyChartGeo = new three.PlaneGeometry(1.04, 1.04);
  const skyChartMesh = new three.Mesh(skyChartGeo, skyChartMat);
  vTmp.set(2.21, 2.02, -2.35).applyMatrix4(suiteOriginMat);
  skyChartMesh.position.copy(vTmp);
  skyChartMesh.rotation.y = door.rotY - Math.PI * 0.5;
  group.add(skyChartMesh);
  trackedGeos.push(skyChartGeo);

  // 3. Central Walnut & Marble-Inlaid Study Table (`x: 0, z: -2.55`, w=1.32, d=0.88, h=0.78)
  const tableMat = suiteOriginMat.clone().multiply(composeMat(0, 0, -2.55));
  walnutParts.push(
    { geometry: new three.BoxGeometry(1.32, 0.075, 0.88), matrix: tableMat.clone().multiply(composeMat(0, 0.745, 0)) },
    { geometry: new three.BoxGeometry(1.16, 0.08, 0.70), matrix: tableMat.clone().multiply(composeMat(0, 0.67, 0)) },
    { geometry: new three.BoxGeometry(0.09, 0.66, 0.09), matrix: tableMat.clone().multiply(composeMat(-0.54, 0.33, -0.32)) },
    { geometry: new three.BoxGeometry(0.09, 0.66, 0.09), matrix: tableMat.clone().multiply(composeMat(0.54, 0.33, -0.32)) },
    { geometry: new three.BoxGeometry(0.09, 0.66, 0.09), matrix: tableMat.clone().multiply(composeMat(-0.54, 0.33, 0.32)) },
    { geometry: new three.BoxGeometry(0.09, 0.66, 0.09), matrix: tableMat.clone().multiply(composeMat(0.54, 0.33, 0.32)) }
  );
  carraraParts.push({
    geometry: new three.BoxGeometry(1.10, 0.016, 0.64),
    matrix: tableMat.clone().multiply(composeMat(0, 0.786, 0)),
  });
  goldTrimParts.push({
    geometry: new three.BoxGeometry(1.14, 0.018, 0.68),
    matrix: tableMat.clone().multiply(composeMat(0, 0.782, 0)),
  });

  // Inkwell & ivory quill beside parchment on desk right
  brassParts.push({
    geometry: new three.CylinderGeometry(0.036, 0.048, 0.065, 12),
    matrix: tableMat.clone().multiply(composeMat(0.40, 0.822, 0.05)),
  });
  moldingParts.push({
    geometry: new three.ConeGeometry(0.012, 0.24, 6),
    matrix: tableMat.clone().multiply(composeMat(0.43, 0.92, 0.02, 0.2, -0.25, -0.35)),
  });

  // Table + shelf + chair obstacles (leaves 1.24m clear right aisle so TapToWalk & manual walk glide effortlessly!)
  obstacleParts.push(
    { geometry: new three.BoxGeometry(1.36, 1.35, 0.94), matrix: tableMat.clone().multiply(composeMat(0, 0.68, 0)) },
    { geometry: new three.BoxGeometry(0.84, 1.35, 0.84), matrix: chairMat.clone().multiply(composeMat(0, 0.68, 0)) },
    { geometry: new three.BoxGeometry(0.56, 1.5, 1.30), matrix: suiteOriginMat.clone().multiply(composeMat(-1.98, 0.75, -3.45)) },
    { geometry: new three.BoxGeometry(0.36, 1.4, 1.46), matrix: suiteOriginMat.clone().multiply(composeMat(2.10, 0.7, -2.35)) }
  );

  // 4. Interactive Unlit Antique Brass-and-Glass Table Lantern (`x: -0.44, z: -2.62`)
  const lanternGroup = new three.Group();
  vTmp.set(-0.44, 0.794, -2.62).applyMatrix4(suiteOriginMat);
  lanternGroup.position.copy(vTmp);
  lanternGroup.scale.setScalar(1.22);
  const lanternParts: MergeGeometryPart[] = [
    { geometry: new three.CylinderGeometry(0.11, 0.13, 0.035, 6), matrix: composeMat(0, 0.018, 0) },
    { geometry: new three.CylinderGeometry(0.012, 0.012, 0.26, 6), matrix: composeMat(-0.08, 0.16, -0.06) },
    { geometry: new three.CylinderGeometry(0.012, 0.012, 0.26, 6), matrix: composeMat(0.08, 0.16, -0.06) },
    { geometry: new three.CylinderGeometry(0.012, 0.012, 0.26, 6), matrix: composeMat(-0.08, 0.16, 0.06) },
    { geometry: new three.CylinderGeometry(0.012, 0.012, 0.26, 6), matrix: composeMat(0.08, 0.16, 0.06) },
    { geometry: new three.ConeGeometry(0.125, 0.11, 6), matrix: composeMat(0, 0.34, 0) },
    { geometry: new three.TorusGeometry(0.036, 0.008, 6, 14), matrix: composeMat(0, 0.42, 0) },
  ];
  const lanternBrassMesh = new three.Mesh(mergeStaticGeometries(three, lanternParts), materials.mirrorGoldBrass);
  const lanternGlassGeo = new three.CylinderGeometry(0.088, 0.088, 0.24, 6);
  const lanternGlassMat = new three.MeshStandardMaterial({
    color: 0xd9ceb8,
    emissive: 0xffaa3b,
    emissiveIntensity: 0.02,
    transparent: true,
    opacity: 0.38,
    roughness: 0.18,
    metalness: 0.08,
  });
  const lanternGlassMesh = new three.Mesh(lanternGlassGeo, lanternGlassMat);
  lanternGlassMesh.position.y = 0.16;

  const candleGeo = new three.CylinderGeometry(0.022, 0.024, 0.09, 10);
  const candleMesh = new three.Mesh(candleGeo, materials.ivoryMolding);
  candleMesh.position.y = 0.08;

  const flameGeo = new three.ConeGeometry(0.018, 0.056, 8);
  const flameMat = new three.MeshBasicMaterial({ color: 0xffd269 });
  const flameMesh = new three.Mesh(flameGeo, flameMat);
  flameMesh.position.y = 0.155;
  flameMesh.visible = false;

  lanternGroup.add(lanternBrassMesh, lanternGlassMesh, candleMesh, flameMesh);
  group.add(lanternGroup);
  trackedGeos.push(lanternBrassMesh.geometry, lanternGlassGeo, candleGeo, flameGeo);

  // 5. Interactive Blank Vintage Parchment (`x: +0.18, z: -2.44`) & Airborne Sealed Wish Letter
  let deskParchmentTex = buildParchmentSheetTexture(three);
  const deskParchmentGeo = new three.PlaneGeometry(0.32, 0.40);
  const deskParchmentMat = new three.MeshStandardMaterial({
    map: deskParchmentTex ?? undefined,
    color: 0xf7ecd2,
    roughness: 0.86,
    metalness: 0.02,
  });
  const deskParchmentMesh = new three.Mesh(deskParchmentGeo, deskParchmentMat);
  vTmp.set(0.18, 0.798, -2.44).applyMatrix4(suiteOriginMat);
  deskParchmentMesh.position.copy(vTmp);
  deskParchmentMesh.rotation.set(-Math.PI * 0.5, 0.08, 0);
  group.add(deskParchmentMesh);
  trackedGeos.push(deskParchmentGeo);

  const sealedWishGroup = new three.Group();
  const packetGeo = new three.BoxGeometry(0.24, 0.016, 0.16);
  const packetMat = new three.MeshStandardMaterial({
    color: 0xf4e4bf,
    emissive: 0xffd382,
    emissiveIntensity: 0.25,
    roughness: 0.78,
  });
  const ribbonMat = new three.MeshStandardMaterial({ color: 0xa8162a, roughness: 0.35, metalness: 0.2 });
  const waxMat = new three.MeshStandardMaterial({
    color: 0xc41c34,
    emissive: 0x4f0711,
    emissiveIntensity: 0.35,
    roughness: 0.28,
  });
  const ribbonVGeo = new three.BoxGeometry(0.022, 0.02, 0.164);
  const ribbonHGeo = new three.BoxGeometry(0.244, 0.02, 0.022);
  const goldRibbonVGeo = new three.BoxGeometry(0.028, 0.0175, 0.166);
  const goldRibbonHGeo = new three.BoxGeometry(0.246, 0.0175, 0.028);
  const waxGeo = new three.CylinderGeometry(0.026, 0.028, 0.012, 16);
  sealedWishGroup.add(
    new three.Mesh(packetGeo, packetMat),
    new three.Mesh(goldRibbonVGeo, materials.mirrorGoldBrass),
    new three.Mesh(goldRibbonHGeo, materials.mirrorGoldBrass),
    new three.Mesh(ribbonVGeo, ribbonMat),
    new three.Mesh(ribbonHGeo, ribbonMat),
    (() => {
      const m = new three.Mesh(waxGeo, waxMat);
      m.position.y = 0.012;
      return m;
    })()
  );
  sealedWishGroup.visible = false;
  group.add(sealedWishGroup);
  trackedGeos.push(packetGeo, ribbonVGeo, ribbonHGeo, goldRibbonVGeo, goldRibbonHGeo, waxGeo);

  // 6. Outward-Opening Arched Double Glass French Doors (`zLocal: -4.60`) + Open Marble & Brass Balcony
  const fDoorW = 1.04;
  const fDoorH = 2.94;
  const frenchWoodGeoParts: MergeGeometryPart[] = [
    { geometry: new three.BoxGeometry(0.08, fDoorH, 0.06), matrix: composeMat(fDoorW - 0.04, fDoorH * 0.5, 0) },
    { geometry: new three.BoxGeometry(0.08, fDoorH, 0.06), matrix: composeMat(0.04, fDoorH * 0.5, 0) },
    { geometry: new three.BoxGeometry(fDoorW, 0.12, 0.06), matrix: composeMat(fDoorW * 0.5, 0.06, 0) },
    { geometry: new three.BoxGeometry(fDoorW, 0.10, 0.06), matrix: composeMat(fDoorW * 0.5, fDoorH - 0.05, 0) },
    { geometry: new three.BoxGeometry(fDoorW, 0.05, 0.05), matrix: composeMat(fDoorW * 0.5, 1.05, 0) },
    { geometry: new three.BoxGeometry(fDoorW, 0.05, 0.05), matrix: composeMat(fDoorW * 0.5, 2.02, 0) },
  ];
  const leftFrenchGeo = mergeStaticGeometries(three, frenchWoodGeoParts);
  const frenchGlassGeo = new three.PlaneGeometry(fDoorW - 0.10, fDoorH - 0.22);
  const frenchGlassMat = new three.MeshStandardMaterial({
    color: 0xdbeaff,
    transparent: true,
    opacity: 0.13,
    roughness: 0.06,
    metalness: 0.12,
    depthWrite: false,
    side: three.DoubleSide,
  });

  const leftFrenchDoorPivot = new three.Group();
  vTmp.set(-fDoorW, 0, -studyDepth).applyMatrix4(suiteOriginMat);
  leftFrenchDoorPivot.position.copy(vTmp);
  const leftGlassPane = new three.Mesh(frenchGlassGeo, frenchGlassMat);
  leftGlassPane.position.set(fDoorW * 0.5, fDoorH * 0.5, 0);
  leftFrenchDoorPivot.add(new three.Mesh(leftFrenchGeo, materials.carvedWalnut), leftGlassPane);

  const rightFrenchDoorPivot = new three.Group();
  vTmp.set(fDoorW, 0, -studyDepth).applyMatrix4(suiteOriginMat);
  rightFrenchDoorPivot.position.copy(vTmp);
  const rightFrenchLeafMesh = new three.Mesh(leftFrenchGeo, materials.carvedWalnut);
  rightFrenchLeafMesh.scale.x = -1;
  const rightGlassPane = new three.Mesh(frenchGlassGeo, frenchGlassMat);
  rightGlassPane.position.set(-fDoorW * 0.5, fDoorH * 0.5, 0);
  rightFrenchDoorPivot.add(rightFrenchLeafMesh, rightGlassPane);

  // Brass door handles on French doors
  const fHandleGeo = new three.SphereGeometry(0.036, 10, 8);
  const lh = new three.Mesh(fHandleGeo, materials.mirrorGoldBrass);
  lh.position.set(fDoorW - 0.1, 1.05, 0.05);
  const rh = new three.Mesh(fHandleGeo, materials.mirrorGoldBrass);
  rh.position.set(-fDoorW + 0.1, 1.05, 0.05);
  leftFrenchDoorPivot.add(lh);
  rightFrenchDoorPivot.add(rh);
  group.add(leftFrenchDoorPivot, rightFrenchDoorPivot);
  trackedGeos.push(leftFrenchGeo, frenchGlassGeo, fHandleGeo);

  // Balcony door solid blocker (moves cleanly out of raycast path once French doors swing open)
  const balconyDoorBlockerGeo = new three.BoxGeometry(2.3, 3.0, 0.22);
  const balconyDoorBlockerMat = new three.MeshBasicMaterial();
  const balconyDoorBlockerMesh = new three.Mesh(balconyDoorBlockerGeo, balconyDoorBlockerMat);
  vTmp.set(0, 1.5, -studyDepth).applyMatrix4(suiteOriginMat);
  balconyDoorBlockerMesh.position.copy(vTmp);
  balconyDoorBlockerMesh.visible = false;
  balconyDoorBlockerMesh.updateMatrixWorld(true);
  trackedGeos.push(balconyDoorBlockerGeo);

  // Open Stargazing Balcony Stone Floor & Carved White Marble + Brass Balustrades
  const balMidZ = -studyDepth - balconyDepth * 0.5;
  carraraParts.push(
    { geometry: new three.BoxGeometry(halfBalconyW * 2, 0.14, balconyDepth + 0.1), matrix: suiteOriginMat.clone().multiply(composeMat(0, -0.07, balMidZ)) },
    // Rear & side carved white marble balustrade copings and plinths
    { geometry: new three.BoxGeometry(halfBalconyW * 2 + 0.14, 0.16, 0.26), matrix: suiteOriginMat.clone().multiply(composeMat(0, 0.08, balconyEndZ + 0.12)) },
    { geometry: new three.BoxGeometry(halfBalconyW * 2 + 0.18, 0.09, 0.30), matrix: suiteOriginMat.clone().multiply(composeMat(0, 0.98, balconyEndZ + 0.12)) },
    { geometry: new three.BoxGeometry(0.26, 0.16, balconyDepth), matrix: suiteOriginMat.clone().multiply(composeMat(-halfBalconyW + 0.12, 0.08, balMidZ)) },
    { geometry: new three.BoxGeometry(0.26, 0.16, balconyDepth), matrix: suiteOriginMat.clone().multiply(composeMat(halfBalconyW - 0.12, 0.08, balMidZ)) },
    { geometry: new three.BoxGeometry(0.30, 0.09, balconyDepth), matrix: suiteOriginMat.clone().multiply(composeMat(-halfBalconyW + 0.12, 0.98, balMidZ)) },
    { geometry: new three.BoxGeometry(0.30, 0.09, balconyDepth), matrix: suiteOriginMat.clone().multiply(composeMat(halfBalconyW - 0.12, 0.98, balMidZ)) }
  );
  // Turned white marble balusters + brass handrails & corner lanterns along balcony parapet
  for (let bx = -2.55; bx <= 2.55; bx += 0.425) {
    carraraParts.push({
      geometry: new three.CylinderGeometry(0.052, 0.068, 0.80, 10),
      matrix: suiteOriginMat.clone().multiply(composeMat(bx, 0.56, balconyEndZ + 0.12)),
    });
  }
  for (let bz = -studyDepth - 0.45; bz >= balconyEndZ + 0.45; bz -= 0.48) {
    for (const side of [-1, 1] as const) {
      carraraParts.push({
        geometry: new three.CylinderGeometry(0.052, 0.068, 0.80, 10),
        matrix: suiteOriginMat.clone().multiply(composeMat(side * (halfBalconyW - 0.12), 0.56, bz)),
      });
    }
  }
  goldTrimParts.push(
    { geometry: new three.BoxGeometry(halfBalconyW * 2 + 0.12, 0.035, 0.08), matrix: suiteOriginMat.clone().multiply(composeMat(0, 1.04, balconyEndZ + 0.12)) },
    { geometry: new three.BoxGeometry(0.08, 0.035, balconyDepth), matrix: suiteOriginMat.clone().multiply(composeMat(-halfBalconyW + 0.12, 1.04, balMidZ)) },
    { geometry: new three.BoxGeometry(0.08, 0.035, balconyDepth), matrix: suiteOriginMat.clone().multiply(composeMat(halfBalconyW - 0.12, 1.04, balMidZ)) }
  );
  // Balcony parapet collision boundaries
  obstacleParts.push(
    { geometry: new three.BoxGeometry(halfBalconyW * 2 + 0.4, 2.2, 0.5), matrix: suiteOriginMat.clone().multiply(composeMat(0, 1.1, balconyEndZ)) },
    { geometry: new three.BoxGeometry(0.5, 2.2, balconyDepth + 0.4), matrix: suiteOriginMat.clone().multiply(composeMat(-halfBalconyW, 1.1, balMidZ)) },
    { geometry: new three.BoxGeometry(0.5, 2.2, balconyDepth + 0.4), matrix: suiteOriginMat.clone().multiply(composeMat(halfBalconyW, 1.1, balMidZ)) }
  );

  // 7. Multi-Part 3D Brass & Mahogany Refractor Telescope (`x: 0.22, z: -7.25` facing -Z night sky)
  const scopeOrigin = suiteOriginMat.clone().multiply(composeMat(0.22, 0, -7.25));
  const tripodRadius = 0.42;
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * Math.PI * 2 + 0.35;
    const fx = Math.cos(a) * tripodRadius;
    const fz = Math.sin(a) * tripodRadius;
    const topPos = new three.Vector3(0, 1.20, 0);
    const footPos = new three.Vector3(fx, 0.02, fz);
    const legVec = footPos.clone().sub(topPos);
    const legLen = legVec.length();
    const midPt = topPos.clone().add(footPos).multiplyScalar(0.5);
    const legQuat = new three.Quaternion().setFromUnitVectors(
      new three.Vector3(0, -1, 0),
      legVec.clone().normalize()
    );
    const legMat = new three.Matrix4().compose(midPt, legQuat, new three.Vector3(1, 1, 1));
    walnutParts.push({
      geometry: new three.CylinderGeometry(0.022, 0.017, legLen, 8),
      matrix: scopeOrigin.clone().multiply(legMat),
    });
    const ferrulePt = topPos.clone().lerp(footPos, 0.93);
    const ferruleMat = new three.Matrix4().compose(ferrulePt, legQuat, new three.Vector3(1, 1, 1));
    brassParts.push({
      geometry: new three.CylinderGeometry(0.022, 0.018, 0.14, 8),
      matrix: scopeOrigin.clone().multiply(ferruleMat),
    });
  }
  brassParts.push(
    { geometry: new three.CylinderGeometry(0.09, 0.11, 0.12, 16), matrix: scopeOrigin.clone().multiply(composeMat(0, 1.22, 0)) },
    { geometry: new three.BoxGeometry(0.14, 0.18, 0.06), matrix: scopeOrigin.clone().multiply(composeMat(0, 1.35, 0)) },
    // Main refractor optical tube tilted upward ~21 deg toward -Z sky
    { geometry: new three.CylinderGeometry(0.065, 0.052, 0.52, 16), matrix: scopeOrigin.clone().multiply(composeMat(0, 1.48, -0.34, 0, Math.PI * 0.5 - 0.36, 0)) },
    { geometry: new three.CylinderGeometry(0.048, 0.028, 0.32, 14), matrix: scopeOrigin.clone().multiply(composeMat(0, 1.31, 0.18, 0, Math.PI * 0.5 - 0.36, 0)) },
    { geometry: new three.TorusGeometry(0.068, 0.008, 8, 20), matrix: scopeOrigin.clone().multiply(composeMat(0, 1.56, -0.56, 0, -0.36, 0)) },
    // Eyepiece cup + miniature finder scope
    { geometry: new three.CylinderGeometry(0.022, 0.018, 0.12, 12), matrix: scopeOrigin.clone().multiply(composeMat(0, 1.24, 0.36, 0, Math.PI * 0.5 - 0.36, 0)) },
    { geometry: new three.CylinderGeometry(0.018, 0.016, 0.28, 10), matrix: scopeOrigin.clone().multiply(composeMat(0.075, 1.52, -0.10, 0, Math.PI * 0.5 - 0.36, 0)) }
  );
  walnutParts.push({
    geometry: new three.CylinderGeometry(0.062, 0.058, 0.42, 16),
    matrix: scopeOrigin.clone().multiply(composeMat(0, 1.40, -0.06, 0, Math.PI * 0.5 - 0.36, 0)),
  });
  crystalParts.push({
    geometry: new three.CylinderGeometry(0.060, 0.060, 0.02, 16),
    matrix: scopeOrigin.clone().multiply(composeMat(0, 1.57, -0.58, 0, Math.PI * 0.5 - 0.36, 0)),
  });
  obstacleParts.push({
    geometry: new three.BoxGeometry(0.85, 1.7, 0.95),
    matrix: scopeOrigin.clone().multiply(composeMat(0, 0.85, 0)),
  });

  // Walkable floor colliders: Vestibule -> Compact Study -> Open Balcony (`y = 0.0m` flush!)
  walkableParts.push(
    { geometry: new three.BoxGeometry(2.4, 0.14, foyerDepth + 0.5), matrix: suiteOriginMat.clone().multiply(composeMat(0, -0.07, foyerHalfLen)) },
    { geometry: new three.BoxGeometry(halfStudyW * 2 - 0.16, 0.14, studyDepth + 0.15), matrix: suiteOriginMat.clone().multiply(composeMat(0, -0.07, studyMidZ)) },
    { geometry: new three.BoxGeometry(halfBalconyW * 2 - 0.3, 0.14, balconyDepth - 0.1), matrix: suiteOriginMat.clone().multiply(composeMat(0, -0.07, balMidZ)) }
  );

  // Merge room meshes cleanly
  const addMerged = (parts: MergeGeometryPart[], mat: THREE.Material) => {
    if (parts.length === 0) return;
    const mesh = new three.Mesh(mergeStaticGeometries(three, parts), mat);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    group.add(mesh);
    trackedGeos.push(mesh.geometry);
  };
  addMerged(wallParts, materials.suiteWallUpperMat);
  addMerged(ceilingParts, materials.carvedWalnut);
  addMerged(wainscotParts, materials.carvedWalnut);
  addMerged(moldingParts, materials.ivoryMolding);
  addMerged(goldTrimParts, materials.mirrorGoldBrass);
  addMerged(carraraParts, materials.brightStairMarble);
  addMerged(floorParts, materials.hardwoodFloorMat);
  addMerged(rugParts, materials.persianCarpet);
  addMerged(walnutParts, materials.carvedWalnut);
  addMerged(velvetEmeraldParts, materials.velvetEmerald);
  addMerged(velvetSapphireParts, materials.suiteVelvetSapphire);
  addMerged(velvetRoseParts, materials.velvetRose);
  addMerged(brassParts, materials.brushedBrass);
  addMerged(crystalParts, materials.chandelierCrystal);
  void glassParts;

  // Collider meshes
  const colliderDummyMat = new three.MeshBasicMaterial();
  const walkableMesh = new three.Mesh(mergeStaticGeometries(three, walkableParts), colliderDummyMat);
  walkableMesh.position.y = floorOffsetY;
  walkableMesh.updateMatrixWorld(true);
  const obstacleMesh = new three.Mesh(mergeStaticGeometries(three, obstacleParts), colliderDummyMat);
  obstacleMesh.position.y = floorOffsetY;
  obstacleMesh.updateMatrixWorld(true);

  // 8. Interactive Tap Hitboxes (Lantern, Blank Parchment, French Doors, 3D Telescope)
  const tapBoxGeo = new three.BoxGeometry(1, 1, 1);
  const wallTapHitMat = new three.MeshBasicMaterial({ visible: false });
  const hitMeshByKind = new Map<string, THREE.Mesh>();
  const pushInteractHitbox = (
    targetId: string,
    titleUrdu: string,
    localPos: readonly [number, number, number],
    size: readonly [number, number, number],
    standLocal: readonly [number, number, number],
    lookPitch: number,
    interactKind: 'lantern' | 'letter' | 'balcony-door' | 'telescope'
  ) => {
    const hit = new three.Mesh(tapBoxGeo, wallTapHitMat);
    const worldPos = new three.Vector3(localPos[0], localPos[1], localPos[2]).applyMatrix4(suiteOriginMat);
    const standPos = new three.Vector3(standLocal[0], 0, standLocal[2]).applyMatrix4(suiteOriginMat);
    hit.position.set(worldPos.x, worldPos.y + floorOffsetY, worldPos.z);
    hit.scale.set(size[0], size[1], size[2]);
    hit.userData = {
      tapTargetId: targetId,
      roomActId: door.actId,
      stargazingInteract: interactKind,
    };
    hit.updateMatrixWorld(true);
    group.add(hit);
    wallTapHitMeshes.push(hit);
    hitMeshByKind.set(interactKind, hit);

    wallTapTargets.push({
      targetId,
      kind: 'frame',
      actId: door.actId,
      titleUrdu,
      floorY: worldRoomFloorY + floorOffsetY,
      standPos: [standPos.x, worldRoomFloorY + floorOffsetY, standPos.z],
      targetPos: [worldPos.x, worldPos.y + floorOffsetY, worldPos.z],
      lookYawRad: 0,
      lookPitchRad: lookPitch,
      roomFloorY: worldRoomFloorY + floorOffsetY,
    });
  };

  pushInteractHitbox('room-act-3-lantern', 'قدیم پیتل کا لیمپ', [-0.44, 1.02, -2.62], [0.58, 0.76, 0.58], [-0.44, 0, -1.62], -0.26, 'lantern');
  pushInteractHitbox('room-act-3-letter', 'تمنا نامہ (پُرانا کاغذ)', [0.18, 0.90, -2.44], [0.68, 0.50, 0.68], [0.18, 0, -1.56], -0.34, 'letter');
  pushInteractHitbox('room-act-3-balcony-door', 'شیشے کا بالکونی دروازہ', [0, 1.5, -4.60], [2.2, 2.9, 0.42], [0, 0, -3.75], 0, 'balcony-door');
  pushInteractHitbox('room-act-3-telescope', 'آسمانی دوربین (ٹیلی اسکوپ)', [0.22, 1.25, -7.25], [1.25, 1.75, 1.35], [0.22, 0, -6.50], 0.28, 'telescope');

  // Room-side entrance mahogany exit door tap hitbox (consistent with all other suites)
  const roomExitHitMesh = new three.Mesh(tapBoxGeo, wallTapHitMat);
  roomExitHitMesh.position.set(
    door.x - sinD * 0.36,
    worldRoomFloorY + floorOffsetY + 1.68,
    door.z - cosD * 0.36
  );
  roomExitHitMesh.rotation.y = door.rotY;
  roomExitHitMesh.scale.set(2.1, 3.1, 0.9);
  roomExitHitMesh.userData.roomExitDoorActId = door.actId;
  roomExitHitMesh.updateMatrixWorld(true);
  wallTapHitMeshes.push(roomExitHitMesh);

  // 9. Shader-Invariant 3-Light Rig (Exact 1 Fill Hemi + 2 Non-Shadow PointLights matching all rooms!)
  const roomLightsGroup = new three.Group();
  roomLightsGroup.name = 'room-lights-ROOM_3';
  const roomFillHemi = new three.HemisphereLight(0x88a8e2, 0x2a2016, 0.48);
  roomFillHemi.position.set(0, studyH + 1.2, 0);
  const roomLight = new three.PointLight(0xffb347, 0.24, 14.5, 1.4);
  roomLight.castShadow = false;
  vTmp.set(-0.44, 1.32, -2.62).applyMatrix4(suiteOriginMat);
  roomLight.position.copy(vTmp);

  const roomAccentLight = new three.PointLight(0x9fbfff, 0.52, 14.0, 1.45);
  roomAccentLight.castShadow = false;
  vTmp.set(0, 2.65, -6.4).applyMatrix4(suiteOriginMat);
  roomAccentLight.position.copy(vTmp);

  roomLightsGroup.add(roomFillHemi, roomLight, roomAccentLight);
  group.add(roomLightsGroup);

  // 10. Shared Astronomical Pitch-Black Night Sky Surrounding Open Balcony (`0x02040a`)
  const celestialSky = createCelestialSkyBundle(three, {
    radius: 82,
    skyHex: SHARED_MOON_SKY_CONFIG.skyDomeHex,
    moonAngularScale: 1.0,
    includeStarCatalog: true,
    includeUniqueStar: true,
    includeMeteors: true,
    includeInscription: true,
  });
  const skyOrigin = new three.Vector3(0, 0, -5.2).applyMatrix4(suiteOriginMat);
  celestialSky.group.position.copy(skyOrigin);
  group.add(celestialSky.group);

  // 11. Interactive State Machine (Lantern -> Parchment Wish -> French Doors & Letter Flight -> Telescope 4.5s Gaze-Lock)
  let lanternLit = false;
  let lanternGlowAlpha = 0;
  let letterOpen = false;
  let letterSaved = false;
  let wishText = '';
  let balconyDoorsOpen = false;
  let balconyDoorsAnim = 0;
  let wishFlightT = -1; // -1 inactive, 0..1 ribbon seal + moon flight
  let onBalcony = false;
  let nearTelescope = false;
  let telescopeActive = false;
  let telescopeZoom = 2.0;
  let telescopeYawRad = 0.14;
  let telescopePitchRad = 0.28;
  let isStarInFrame = false;
  let gazeElapsedSec = 0;
  let starDescended = false;
  let starDescentProgress01 = 0;
  let starDescendSoundFired = false;
  let skyMessageVisible = false;
  let inscriptionOpacity = 0;

  const camVecTmp = new three.Vector3();
  const starDirTmp = new three.Vector3();
  const starProjTmp = new three.Vector3();
  const moonDirTmp = new three.Vector3();

  function refreshDeskParchment(text: string): void {
    const prevTex = deskParchmentTex;
    deskParchmentTex = buildParchmentSheetTexture(three, text);
    deskParchmentMat.map = deskParchmentTex;
    deskParchmentMat.needsUpdate = true;
    prevTex?.dispose();
  }

  function igniteLantern(): boolean {
    const newlyLit = !lanternLit;
    lanternLit = true;
    flameMesh.visible = true;
    if (newlyLit) {
      options?.onLanternLit?.();
    }
    return true;
  }

  function openWishLetter(): boolean {
    letterOpen = true;
    telescopeActive = false;
    return true;
  }

  function updateStargazingWishText(nextText: string): boolean {
    wishText = nextText;
    return true;
  }

  function submitStargazingWishLetter(nextText: string): boolean {
    wishText = nextText.trim().length > 0 ? nextText : wishText;
    refreshDeskParchment(wishText || '✦');
    letterOpen = false;
    letterSaved = true;
    balconyDoorsOpen = true;
    // Unlock rear balcony doorway & park door raycast box so user can tap straight onto 3D Telescope!
    balconyDoorBlockerMesh.position.y = -25;
    balconyDoorBlockerMesh.updateMatrixWorld(true);
    const bDoorHit = hitMeshByKind.get('balcony-door');
    if (bDoorHit) {
      bDoorHit.position.y = -25;
      bDoorHit.updateMatrixWorld(true);
    }
    deskParchmentMesh.visible = false;
    wishFlightT = 0;
    sealedWishGroup.visible = true;
    options?.onLetterSealed?.();
    return true;
  }

  function closeStargazingWishLetter(): boolean {
    letterOpen = false;
    return true;
  }

  function setTelescopeActive(active: boolean): boolean {
    if (active && !balconyDoorsOpen) return false;
    telescopeActive = active;
    if (active) {
      letterOpen = false;
      telescopeYawRad = 0.12;
      telescopePitchRad = 0.29;
      telescopeZoom = Math.max(1.5, Math.min(6.0, telescopeZoom));
      isStarInFrame = false;
      gazeElapsedSec = 0;
    } else {
      isStarInFrame = false;
      gazeElapsedSec = 0;
    }
    return true;
  }

  function panTelescopeView(deltaYawRad: number, deltaPitchRad: number): boolean {
    if (!telescopeActive) return false;
    telescopeYawRad = Math.max(-0.78, Math.min(0.78, telescopeYawRad + deltaYawRad));
    telescopePitchRad = Math.max(-0.04, Math.min(0.74, telescopePitchRad + deltaPitchRad));
    return true;
  }

  function setTelescopeZoom(zoom: number): boolean {
    telescopeZoom = Math.max(1.5, Math.min(6.0, zoom));
    return true;
  }

  function handleRoomInteract(userData: Record<string, unknown>, isAutoArrival = false): boolean {
    const kind = userData.stargazingInteract;
    const targetId = userData.tapTargetId;
    if (kind === 'lantern' || targetId === 'room-act-3-lantern') {
      return igniteLantern();
    }
    if (kind === 'letter' || targetId === 'room-act-3-letter') {
      return openWishLetter();
    }
    if (kind === 'telescope' || targetId === 'room-act-3-telescope') {
      if (isAutoArrival || nearTelescope) {
        return setTelescopeActive(true);
      }
      return false;
    }
    if (kind === 'balcony-door' || targetId === 'room-act-3-balcony-door') {
      if (!balconyDoorsOpen && !letterOpen) {
        return igniteLantern();
      }
      return balconyDoorsOpen;
    }
    return false;
  }

  function getTelescopeCameraPose() {
    if (!telescopeActive) return null;
    // Positioned cleanly ahead of the telescope objective & balcony parapet so zero tripod/brass geometry ever clips the lens
    const eyeWorld = new three.Vector3(0.22, 1.62, -7.95).applyMatrix4(suiteOriginMat);
    return {
      x: eyeWorld.x,
      y: eyeWorld.y + floorOffsetY,
      z: eyeWorld.z,
      yaw: door.rotY + telescopeYawRad,
      pitch: telescopePitchRad,
      fov: 58 / telescopeZoom,
    };
  }

  function getStargazingHudSnapshot(): StargazingHudSnapshot {
    return {
      active: true,
      roomTitleUrdu: STARGAZING_TITLE_URDU,
      lanternLit,
      letterOpen,
      letterSaved,
      wishText,
      balconyDoorsOpen,
      onBalcony,
      nearTelescope,
      telescopeActive,
      telescopeZoom: Number(telescopeZoom.toFixed(2)),
      isStarInFrame,
      gazeProgress01: Number(Math.min(1, gazeElapsedSec / STARGAZING_GAZE_LOCK_DURATION_SEC).toFixed(3)),
      gazeElapsedSec: Number(gazeElapsedSec.toFixed(2)),
      starDescended,
      starDescentProgress01: Number(starDescentProgress01.toFixed(3)),
      skyMessageVisible,
      skyMessageUrdu: createInactiveStargazingHudSnapshot().skyMessageUrdu,
    };
  }

  function update(
    elapsedSec: number,
    dtSec: number,
    camX: number,
    camY: number,
    camZ: number,
    _canAutoTrigger?: boolean,
    camera?: THREE.PerspectiveCamera
  ): void {
    const dt = Math.min(0.08, Math.max(0.001, dtSec));
    camVecTmp.set(camX, camY, camZ);

    // Track whether player is outside on Stargazing Balcony (`zLocal <= -4.75`) or near Telescope
    const localCam = camVecTmp.clone().applyMatrix4(suiteOriginMat.clone().invert());
    onBalcony = localCam.z <= -4.75;
    const scopeStandWorld = new three.Vector3(0.22, 0, -7.25).applyMatrix4(suiteOriginMat);
    nearTelescope =
      balconyDoorsOpen &&
      Math.hypot(camX - scopeStandWorld.x, camZ - scopeStandWorld.z) <= 2.35;

    // 1. Animate lantern warm golden ramp & subtle candle flame flicker
    const targetGlow = lanternLit ? 1.0 : 0.0;
    lanternGlowAlpha += (targetGlow - lanternGlowAlpha) * Math.min(1, dt * 4.5);
    const flicker = lanternLit ? 0.88 + 0.12 * Math.sin(elapsedSec * 14.3) + 0.07 * Math.cos(elapsedSec * 23.1) : 1.0;
    roomLight.intensity = 0.28 + lanternGlowAlpha * 4.65 * flicker;
    roomFillHemi.intensity = 0.44 + lanternGlowAlpha * 0.36;
    lanternGlassMat.emissiveIntensity = 0.02 + lanternGlowAlpha * 1.85 * flicker;
    if (flameMesh.visible) {
      flameMesh.scale.set(0.9 + 0.14 * flicker, 0.85 + 0.22 * flicker, 0.9 + 0.14 * flicker);
    }

    // 2. Swing outward French balcony doors when wish saved (`~1.2s`)
    const doorTarget = balconyDoorsOpen ? 1 : 0;
    balconyDoorsAnim += (doorTarget - balconyDoorsAnim) * Math.min(1, dt * 3.2);
    const swingRad = balconyDoorsAnim * 1.48;
    leftFrenchDoorPivot.rotation.y = door.rotY - swingRad;
    rightFrenchDoorPivot.rotation.y = door.rotY + swingRad;

    // 3. Sealed Wish Letter parabolic flight out through French doors toward the Moon
    if (wishFlightT >= 0 && wishFlightT < 1) {
      wishFlightT = Math.min(1, wishFlightT + dt / 2.25);
      if (wishFlightT < 0.25) {
        // Stage A: Ribbon seal gentle hover off tabletop
        const p = wishFlightT / 0.25;
        vTmp.set(0.18, 0.84 + p * 0.42, -2.44).applyMatrix4(suiteOriginMat);
        sealedWishGroup.position.copy(vTmp);
        sealedWishGroup.rotation.set(0.08 * p, door.rotY, 0.1 * Math.sin(p * Math.PI));
        sealedWishGroup.scale.setScalar(1.0 + p * 0.15);
      } else {
        // Stage B: Smooth graceful flight out through open balcony doors toward Moon!
        const p = (wishFlightT - 0.25) / 0.75;
        const ease = p * p * (3 - 2 * p);
        celestialSky.getMoonDirection(moonDirTmp);
        const startP = new three.Vector3(0.18, 1.26, -2.44).applyMatrix4(suiteOriginMat);
        const targetP = skyOrigin.clone().addScaledVector(moonDirTmp, 42);
        sealedWishGroup.position.lerpVectors(startP, targetP, ease);
        sealedWishGroup.position.y += Math.sin(p * Math.PI) * 1.35;
        sealedWishGroup.rotation.set(-0.28 * ease, door.rotY + p * 0.45, Math.sin(p * 4) * 0.12);
        const shrink = Math.max(0.02, 1.15 * (1 - Math.max(0, (p - 0.65) / 0.35)));
        sealedWishGroup.scale.setScalar(shrink);
      }
      if (wishFlightT >= 1) {
        sealedWishGroup.visible = false;
      }
    }

    // 4. Strict 4.5-Second Gaze-Lock Detection while in Telescope View Mode
    if (telescopeActive && !starDescended && camera) {
      celestialSky.getUniqueStarDirection(starDirTmp);
      starProjTmp.copy(skyOrigin).addScaledVector(starDirTmp, 68).project(camera);
      const radialDist = Math.hypot(starProjTmp.x, starProjTmp.y);
      const inFrameNow = starProjTmp.z > -1 && starProjTmp.z < 1 && radialDist <= 0.40;
      if (inFrameNow) {
        isStarInFrame = true;
        gazeElapsedSec = Math.min(STARGAZING_GAZE_LOCK_DURATION_SEC, gazeElapsedSec + dt);
        if (gazeElapsedSec >= STARGAZING_GAZE_LOCK_DURATION_SEC) {
          starDescended = true;
          isStarInFrame = false;
          if (!starDescendSoundFired) {
            starDescendSoundFired = true;
            options?.onStarDescended?.();
          }
        }
      } else {
        // Moving star outside crosshair frame before 4.5s strictly resets lock to 0!
        isStarInFrame = false;
        gazeElapsedSec = 0;
      }
    } else if (!telescopeActive) {
      isStarInFrame = false;
      if (!starDescended) {
        gazeElapsedSec = 0;
      }
    }

    // 5. Slow Star Descent Animation (~5.5s) + Golden Urdu Calligraphy Reveal beside Moon
    if (starDescended && starDescentProgress01 < 1) {
      starDescentProgress01 = Math.min(
        1,
        starDescentProgress01 + dt / STARGAZING_STAR_DESCENT_DURATION_SEC
      );
    }
    if (starDescended && starDescentProgress01 >= 0.22) {
      skyMessageVisible = true;
      inscriptionOpacity = Math.min(1, inscriptionOpacity + dt * 0.72);
      celestialSky.setInscriptionOpacity(inscriptionOpacity);
    }

    celestialSky.update(elapsedSec, camVecTmp, starDescentProgress01);
  }

  function setLightsVisible(visible: boolean): void {
    roomLightsGroup.visible = visible;
    roomLight.visible = visible;
    roomFillHemi.visible = visible;
    roomAccentLight.visible = visible;
  }

  return {
    actId: door.actId,
    roomId: door.roomId,
    group,
    roomLight,
    floorY: worldRoomFloorY + floorOffsetY,
    getWalkableObjects: () => [walkableMesh],
    getObstacleObjects: () => [obstacleMesh, balconyDoorBlockerMesh],
    getWallTapHitMeshes: () => wallTapHitMeshes,
    getWallTapTargets: () => wallTapTargets,
    setLightsVisible,
    setExitDoorOpenProgress(progress: number): void {
      const p = Math.max(0, Math.min(1, progress));
      const swing = p * 1.42;
      leftExitLeaf.rotation.y = door.rotY + swing;
      rightExitLeaf.rotation.y = door.rotY - swing;
    },
    setExitDoorVisible(visible: boolean): void {
      leftExitLeaf.visible = visible;
      rightExitLeaf.visible = visible;
      hallVistaGroup.visible = visible;
    },
    update,
    handleRoomInteract,
    getStargazingHudSnapshot,
    updateStargazingWishText,
    submitStargazingWishLetter,
    closeStargazingWishLetter,
    setTelescopeActive,
    panTelescopeView,
    setTelescopeZoom,
    getTelescopeCameraPose,
    onRoomExit(): void {
      telescopeActive = false;
      letterOpen = false;
      isStarInFrame = false;
      if (!starDescended) {
        gazeElapsedSec = 0;
      }
    },
    dispose(): void {
      for (const geo of trackedGeos) {
        geo.dispose();
      }
      exitLeafGeo.dispose();
      rightExitGeo.dispose();
      exitTrimGeo.dispose();
      exitTrimRightGeo.dispose();
      vistaBack.geometry.dispose();
      vistaFloor.geometry.dispose();
      lanternGlassMat.dispose();
      flameMat.dispose();
      deskParchmentMat.dispose();
      deskParchmentTex?.dispose();
      skyChartMat.dispose();
      skyChartTex?.dispose();
      packetMat.dispose();
      ribbonMat.dispose();
      waxMat.dispose();
      frenchGlassMat.dispose();
      balconyDoorBlockerMat.dispose();
      walkableMesh.geometry.dispose();
      obstacleMesh.geometry.dispose();
      colliderDummyMat.dispose();
      tapBoxGeo.dispose();
      wallTapHitMat.dispose();
      roomLight.dispose();
      roomFillHemi.dispose();
      roomAccentLight.dispose();
      celestialSky.dispose();
    },
  };
}
