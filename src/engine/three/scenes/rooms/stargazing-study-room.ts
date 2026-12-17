import type * as THREE from 'three';
import {
  createInactiveStargazingHudSnapshot,
  SHARED_MOON_SKY_CONFIG,
  STARGAZING_GAZE_LOCK_DURATION_SEC,
  STARGAZING_STAR_DESCENT_DURATION_SEC,
  STARGAZING_TITLE_URDU,
  type ScreenAnchorPct,
  type StargazingHudSnapshot,
  type StargazingLetterPhase,
} from '@core/contracts/stargazing-room';
import { createCarvedDoorLeafGeometry, createDoorHardwareGeometry } from '../../utils/carved-door-geometry';
import { mergeStaticGeometries, type MergeGeometryPart } from '../../utils/geometry-merge';
import type { ThreeNamespace } from '../../loader';
import type { MansionInteriorMaterialBundle } from '../../materials/mansion-interior-materials';
import {
  SUITE_LATERAL_OFFSETS,
  type HallDoorPlacement,
  type RoomWalkBoundsSpec,
  type WallTapTargetSpec,
} from '../mansion-layout';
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
  grad.addColorStop(0, '#f8edd6');
  grad.addColorStop(0.75, '#ecd5ad');
  grad.addColorStop(1, '#c9a774');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 640);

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
 * Builds `ROOM_3` ("ستاروں کا جہاں" / Upper-Floor Top-Right Study & Stargazing Balcony):
 * - Positioned level on upper-right mezzanine (`yBase = 3.85`, `x = +4.15`, `z = -16.78`)
 * - Spacious `6.0m x 5.8m` non-linear study layout with off-center angled desk, reading armchair,
 *   wall bookcase, star atlas, and clear `>= 2.2m` passage to right-side balcony French doors
 * - Multi-part vintage Mughal 3D brass & amber-glass Kandeel (`LatheGeometry` + filigree ribs + inner flame)
 * - Continuous wish-letter lift -> curl/roll -> crimson-gold silk ribbon & wax seal -> French door swing -> sky flight
 *   with permanent `wishLetterSent` table hitbox detachment once sent
 * - Open upper-right Stargazing Balcony aligned to exterior Moon (`SHARED_MOON_SKY_CONFIG`) + 23 Jan 2006 Telescope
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
  const invSuiteOriginMat = suiteOriginMat.clone().invert();

  // Spacious 6.0m x 5.8m Study (`xLocal: -3.0..+3.0`, `zLocal: 0..-5.8`, `y: 0..4.1`)
  const halfStudyW = 3.0;
  const studyDepth = 5.8;
  const studyH = 4.1;
  // Offset Right-Side French Doors on East wall (`xLocal = +3.0, zLocal = -3.15`) -> Open Upper-Right Balcony (`xLocal: +3.0..+7.35`, `zLocal: -5.80..-0.75`)
  const balconyMinX = halfStudyW;
  const balconyMaxX = 7.35;
  const balconyWidth = balconyMaxX - balconyMinX;
  const balconyMidX = (balconyMinX + balconyMaxX) * 0.5;
  const balconyMinZ = -5.80;
  const balconyMaxZ = -0.75;
  const balconyDepth = balconyMaxZ - balconyMinZ;
  const balconyMidZ = (balconyMinZ + balconyMaxZ) * 0.5;
  const frenchDoorCenterZ = -3.15;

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
  const walkableParts: MergeGeometryPart[] = [];
  const obstacleParts: MergeGeometryPart[] = [];
  const trackedGeos: THREE.BufferGeometry[] = [];
  const wallTapHitMeshes: THREE.Mesh[] = [];
  const wallTapTargets: WallTapTargetSpec[] = [];
  const vTmp = new three.Vector3();

  // 1. Entry Vestibule Corridor (`zLocal: 0 .. +2.2`, width `2.4m`) + Exact Scale Exit Double Doors
  const vestibuleHalfW = 1.2;
  const foyerHalfLen = foyerDepth * 0.5;
  wallParts.push(
    { geometry: new three.BoxGeometry(0.24, studyH, foyerDepth), matrix: suiteOriginMat.clone().multiply(composeMat(-vestibuleHalfW, studyH * 0.5, foyerHalfLen)) },
    { geometry: new three.BoxGeometry(0.24, studyH, foyerDepth), matrix: suiteOriginMat.clone().multiply(composeMat(vestibuleHalfW, studyH * 0.5, foyerHalfLen)) },
    { geometry: new three.BoxGeometry(2.5, 1.0, 0.24), matrix: doorFrameMat.clone().multiply(composeMat(0, 3.35, 0.02)) }
  );
  ceilingParts.push({
    geometry: new three.BoxGeometry(2.6, 0.16, foyerDepth + 0.12),
    matrix: suiteOriginMat.clone().multiply(composeMat(0, studyH - 0.05, foyerHalfLen)),
  });
  carraraParts.push({
    geometry: new three.BoxGeometry(2.6, 0.04, foyerDepth + 0.4),
    matrix: suiteOriginMat.clone().multiply(composeMat(0, -0.02, foyerHalfLen)),
  });
  wainscotParts.push(
    { geometry: new three.BoxGeometry(0.05, 1.12, foyerDepth - 0.1), matrix: suiteOriginMat.clone().multiply(composeMat(-vestibuleHalfW + 0.12, 0.56, foyerHalfLen)) },
    { geometry: new three.BoxGeometry(0.05, 1.12, foyerDepth - 0.1), matrix: suiteOriginMat.clone().multiply(composeMat(vestibuleHalfW - 0.12, 0.56, foyerHalfLen)) }
  );
  // Solid vestibule perimeter obstacle walls (prevents clipping sideways through vestibule!)
  obstacleParts.push(
    { geometry: new three.BoxGeometry(0.45, studyH, foyerDepth + 0.4), matrix: suiteOriginMat.clone().multiply(composeMat(-vestibuleHalfW - 0.14, studyH * 0.5, foyerHalfLen)) },
    { geometry: new three.BoxGeometry(0.45, studyH, foyerDepth + 0.4), matrix: suiteOriginMat.clone().multiply(composeMat(vestibuleHalfW + 0.14, studyH * 0.5, foyerHalfLen)) }
  );

  // Room-side animated exit double doors matching Hall shutter scale (`0.76 * door.scale`)
  const ds = door.scale;
  const exitLeafW = 0.76 * ds;
  const exitLeafH = 2.84 * ds;
  const exitHingeOffset = 0.77 * ds;
  const exitLeafGeo = createCarvedDoorLeafGeometry(three, exitLeafW, exitLeafH, 0.12);
  exitLeafGeo.translate(exitLeafW * 0.5, exitLeafH * 0.5, 0);
  const rightExitGeo = createCarvedDoorLeafGeometry(three, exitLeafW, exitLeafH, 0.12);
  rightExitGeo.translate(-exitLeafW * 0.5, exitLeafH * 0.5, 0);
  const exitTrimGeo = createDoorHardwareGeometry(three);
  exitTrimGeo.translate(exitLeafW * 0.88, 1.04 * ds, 0);
  const exitTrimRightGeo = createDoorHardwareGeometry(three);
  exitTrimRightGeo.translate(-exitLeafW * 0.88, 1.04 * ds, 0);

  const leftExitLeaf = new three.Mesh(exitLeafGeo, materials.mahoganyDoorMat);
  const leftExitPos = new three.Vector3(-exitHingeOffset, 0, 0.12 * ds).applyMatrix4(doorFrameMat);
  leftExitLeaf.position.copy(leftExitPos);
  leftExitLeaf.rotation.y = door.rotY;
  leftExitLeaf.scale.setScalar(ds);
  leftExitLeaf.visible = false;
  leftExitLeaf.add(new three.Mesh(exitTrimGeo, materials.mirrorGoldBrass));

  const rightExitLeaf = new three.Mesh(rightExitGeo, materials.mahoganyDoorMat);
  const rightExitPos = new three.Vector3(exitHingeOffset, 0, 0.12 * ds).applyMatrix4(doorFrameMat);
  rightExitLeaf.position.copy(rightExitPos);
  rightExitLeaf.rotation.y = door.rotY;
  rightExitLeaf.scale.setScalar(ds);
  rightExitLeaf.visible = false;
  rightExitLeaf.add(new three.Mesh(exitTrimRightGeo, materials.mirrorGoldBrass));
  group.add(leftExitLeaf, rightExitLeaf);

  const hallVistaGroup = new three.Group();
  const vistaBack = new three.Mesh(new three.PlaneGeometry(5.2, 4.4), materials.creamMarbleWall);
  const vistaFloor = new three.Mesh(new three.PlaneGeometry(5.2, 4.8), materials.inlaidFloorMarble);
  const vBackPos = new three.Vector3(0, 2.1, 4.2).applyMatrix4(doorFrameMat);
  const vFloorPos = new three.Vector3(0, 0.002, 2.2).applyMatrix4(doorFrameMat);
  vistaBack.position.copy(vBackPos);
  vistaBack.rotation.y = door.rotY + Math.PI;
  vistaFloor.position.copy(vFloorPos);
  vistaFloor.rotation.x = -Math.PI * 0.5;
  hallVistaGroup.add(vistaBack, vistaFloor);
  hallVistaGroup.visible = false;
  group.add(hallVistaGroup);

  // 2. Spacious 6.0m x 5.8m Royal Study Room + Solid Thick Wall Colliders
  const studyMidZ = -studyDepth * 0.5;
  floorParts.push({
    geometry: new three.BoxGeometry(halfStudyW * 2 + 0.24, 0.08, studyDepth + 0.24),
    matrix: suiteOriginMat.clone().multiply(composeMat(0, -0.04, studyMidZ)),
  });
  // Persian rug positioned under the off-center reading desk alcove (`x = -0.95, z = -2.95`)
  rugParts.push({
    geometry: new three.BoxGeometry(3.35, 0.02, 3.35),
    matrix: suiteOriginMat.clone().multiply(composeMat(-0.95, 0.01, -2.95)),
  });
  ceilingParts.push(
    { geometry: new three.BoxGeometry(halfStudyW * 2 + 0.28, 0.16, studyDepth + 0.28), matrix: suiteOriginMat.clone().multiply(composeMat(0, studyH - 0.04, studyMidZ)) },
    { geometry: new three.BoxGeometry(halfStudyW * 2 - 0.2, 0.16, 0.24), matrix: suiteOriginMat.clone().multiply(composeMat(0, studyH - 0.18, -1.55)) },
    { geometry: new three.BoxGeometry(halfStudyW * 2 - 0.2, 0.16, 0.24), matrix: suiteOriginMat.clone().multiply(composeMat(0, studyH - 0.18, -3.15)) },
    { geometry: new three.BoxGeometry(halfStudyW * 2 - 0.2, 0.16, 0.24), matrix: suiteOriginMat.clone().multiply(composeMat(0, studyH - 0.18, -4.65)) }
  );

  // Perimeter Study Walls (Front wall w/ vestibule arch, solid West wall, solid North wall, East wall w/ offset French Door portal z: -4.20..-2.10)
  wallParts.push(
    // Front wall (`zLocal = 0`)
    { geometry: new three.BoxGeometry(1.9, studyH, 0.26), matrix: suiteOriginMat.clone().multiply(composeMat(-2.05, studyH * 0.5, 0)) },
    { geometry: new three.BoxGeometry(1.9, studyH, 0.26), matrix: suiteOriginMat.clone().multiply(composeMat(2.05, studyH * 0.5, 0)) },
    { geometry: new three.BoxGeometry(2.4, 1.24, 0.26), matrix: suiteOriginMat.clone().multiply(composeMat(0, 3.48, 0)) },
    // Solid West Wall (`xLocal = -3.0`)
    { geometry: new three.BoxGeometry(0.26, studyH, studyDepth + 0.2), matrix: suiteOriginMat.clone().multiply(composeMat(-halfStudyW, studyH * 0.5, studyMidZ)) },
    // Solid North Rear Wall (`zLocal = -5.80`)
    { geometry: new three.BoxGeometry(halfStudyW * 2 + 0.24, studyH, 0.26), matrix: suiteOriginMat.clone().multiply(composeMat(0, studyH * 0.5, -studyDepth)) },
    // Offset East Wall (`xLocal = +3.0`) framing arched French doors (`zLocal: -4.20 .. -2.10`, height `3.0m`)
    { geometry: new three.BoxGeometry(0.26, studyH, 2.15), matrix: suiteOriginMat.clone().multiply(composeMat(halfStudyW, studyH * 0.5, -1.02)) },
    { geometry: new three.BoxGeometry(0.26, studyH, 1.65), matrix: suiteOriginMat.clone().multiply(composeMat(halfStudyW, studyH * 0.5, -5.02)) },
    { geometry: new three.BoxGeometry(0.26, 1.12, 2.2), matrix: suiteOriginMat.clone().multiply(composeMat(halfStudyW, 3.54, frenchDoorCenterZ)) }
  );

  // Thick 0.45m Solid Perimeter Wall Obstacle Colliders (guarantees zero wall clipping in manual OR Tap-to-Walk!)
  obstacleParts.push(
    { geometry: new three.BoxGeometry(1.9, studyH, 0.48), matrix: suiteOriginMat.clone().multiply(composeMat(-2.05, studyH * 0.5, 0.08)) },
    { geometry: new three.BoxGeometry(1.9, studyH, 0.48), matrix: suiteOriginMat.clone().multiply(composeMat(2.05, studyH * 0.5, 0.08)) },
    { geometry: new three.BoxGeometry(0.48, studyH, studyDepth + 0.4), matrix: suiteOriginMat.clone().multiply(composeMat(-halfStudyW - 0.12, studyH * 0.5, studyMidZ)) },
    { geometry: new three.BoxGeometry(halfStudyW * 2 + 0.5, studyH, 0.48), matrix: suiteOriginMat.clone().multiply(composeMat(0, studyH * 0.5, -studyDepth - 0.12)) },
    { geometry: new three.BoxGeometry(0.48, studyH, 2.2), matrix: suiteOriginMat.clone().multiply(composeMat(halfStudyW + 0.1, studyH * 0.5, -1.02)) },
    { geometry: new three.BoxGeometry(0.48, studyH, 1.7), matrix: suiteOriginMat.clone().multiply(composeMat(halfStudyW + 0.1, studyH * 0.5, -5.02)) }
  );

  // Rich Walnut Wainscoting & Golden Picture-Rail Trim around all 4 Study Walls
  wainscotParts.push(
    { geometry: new three.BoxGeometry(0.06, 1.24, studyDepth - 0.2), matrix: suiteOriginMat.clone().multiply(composeMat(-halfStudyW + 0.13, 0.62, studyMidZ)) },
    { geometry: new three.BoxGeometry(halfStudyW * 2 - 0.2, 1.24, 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(0, 0.62, -studyDepth + 0.13)) },
    { geometry: new three.BoxGeometry(0.06, 1.24, 1.95), matrix: suiteOriginMat.clone().multiply(composeMat(halfStudyW - 0.13, 0.62, -1.05)) },
    { geometry: new three.BoxGeometry(0.06, 1.24, 1.45), matrix: suiteOriginMat.clone().multiply(composeMat(halfStudyW - 0.13, 0.62, -5.02)) }
  );
  moldingParts.push(
    { geometry: new three.BoxGeometry(0.08, 0.08, studyDepth - 0.16), matrix: suiteOriginMat.clone().multiply(composeMat(-halfStudyW + 0.14, 1.26, studyMidZ)) },
    { geometry: new three.BoxGeometry(halfStudyW * 2 - 0.16, 0.08, 0.08), matrix: suiteOriginMat.clone().multiply(composeMat(0, 1.26, -studyDepth + 0.14)) }
  );
  goldTrimParts.push(
    { geometry: new three.BoxGeometry(0.05, 0.04, studyDepth - 0.2), matrix: suiteOriginMat.clone().multiply(composeMat(-halfStudyW + 0.15, 3.82, studyMidZ)) },
    { geometry: new three.BoxGeometry(halfStudyW * 2 - 0.2, 0.04, 0.05), matrix: suiteOriginMat.clone().multiply(composeMat(0, 3.82, -studyDepth + 0.15)) },
    { geometry: new three.BoxGeometry(0.05, 0.04, studyDepth - 0.2), matrix: suiteOriginMat.clone().multiply(composeMat(halfStudyW - 0.15, 3.82, studyMidZ)) }
  );

  // 3. Offset Reading Alcove: Velvet Armchair, Walnut Star-Atlas Cabinet & Brass Armillary Sphere (`x < -1.8`)
  const chairMat = suiteOriginMat.clone().multiply(composeMat(-2.05, 0, -3.28, 0.34));
  walnutParts.push(
    { geometry: new three.BoxGeometry(0.78, 0.12, 0.74), matrix: chairMat.clone().multiply(composeMat(0, 0.36, 0)) },
    { geometry: new three.BoxGeometry(0.08, 0.32, 0.08), matrix: chairMat.clone().multiply(composeMat(-0.33, 0.16, -0.29)) },
    { geometry: new three.BoxGeometry(0.08, 0.32, 0.08), matrix: chairMat.clone().multiply(composeMat(0.33, 0.16, -0.29)) },
    { geometry: new three.BoxGeometry(0.08, 0.32, 0.08), matrix: chairMat.clone().multiply(composeMat(-0.33, 0.16, 0.29)) },
    { geometry: new three.BoxGeometry(0.08, 0.32, 0.08), matrix: chairMat.clone().multiply(composeMat(0.33, 0.16, 0.29)) }
  );
  velvetSapphireParts.push(
    { geometry: new three.BoxGeometry(0.68, 0.16, 0.66), matrix: chairMat.clone().multiply(composeMat(0, 0.48, 0.03)) },
    { geometry: new three.BoxGeometry(0.68, 0.56, 0.16), matrix: chairMat.clone().multiply(composeMat(0, 0.76, -0.28)) },
    { geometry: new three.BoxGeometry(0.14, 0.30, 0.64), matrix: chairMat.clone().multiply(composeMat(-0.34, 0.62, 0)) },
    { geometry: new three.BoxGeometry(0.14, 0.30, 0.64), matrix: chairMat.clone().multiply(composeMat(0.34, 0.62, 0)) }
  );

  // Corner Walnut Bookshelf + Armillary Sphere against North-West alcove wall (`x: -2.42, z: -5.32`)
  walnutParts.push(
    { geometry: new three.BoxGeometry(1.05, 1.32, 0.44), matrix: suiteOriginMat.clone().multiply(composeMat(-2.32, 0.66, -5.38)) }
  );
  velvetEmeraldParts.push({ geometry: new three.BoxGeometry(0.28, 0.06, 0.22), matrix: suiteOriginMat.clone().multiply(composeMat(-2.45, 1.35, -5.36, 0.14)) });
  velvetRoseParts.push({ geometry: new three.BoxGeometry(0.26, 0.055, 0.2), matrix: suiteOriginMat.clone().multiply(composeMat(-2.44, 1.41, -5.35, -0.1)) });
  brassParts.push(
    { geometry: new three.CylinderGeometry(0.11, 0.14, 0.06, 16), matrix: suiteOriginMat.clone().multiply(composeMat(-2.06, 1.35, -5.36)) },
    { geometry: new three.CylinderGeometry(0.02, 0.025, 0.16, 8), matrix: suiteOriginMat.clone().multiply(composeMat(-2.06, 1.44, -5.36)) },
    { geometry: new three.TorusGeometry(0.17, 0.015, 8, 22), matrix: suiteOriginMat.clone().multiply(composeMat(-2.06, 1.62, -5.36, 0.4, 0.3)) },
    { geometry: new three.TorusGeometry(0.15, 0.014, 8, 22), matrix: suiteOriginMat.clone().multiply(composeMat(-2.06, 1.62, -5.36, -0.6, 0.8)) },
    { geometry: new three.SphereGeometry(0.038, 12, 10), matrix: suiteOriginMat.clone().multiply(composeMat(-2.06, 1.62, -5.36)) }
  );
  obstacleParts.push({
    geometry: new three.BoxGeometry(1.25, 1.6, 0.65),
    matrix: suiteOriginMat.clone().multiply(composeMat(-2.32, 0.8, -5.38)),
  });

  // Framed 23 Jan 2006 Celestial Star Chart (`zLocal = -5.66` on North Study wall)
  const skyChartTex = buildSkyChartTexture(three);
  const skyChartGeo = new three.PlaneGeometry(1.18, 1.18);
  const skyChartMat = new three.MeshStandardMaterial({
    map: skyChartTex ?? undefined,
    roughness: 0.4,
    metalness: 0.05,
  });
  const skyChartMesh = new three.Mesh(skyChartGeo, skyChartMat);
  vTmp.set(-0.2, 2.02, -5.66).applyMatrix4(suiteOriginMat);
  skyChartMesh.position.copy(vTmp);
  skyChartMesh.rotation.y = door.rotY;
  group.add(skyChartMesh);
  trackedGeos.push(skyChartGeo);
  goldTrimParts.push(
    { geometry: new three.BoxGeometry(1.30, 0.06, 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(-0.2, 2.64, -5.66)) },
    { geometry: new three.BoxGeometry(1.30, 0.06, 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(-0.2, 1.40, -5.66)) },
    { geometry: new three.BoxGeometry(0.06, 1.24, 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(-0.82, 2.02, -5.66)) },
    { geometry: new three.BoxGeometry(0.06, 1.24, 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(0.42, 2.02, -5.66)) }
  );

  // 4. Off-Center Angled Carved Walnut & Marble Study Desk (`xLocal: -1.15, zLocal: -2.90, rotY: +0.28`)
  // Leaves >= 2.2m open walkway across xLocal +0.05..+2.85 directly to right-side French balcony doors!
  const deskOriginMat = suiteOriginMat.clone().multiply(composeMat(-1.15, 0, -2.90, 0.28));
  walnutParts.push(
    { geometry: new three.BoxGeometry(1.48, 0.08, 0.86), matrix: deskOriginMat.clone().multiply(composeMat(0, 0.75, 0)) },
    { geometry: new three.BoxGeometry(0.09, 0.72, 0.09), matrix: deskOriginMat.clone().multiply(composeMat(-0.62, 0.36, -0.32)) },
    { geometry: new three.BoxGeometry(0.09, 0.72, 0.09), matrix: deskOriginMat.clone().multiply(composeMat(0.62, 0.36, -0.32)) },
    { geometry: new three.BoxGeometry(0.09, 0.72, 0.09), matrix: deskOriginMat.clone().multiply(composeMat(-0.62, 0.36, 0.32)) },
    { geometry: new three.BoxGeometry(0.09, 0.72, 0.09), matrix: deskOriginMat.clone().multiply(composeMat(0.62, 0.36, 0.32)) },
    { geometry: new three.BoxGeometry(1.26, 0.05, 0.05), matrix: deskOriginMat.clone().multiply(composeMat(0, 0.20, -0.30)) }
  );
  carraraParts.push({
    geometry: new three.BoxGeometry(1.36, 0.02, 0.74),
    matrix: deskOriginMat.clone().multiply(composeMat(0, 0.79, 0)),
  });
  // Antique Brass Inkwell & Golden Quill Pen beside wish parchment on the desk
  brassParts.push(
    { geometry: new three.CylinderGeometry(0.036, 0.045, 0.06, 12), matrix: deskOriginMat.clone().multiply(composeMat(0.50, 0.825, 0.08)) },
    { geometry: new three.CylinderGeometry(0.004, 0.002, 0.19, 6), matrix: deskOriginMat.clone().multiply(composeMat(0.515, 0.91, 0.07, 0.22, 0, -0.26)) }
  );
  obstacleParts.push({
    geometry: new three.BoxGeometry(1.62, 1.4, 1.02),
    matrix: deskOriginMat.clone().multiply(composeMat(0, 0.7, 0)),
  });

  // 5. Authentic Multi-Part Vintage 3D Brass & Glass "Kandeel" (`LatheGeometry` + 8-rib Arched Filigree + Candle Flame)
  const kandeelGroup = new three.Group();
  const kandeelWorldPos = new three.Vector3(-0.32, 0.80, -0.10).applyMatrix4(deskOriginMat);
  kandeelGroup.position.copy(kandeelWorldPos);

  const kandeelBrassParts: MergeGeometryPart[] = [];
  // Stepped turned LatheGeometry pedestal base
  const latheBasePts = [
    new three.Vector2(0.001, 0.0),
    new three.Vector2(0.095, 0.0),
    new three.Vector2(0.098, 0.014),
    new three.Vector2(0.082, 0.026),
    new three.Vector2(0.062, 0.038),
    new three.Vector2(0.088, 0.052),
    new three.Vector2(0.084, 0.060),
    new three.Vector2(0.001, 0.060),
  ];
  kandeelBrassParts.push({ geometry: new three.LatheGeometry(latheBasePts, 8), matrix: new three.Matrix4() });

  // Perforated scalloped crown dome + chimney vent + finial spire (LatheGeometry)
  const latheCrownPts = [
    new three.Vector2(0.086, 0.255),
    new three.Vector2(0.096, 0.266),
    new three.Vector2(0.084, 0.285),
    new three.Vector2(0.066, 0.312),
    new three.Vector2(0.038, 0.340),
    new three.Vector2(0.044, 0.354),
    new three.Vector2(0.016, 0.368),
    new three.Vector2(0.022, 0.384),
    new three.Vector2(0.005, 0.402),
    new three.Vector2(0.001, 0.410),
  ];
  kandeelBrassParts.push({ geometry: new three.LatheGeometry(latheCrownPts, 8), matrix: new three.Matrix4() });

  // 8 slender arched octagonal corner ribs + scalloped filigree rings + hinged top carrying ring
  for (let i = 0; i < 8; i += 1) {
    const ang = (i / 8) * Math.PI * 2;
    const rxRib = Math.cos(ang) * 0.084;
    const rzRib = Math.sin(ang) * 0.084;
    kandeelBrassParts.push({
      geometry: new three.CylinderGeometry(0.0045, 0.0055, 0.205, 6),
      matrix: composeMat(rxRib, 0.160, rzRib),
    });
    kandeelBrassParts.push({
      geometry: new three.SphereGeometry(0.0085, 6, 6),
      matrix: composeMat(rxRib, 0.264, rzRib),
    });
    // Chimney gallery vent pillars
    const vx = Math.cos(ang) * 0.041;
    const vz = Math.sin(ang) * 0.041;
    kandeelBrassParts.push({
      geometry: new three.CylinderGeometry(0.003, 0.003, 0.024, 5),
      matrix: composeMat(vx, 0.348, vz),
    });
  }
  kandeelBrassParts.push(
    { geometry: new three.TorusGeometry(0.084, 0.0045, 6, 8), matrix: composeMat(0, 0.155, 0, 0, Math.PI * 0.5) },
    { geometry: new three.TorusGeometry(0.085, 0.005, 6, 8), matrix: composeMat(0, 0.252, 0, 0, Math.PI * 0.5) },
    { geometry: new three.TorusGeometry(0.026, 0.0045, 8, 18), matrix: composeMat(0, 0.432, 0) }
  );

  const kandeelBrassMesh = new three.Mesh(mergeStaticGeometries(three, kandeelBrassParts), materials.mirrorGoldBrass);

  // Beveled octagonal amber glass lantern panes (`MeshPhysicalMaterial` with gentle transmission & warm response)
  const kandeelGlassGeo = new three.CylinderGeometry(0.079, 0.077, 0.194, 8, 1, true);
  const kandeelGlassMat = new three.MeshPhysicalMaterial({
    color: 0xffdea0,
    emissive: 0xff9a28,
    emissiveIntensity: 0.02,
    transparent: true,
    opacity: 0.42,
    roughness: 0.14,
    metalness: 0.05,
    transmission: 0.38,
    side: three.DoubleSide,
    depthWrite: false,
  });
  const kandeelGlassMesh = new three.Mesh(kandeelGlassGeo, kandeelGlassMat);
  kandeelGlassMesh.position.y = 0.158;

  // Interior sculpted wax pillar candle + cotton wick + 2-layer flickering golden flame
  const candleGeo = new three.CylinderGeometry(0.026, 0.028, 0.092, 14);
  const candleMat = new three.MeshStandardMaterial({ color: 0xf7eed9, roughness: 0.85 });
  const candleMesh = new three.Mesh(candleGeo, candleMat);
  candleMesh.position.y = 0.106;

  const wickGeo = new three.CylinderGeometry(0.0018, 0.0022, 0.016, 6);
  const wickMat = new three.MeshBasicMaterial({ color: 0x1e1814 });
  const wickMesh = new three.Mesh(wickGeo, wickMat);
  wickMesh.position.y = 0.158;

  const flameGeo = new three.ConeGeometry(0.017, 0.052, 10);
  const flameMat = new three.MeshBasicMaterial({ color: 0xffa62b });
  const flameMesh = new three.Mesh(flameGeo, flameMat);
  flameMesh.position.y = 0.184;
  flameMesh.visible = false;

  const innerFlameGeo = new three.ConeGeometry(0.009, 0.030, 8);
  const innerFlameMat = new three.MeshBasicMaterial({ color: 0xfff6c2 });
  const innerFlameMesh = new three.Mesh(innerFlameGeo, innerFlameMat);
  innerFlameMesh.position.y = 0.178;
  innerFlameMesh.visible = false;

  kandeelGroup.add(kandeelBrassMesh, kandeelGlassMesh, candleMesh, wickMesh, flameMesh, innerFlameMesh);
  group.add(kandeelGroup);
  trackedGeos.push(kandeelBrassMesh.geometry, kandeelGlassGeo, candleGeo, wickGeo, flameGeo, innerFlameGeo);

  // 6. Interactive Blank Vintage Parchment Sheet on Desk + True Cylindrical 3D Sealed Scroll + Stardust Trail
  let deskParchmentTex = buildParchmentSheetTexture(three);
  const deskParchmentGeo = new three.PlaneGeometry(0.32, 0.40);
  const deskParchmentMat = new three.MeshStandardMaterial({
    map: deskParchmentTex ?? undefined,
    color: 0xf8ecd2,
    roughness: 0.84,
    metalness: 0.02,
  });
  const deskParchmentMesh = new three.Mesh(deskParchmentGeo, deskParchmentMat);
  const deskLetterWorldPos = new three.Vector3(0.20, 0.806, 0.06).applyMatrix4(deskOriginMat);
  deskParchmentMesh.position.copy(deskLetterWorldPos);
  deskParchmentMesh.rotation.set(-Math.PI * 0.5, door.rotY + 0.34, 0);
  group.add(deskParchmentMesh);
  trackedGeos.push(deskParchmentGeo);

  // Cylindrical 3D Parchment Scroll with Crimson-and-Gold Silk Ribbon, Bow Loops & Wax Seal
  const sealedScrollGroup = new three.Group();
  const scrollBodyGeo = new three.CylinderGeometry(0.030, 0.030, 0.28, 18);
  scrollBodyGeo.rotateZ(Math.PI * 0.5);
  const scrollCoreGeo = new three.CylinderGeometry(0.020, 0.020, 0.285, 14);
  scrollCoreGeo.rotateZ(Math.PI * 0.5);
  const packetMat = new three.MeshStandardMaterial({
    color: 0xf4e3be,
    emissive: 0xffd584,
    emissiveIntensity: 0.32,
    roughness: 0.72,
  });
  const scrollHollowMat = new three.MeshStandardMaterial({ color: 0xb78b56, roughness: 0.85 });
  const ribbonMat = new three.MeshStandardMaterial({
    color: 0xa8162a,
    emissive: 0x3b040c,
    emissiveIntensity: 0.25,
    roughness: 0.32,
    metalness: 0.22,
  });
  const waxMat = new three.MeshStandardMaterial({
    color: 0xc41c34,
    emissive: 0x5c0814,
    emissiveIntensity: 0.38,
    roughness: 0.26,
  });
  const goldWaistGeo = new three.CylinderGeometry(0.0332, 0.0332, 0.044, 18);
  goldWaistGeo.rotateZ(Math.PI * 0.5);
  const ribbonWaistGeo = new three.CylinderGeometry(0.0342, 0.0342, 0.030, 18);
  ribbonWaistGeo.rotateZ(Math.PI * 0.5);
  const bowLoopGeo = new three.TorusGeometry(0.020, 0.0055, 6, 14);
  const waxSealGeo = new three.CylinderGeometry(0.017, 0.019, 0.010, 16);
  const waxSealMesh = new three.Mesh(waxSealGeo, waxMat);
  waxSealMesh.position.set(0, 0.034, 0.006);
  waxSealMesh.rotation.x = 0.2;
  const bowLeft = new three.Mesh(bowLoopGeo, ribbonMat);
  bowLeft.position.set(-0.020, 0.040, 0);
  bowLeft.rotation.set(0.3, 0.4, 0.45);
  const bowRight = new three.Mesh(bowLoopGeo, ribbonMat);
  bowRight.position.set(0.020, 0.040, 0);
  bowRight.rotation.set(0.3, -0.4, -0.45);
  sealedScrollGroup.add(
    new three.Mesh(scrollBodyGeo, packetMat),
    new three.Mesh(scrollCoreGeo, scrollHollowMat),
    new three.Mesh(goldWaistGeo, materials.mirrorGoldBrass),
    new three.Mesh(ribbonWaistGeo, ribbonMat),
    bowLeft,
    bowRight,
    waxSealMesh
  );
  sealedScrollGroup.visible = false;
  group.add(sealedScrollGroup);
  trackedGeos.push(scrollBodyGeo, scrollCoreGeo, goldWaistGeo, ribbonWaistGeo, bowLoopGeo, waxSealGeo);

  // Golden stardust particle trail accompanying the departing wish scroll
  const trailCount = 36;
  const trailPositions = new Float32Array(trailCount * 3);
  const trailGeo = new three.BufferGeometry();
  trailGeo.setAttribute('position', new three.BufferAttribute(trailPositions, 3));
  const trailMat = new three.PointsMaterial({
    color: 0xffdf88,
    size: 0.065,
    transparent: true,
    opacity: 0.0,
    blending: three.AdditiveBlending,
    depthWrite: false,
  });
  const scrollTrailPoints = new three.Points(trailGeo, trailMat);
  scrollTrailPoints.visible = false;
  scrollTrailPoints.frustumCulled = false;
  group.add(scrollTrailPoints);
  trackedGeos.push(trailGeo);

  // 7. Offset Right-Side Outward-Opening Arched Double Glass French Doors (`xLocal = +3.0, zLocal = -3.15`, facing +X)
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
    opacity: 0.14,
    roughness: 0.06,
    metalness: 0.12,
    depthWrite: false,
    side: three.DoubleSide,
  });

  // Base facing along +X corresponds to `door.rotY - Math.PI * 0.5`
  const eastDoorBaseYaw = door.rotY - Math.PI * 0.5;
  const leftFrenchDoorPivot = new three.Group();
  vTmp.set(halfStudyW, 0, frenchDoorCenterZ - fDoorW).applyMatrix4(suiteOriginMat);
  leftFrenchDoorPivot.position.copy(vTmp);
  leftFrenchDoorPivot.rotation.y = eastDoorBaseYaw;
  const leftGlassPane = new three.Mesh(frenchGlassGeo, frenchGlassMat);
  leftGlassPane.position.set(fDoorW * 0.5, fDoorH * 0.5, 0);
  leftFrenchDoorPivot.add(new three.Mesh(leftFrenchGeo, materials.carvedWalnut), leftGlassPane);

  const rightFrenchDoorPivot = new three.Group();
  vTmp.set(halfStudyW, 0, frenchDoorCenterZ + fDoorW).applyMatrix4(suiteOriginMat);
  rightFrenchDoorPivot.position.copy(vTmp);
  rightFrenchDoorPivot.rotation.y = eastDoorBaseYaw;
  const rightFrenchLeafMesh = new three.Mesh(leftFrenchGeo, materials.carvedWalnut);
  rightFrenchLeafMesh.scale.x = -1;
  const rightGlassPane = new three.Mesh(frenchGlassGeo, frenchGlassMat);
  rightGlassPane.position.set(-fDoorW * 0.5, fDoorH * 0.5, 0);
  rightFrenchDoorPivot.add(rightFrenchLeafMesh, rightGlassPane);

  const fHandleGeo = new three.SphereGeometry(0.036, 10, 8);
  const lh = new three.Mesh(fHandleGeo, materials.mirrorGoldBrass);
  lh.position.set(fDoorW - 0.1, 1.05, 0.05);
  const rh = new three.Mesh(fHandleGeo, materials.mirrorGoldBrass);
  rh.position.set(-fDoorW + 0.1, 1.05, 0.05);
  leftFrenchDoorPivot.add(lh);
  rightFrenchDoorPivot.add(rh);
  group.add(leftFrenchDoorPivot, rightFrenchDoorPivot);
  trackedGeos.push(leftFrenchGeo, frenchGlassGeo, fHandleGeo);

  // Balcony French-door solid blocker (disabled once French doors swing open!)
  const balconyDoorBlockerGeo = new three.BoxGeometry(0.32, 3.0, 2.3);
  const balconyDoorBlockerMat = new three.MeshBasicMaterial();
  const balconyDoorBlockerMesh = new three.Mesh(balconyDoorBlockerGeo, balconyDoorBlockerMat);
  vTmp.set(halfStudyW, 1.5, frenchDoorCenterZ).applyMatrix4(suiteOriginMat);
  balconyDoorBlockerMesh.position.copy(vTmp);
  balconyDoorBlockerMesh.visible = false;
  balconyDoorBlockerMesh.updateMatrixWorld(true);
  trackedGeos.push(balconyDoorBlockerGeo);

  // 8. Upper-Right Stargazing Balcony Floor & Carved White Marble + Brass Balustrades
  // (`xLocal: +3.0..+7.35, zLocal: -5.80..-0.75`, overlooking the North-East Moon & 23 Jan 2006 Orion sky!)
  carraraParts.push(
    { geometry: new three.BoxGeometry(balconyWidth + 0.16, 0.14, balconyDepth + 0.14), matrix: suiteOriginMat.clone().multiply(composeMat(balconyMidX, -0.07, balconyMidZ)) },
    // North parapet (`zLocal = balconyMinZ + 0.12`)
    { geometry: new three.BoxGeometry(balconyWidth + 0.12, 0.16, 0.26), matrix: suiteOriginMat.clone().multiply(composeMat(balconyMidX, 0.08, balconyMinZ + 0.12)) },
    { geometry: new three.BoxGeometry(balconyWidth + 0.16, 0.09, 0.30), matrix: suiteOriginMat.clone().multiply(composeMat(balconyMidX, 0.98, balconyMinZ + 0.12)) },
    // South parapet (`zLocal = balconyMaxZ - 0.12`)
    { geometry: new three.BoxGeometry(balconyWidth + 0.12, 0.16, 0.26), matrix: suiteOriginMat.clone().multiply(composeMat(balconyMidX, 0.08, balconyMaxZ - 0.12)) },
    { geometry: new three.BoxGeometry(balconyWidth + 0.16, 0.09, 0.30), matrix: suiteOriginMat.clone().multiply(composeMat(balconyMidX, 0.98, balconyMaxZ - 0.12)) },
    // East outer parapet (`xLocal = balconyMaxX - 0.12`)
    { geometry: new three.BoxGeometry(0.26, 0.16, balconyDepth + 0.12), matrix: suiteOriginMat.clone().multiply(composeMat(balconyMaxX - 0.12, 0.08, balconyMidZ)) },
    { geometry: new three.BoxGeometry(0.30, 0.09, balconyDepth + 0.16), matrix: suiteOriginMat.clone().multiply(composeMat(balconyMaxX - 0.12, 0.98, balconyMidZ)) }
  );
  for (let bx = balconyMinX + 0.35; bx <= balconyMaxX - 0.25; bx += 0.44) {
    carraraParts.push(
      { geometry: new three.CylinderGeometry(0.052, 0.068, 0.80, 10), matrix: suiteOriginMat.clone().multiply(composeMat(bx, 0.56, balconyMinZ + 0.12)) },
      { geometry: new three.CylinderGeometry(0.052, 0.068, 0.80, 10), matrix: suiteOriginMat.clone().multiply(composeMat(bx, 0.56, balconyMaxZ - 0.12)) }
    );
  }
  for (let bz = balconyMinZ + 0.42; bz <= balconyMaxZ - 0.42; bz += 0.46) {
    carraraParts.push({
      geometry: new three.CylinderGeometry(0.052, 0.068, 0.80, 10),
      matrix: suiteOriginMat.clone().multiply(composeMat(balconyMaxX - 0.12, 0.56, bz)),
    });
  }
  goldTrimParts.push(
    { geometry: new three.BoxGeometry(balconyWidth + 0.12, 0.035, 0.08), matrix: suiteOriginMat.clone().multiply(composeMat(balconyMidX, 1.04, balconyMinZ + 0.12)) },
    { geometry: new three.BoxGeometry(balconyWidth + 0.12, 0.035, 0.08), matrix: suiteOriginMat.clone().multiply(composeMat(balconyMidX, 1.04, balconyMaxZ - 0.12)) },
    { geometry: new three.BoxGeometry(0.08, 0.035, balconyDepth + 0.12), matrix: suiteOriginMat.clone().multiply(composeMat(balconyMaxX - 0.12, 1.04, balconyMidZ)) }
  );
  // Solid Balcony Parapet Colliders
  obstacleParts.push(
    { geometry: new three.BoxGeometry(balconyWidth + 0.4, 2.2, 0.48), matrix: suiteOriginMat.clone().multiply(composeMat(balconyMidX, 1.1, balconyMinZ - 0.06)) },
    { geometry: new three.BoxGeometry(balconyWidth + 0.4, 2.2, 0.48), matrix: suiteOriginMat.clone().multiply(composeMat(balconyMidX, 1.1, balconyMaxZ + 0.06)) },
    { geometry: new three.BoxGeometry(0.48, 2.2, balconyDepth + 0.4), matrix: suiteOriginMat.clone().multiply(composeMat(balconyMaxX + 0.06, 1.1, balconyMidZ)) }
  );

  // 9. Multi-Part 3D Brass & Mahogany Refractor Telescope on Upper-Right Balcony (`+5.35, 0, -4.20`, angled North-East `-0.18 rad`)
  const scopeLocalX = 5.35;
  const scopeLocalZ = -4.20;
  const scopeYaw = -0.18;
  const scopeOrigin = suiteOriginMat.clone().multiply(composeMat(scopeLocalX, 0, scopeLocalZ, scopeYaw));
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
    { geometry: new three.CylinderGeometry(0.065, 0.052, 0.52, 16), matrix: scopeOrigin.clone().multiply(composeMat(0, 1.48, -0.34, 0, Math.PI * 0.5 - 0.36, 0)) },
    { geometry: new three.CylinderGeometry(0.048, 0.028, 0.32, 14), matrix: scopeOrigin.clone().multiply(composeMat(0, 1.31, 0.18, 0, Math.PI * 0.5 - 0.36, 0)) },
    { geometry: new three.TorusGeometry(0.068, 0.008, 8, 20), matrix: scopeOrigin.clone().multiply(composeMat(0, 1.56, -0.56, 0, -0.36, 0)) },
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

  // Walkable Floor Colliders (`y = 0.0` level with door.yBase)
  walkableParts.push(
    { geometry: new three.BoxGeometry(2.4, 0.14, foyerDepth + 0.5), matrix: suiteOriginMat.clone().multiply(composeMat(0, -0.07, foyerHalfLen)) },
    { geometry: new three.BoxGeometry(halfStudyW * 2 - 0.12, 0.14, studyDepth + 0.12), matrix: suiteOriginMat.clone().multiply(composeMat(0, -0.07, studyMidZ)) },
    { geometry: new three.BoxGeometry(balconyWidth + 0.2, 0.14, balconyDepth - 0.1), matrix: suiteOriginMat.clone().multiply(composeMat(balconyMidX, -0.07, balconyMidZ)) }
  );

  // Merge room geometry cleanly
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

  const colliderDummyMat = new three.MeshBasicMaterial();
  const walkableMesh = new three.Mesh(mergeStaticGeometries(three, walkableParts), colliderDummyMat);
  walkableMesh.position.y = floorOffsetY;
  walkableMesh.updateMatrixWorld(true);
  const obstacleMesh = new three.Mesh(mergeStaticGeometries(three, obstacleParts), colliderDummyMat);
  obstacleMesh.position.y = floorOffsetY;
  obstacleMesh.updateMatrixWorld(true);

  // 10. Interactive Tap Hitboxes + Room Exit Door Hitbox
  const tapBoxGeo = new three.BoxGeometry(1, 1, 1);
  const wallTapHitMat = new three.MeshBasicMaterial({ visible: false });
  const hitMeshByKind = new Map<string, THREE.Mesh>();
  const pushInteractHitbox = (
    targetId: string,
    titleUrdu: string,
    worldCenterPos: THREE.Vector3,
    size: readonly [number, number, number],
    standLocal: readonly [number, number, number],
    lookYaw: number,
    lookPitch: number,
    interactKind: 'lantern' | 'letter' | 'balcony-door' | 'telescope'
  ): THREE.Mesh => {
    const hit = new three.Mesh(tapBoxGeo, wallTapHitMat);
    const standPos = new three.Vector3(standLocal[0], 0, standLocal[2]).applyMatrix4(suiteOriginMat);
    hit.position.set(worldCenterPos.x, worldCenterPos.y + floorOffsetY, worldCenterPos.z);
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
      targetPos: [worldCenterPos.x, worldCenterPos.y + floorOffsetY, worldCenterPos.z],
      lookYawRad: lookYaw,
      lookPitchRad: lookPitch,
      roomFloorY: worldRoomFloorY + floorOffsetY,
    });
    return hit;
  };

  pushInteractHitbox(
    'room-act-3-lantern',
    'قدیم پیتل کی قندیل',
    new three.Vector3(kandeelWorldPos.x, kandeelWorldPos.y + 0.20, kandeelWorldPos.z),
    [0.54, 0.72, 0.54],
    [-0.08, 0, -2.18],
    0.72,
    -0.22,
    'lantern'
  );
  const letterHitMesh = pushInteractHitbox(
    'room-act-3-letter',
    'تمنا نامہ (پُرانا کاغذ)',
    new three.Vector3(deskLetterWorldPos.x, deskLetterWorldPos.y + 0.08, deskLetterWorldPos.z),
    [0.58, 0.36, 0.58],
    [0.18, 0, -2.35],
    0.68,
    -0.28,
    'letter'
  );
  pushInteractHitbox(
    'room-act-3-balcony-door',
    'شیشے کا بالکونی دروازہ',
    new three.Vector3(halfStudyW, 1.5, frenchDoorCenterZ).applyMatrix4(suiteOriginMat),
    [0.42, 2.9, 2.2],
    [2.05, 0, frenchDoorCenterZ],
    -Math.PI * 0.5,
    0,
    'balcony-door'
  );
  pushInteractHitbox(
    'room-act-3-telescope',
    'آسمانی دوربین (ٹیلی اسکوپ)',
    new three.Vector3(scopeLocalX, 1.25, scopeLocalZ).applyMatrix4(suiteOriginMat),
    [1.25, 1.75, 1.35],
    [5.05, 0, -3.45],
    scopeYaw,
    0.28,
    'telescope'
  );

  // Inner mahogany entrance exit door tap hitbox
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

  // 11. Shader-Invariant 3-Light Rig (Readable Moonlit Dim Mood -> Warm Golden #ffb347 Kandeel Glow)
  const roomLightsGroup = new three.Group();
  roomLightsGroup.name = 'room-lights-ROOM_3';
  const roomFillHemi = new three.HemisphereLight(0x9bb7ec, 0x3b2c1d, 0.62);
  roomFillHemi.position.set(0, studyH + 1.2, 0);

  const roomLight = new three.PointLight(0xffb347, 0.34, 15.0, 2.0);
  roomLight.castShadow = false;
  roomLight.position.set(kandeelWorldPos.x, kandeelWorldPos.y + 0.38, kandeelWorldPos.z);

  const roomAccentLight = new three.PointLight(0xaac7ff, 1.25, 18.0, 2.0);
  roomAccentLight.castShadow = false;
  vTmp.set(halfStudyW + 1.8, 2.6, frenchDoorCenterZ).applyMatrix4(suiteOriginMat);
  roomAccentLight.position.copy(vTmp);

  roomLightsGroup.add(roomFillHemi, roomLight, roomAccentLight);
  group.add(roomLightsGroup);

  // 12. Shared Astronomical Pitch-Black Night Sky (`0x02040a`) Aligned to Exterior Moon
  const celestialSky = createCelestialSkyBundle(three, {
    radius: 82,
    skyHex: SHARED_MOON_SKY_CONFIG.skyDomeHex,
    moonAngularScale: 1.0,
    includeStarCatalog: true,
    includeUniqueStar: true,
    includeMeteors: true,
    includeInscription: true,
  });
  const skyOrigin = new three.Vector3(4.5, 0, -4.5).applyMatrix4(suiteOriginMat);
  celestialSky.group.position.copy(skyOrigin);
  group.add(celestialSky.group);

  // 13. Interactive State Machine (Kandeel -> Continuous Lift/Roll/Ribbon/Fly Letter -> Telescope 4.5s Gaze-Lock)
  let lanternLit = false;
  let lanternGlowAlpha = 0;
  let letterOpen = false;
  let letterSaved = false;
  let wishLetterSent = false;
  let wishText = '';
  let balconyDoorsOpen = false;
  let balconyDoorsAnim = 0;
  let letterPhase: StargazingLetterPhase = 'on_table';
  let letterPhaseElapsedSec = 0;
  let hoverAnchorInitialized = false;
  const hoverStartWorld = new three.Vector3();
  let scrollFlightCurve: THREE.CatmullRomCurve3 | null = null;
  let tableLetterScreenAnchor: ScreenAnchorPct | null = { xPct: 44, yPct: 62 };

  let onBalcony = false;
  let nearTelescope = false;
  let telescopeActive = false;
  let telescopeZoom = 2.0;
  let telescopeYawRad = 0.08;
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
  const trailTmp = new three.Vector3();
  let latestCamera: THREE.PerspectiveCamera | null = null;

  function updateTableLetterScreenProjection(): void {
    if (!latestCamera || wishLetterSent) return;
    starProjTmp.copy(deskLetterWorldPos).project(latestCamera);
    if (starProjTmp.z > -1 && starProjTmp.z < 1) {
      tableLetterScreenAnchor = {
        xPct: Number((((starProjTmp.x + 1) * 0.5) * 100).toFixed(2)),
        yPct: Number((((1 - starProjTmp.y) * 0.5) * 100).toFixed(2)),
      };
    }
  }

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
    innerFlameMesh.visible = true;
    if (newlyLit) {
      options?.onLanternLit?.();
    }
    return true;
  }

  function openWishLetter(): boolean {
    if (wishLetterSent) return false;
    updateTableLetterScreenProjection();
    deskParchmentMesh.visible = false;
    letterOpen = true;
    letterPhase = 'lifting';
    letterPhaseElapsedSec = 0;
    telescopeActive = false;
    return true;
  }

  function updateStargazingWishText(nextText: string): boolean {
    if (wishLetterSent) return false;
    wishText = nextText;
    return true;
  }

  function submitStargazingWishLetter(nextText: string): boolean {
    if (wishLetterSent) return false;
    wishText = nextText.trim().length > 0 ? nextText : wishText;
    refreshDeskParchment(wishText || '✦');

    // Permanent post-send lock: remove desk letter & disable table raycast permanently!
    wishLetterSent = true;
    letterSaved = true;
    deskParchmentMesh.visible = false;
    letterHitMesh.visible = false;
    letterHitMesh.position.y = -40;
    letterHitMesh.updateMatrixWorld(true);
    const hitIdx = wallTapHitMeshes.indexOf(letterHitMesh);
    if (hitIdx >= 0) {
      wallTapHitMeshes.splice(hitIdx, 1);
    }

    letterOpen = true;
    letterPhase = 'rolling';
    letterPhaseElapsedSec = 0;
    hoverAnchorInitialized = false;
    options?.onLetterSealed?.();
    return true;
  }

  function closeStargazingWishLetter(): boolean {
    if (wishLetterSent) return false;
    letterOpen = false;
    letterPhase = 'on_table';
    deskParchmentMesh.visible = true;
    return true;
  }

  function setTelescopeActive(active: boolean): boolean {
    if (active && !balconyDoorsOpen) return false;
    telescopeActive = active;
    if (active) {
      letterOpen = false;
      telescopeYawRad = 0.08;
      telescopePitchRad = 0.28;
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
      if (wishLetterSent) return false;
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

  function getWalkBounds(): RoomWalkBoundsSpec {
    const margin = 0.45;
    const doorLocalX = -lateralX;
    const boxes: RoomWalkBoundsSpec['boxes'] = balconyDoorsOpen
      ? [
          { minX: -halfStudyW + margin, maxX: halfStudyW - margin, minZ: -studyDepth + margin, maxZ: -margin },
          { minX: doorLocalX - 0.62, maxX: doorLocalX + 0.62, minZ: -margin - 0.15, maxZ: foyerDepth - 0.42 },
          { minX: doorLocalX - 0.62, maxX: doorLocalX + 0.62, minZ: foyerDepth - 0.45, maxZ: foyerDepth + 0.65, isThresholdFoyer: true },
          // Open French doorway bridge into Stargazing Balcony
          { minX: halfStudyW - margin - 0.1, maxX: balconyMinX + 0.55, minZ: frenchDoorCenterZ - 0.68, maxZ: frenchDoorCenterZ + 0.68 },
          // Open Marble Balcony Walkable Area
          { minX: balconyMinX + margin, maxX: balconyMaxX - margin, minZ: balconyMinZ + margin, maxZ: balconyMaxZ - margin },
        ]
      : [
          { minX: -halfStudyW + margin, maxX: halfStudyW - margin, minZ: -studyDepth + margin, maxZ: -margin },
          { minX: doorLocalX - 0.62, maxX: doorLocalX + 0.62, minZ: -margin - 0.15, maxZ: foyerDepth - 0.42 },
          { minX: doorLocalX - 0.62, maxX: doorLocalX + 0.62, minZ: foyerDepth - 0.45, maxZ: foyerDepth + 0.65, isThresholdFoyer: true },
        ];

    return {
      actId: door.actId,
      roomId: door.roomId,
      originX: suiteOriginMat.elements[12],
      originY: suiteOriginMat.elements[13],
      originZ: suiteOriginMat.elements[14],
      rotY: door.rotY,
      exitDoorLocalX: doorLocalX,
      exitDoorLocalZ: foyerDepth,
      boxes,
    };
  }

  function getTelescopeCameraPose() {
    if (!telescopeActive) return null;
    const eyeWorld = new three.Vector3(scopeLocalX, 1.62, scopeLocalZ - 0.72).applyMatrix4(suiteOriginMat);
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
      wishLetterSent,
      letterPhase,
      tableLetterScreenAnchor,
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

  function initScrollFlightPath(camWorld: THREE.Vector3, camForward: THREE.Vector3): void {
    hoverAnchorInitialized = true;
    hoverStartWorld.copy(camWorld).addScaledVector(camForward, 1.05);
    hoverStartWorld.y -= 0.08;

    const p1 = new three.Vector3(halfStudyW - 0.1, 1.82, frenchDoorCenterZ).applyMatrix4(suiteOriginMat);
    const p2 = new three.Vector3(balconyMidX, 2.35, frenchDoorCenterZ - 0.45).applyMatrix4(suiteOriginMat);
    celestialSky.getMoonDirection(moonDirTmp);
    const p3 = skyOrigin.clone().addScaledVector(moonDirTmp, 22);
    const p4 = skyOrigin.clone().addScaledVector(moonDirTmp, 48);
    scrollFlightCurve = new three.CatmullRomCurve3([hoverStartWorld.clone(), p1, p2, p3, p4]);
    for (let i = 0; i < trailCount; i += 1) {
      trailPositions[i * 3] = hoverStartWorld.x;
      trailPositions[i * 3 + 1] = hoverStartWorld.y;
      trailPositions[i * 3 + 2] = hoverStartWorld.z;
    }
    trailGeo.attributes.position!.needsUpdate = true;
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
    if (camera) {
      latestCamera = camera;
      updateTableLetterScreenProjection();
    }

    const localCam = camVecTmp.clone().applyMatrix4(invSuiteOriginMat);
    onBalcony = localCam.x >= balconyMinX - 0.15;
    const scopeStandWorld = new three.Vector3(scopeLocalX, 0, scopeLocalZ).applyMatrix4(suiteOriginMat);
    nearTelescope =
      balconyDoorsOpen &&
      Math.hypot(camX - scopeStandWorld.x, camZ - scopeStandWorld.z) <= 2.35;

    // 1. Animate Kandeel Warm Golden Candlelight & Dual-Layer Flicker
    const targetGlow = lanternLit ? 1.0 : 0.0;
    lanternGlowAlpha += (targetGlow - lanternGlowAlpha) * Math.min(1, dt * 4.2);
    const flicker = lanternLit ? 0.88 + 0.11 * Math.sin(elapsedSec * 14.3) + 0.06 * Math.cos(elapsedSec * 23.1) : 1.0;
    roomLight.intensity = 0.34 + lanternGlowAlpha * 42.0 * flicker;
    roomFillHemi.intensity = 0.62 + lanternGlowAlpha * 0.42;
    kandeelGlassMat.emissiveIntensity = 0.02 + lanternGlowAlpha * 1.95 * flicker;
    if (flameMesh.visible) {
      flameMesh.scale.set(0.9 + 0.14 * flicker, 0.85 + 0.22 * flicker, 0.9 + 0.14 * flicker);
      innerFlameMesh.scale.set(0.92 + 0.10 * flicker, 0.88 + 0.18 * flicker, 0.92 + 0.10 * flicker);
    }

    // 2. Continuous Wish Letter State Timeline (lifting -> editing -> rolling -> tying_ribbon -> door_opening -> flying -> sent)
    if (letterOpen && letterPhase === 'lifting') {
      letterPhaseElapsedSec += dt;
      if (letterPhaseElapsedSec >= 0.04) {
        letterPhase = 'editing';
        letterPhaseElapsedSec = 0;
      }
    } else if (wishLetterSent && letterPhase !== 'sent') {
      letterPhaseElapsedSec += dt;

      if (letterPhase === 'rolling' && letterPhaseElapsedSec >= 0.65) {
        letterPhase = 'tying_ribbon';
        letterPhaseElapsedSec = 0;
      } else if (letterPhase === 'tying_ribbon' && letterPhaseElapsedSec >= 0.45) {
        letterPhase = 'door_opening';
        letterPhaseElapsedSec = 0;
        balconyDoorsOpen = true;
        balconyDoorBlockerMesh.userData.obstacleDisabled = true;
        balconyDoorBlockerMesh.position.y = -40;
        balconyDoorBlockerMesh.updateMatrixWorld(true);
        const bDoorHit = hitMeshByKind.get('balcony-door');
        if (bDoorHit) {
          bDoorHit.position.y = -40;
          bDoorHit.updateMatrixWorld(true);
        }
        if (camera && !hoverAnchorInitialized) {
          camera.getWorldDirection(moonDirTmp);
          initScrollFlightPath(camVecTmp, moonDirTmp);
        }
        sealedScrollGroup.visible = true;
      } else if (letterPhase === 'door_opening') {
        if (!hoverAnchorInitialized && camera) {
          camera.getWorldDirection(moonDirTmp);
          initScrollFlightPath(camVecTmp, moonDirTmp);
        }
        sealedScrollGroup.visible = true;
        sealedScrollGroup.position.copy(hoverStartWorld);
        sealedScrollGroup.position.y += Math.sin(elapsedSec * 3.2) * 0.015;
        sealedScrollGroup.rotation.set(0.08, door.rotY + 0.18, 0.04);
        sealedScrollGroup.scale.setScalar(1.0);
        if (letterPhaseElapsedSec >= 0.25) {
          letterOpen = false;
        }
        if (letterPhaseElapsedSec >= 1.10) {
          letterPhase = 'flying';
          letterPhaseElapsedSec = 0;
          scrollTrailPoints.visible = true;
        }
      } else if (letterPhase === 'flying' && scrollFlightCurve) {
        const flyFrac = Math.min(1, letterPhaseElapsedSec / 2.8);
        const ease = flyFrac * flyFrac * (3 - 2 * flyFrac);
        scrollFlightCurve.getPointAt(ease, vTmp);
        sealedScrollGroup.position.copy(vTmp);
        sealedScrollGroup.rotation.set(-0.30 * ease, door.rotY + 0.18 + flyFrac * 1.4, Math.sin(flyFrac * 6) * 0.10);
        const fadeScale = Math.max(0.02, 1.0 - Math.max(0, (flyFrac - 0.65) / 0.35));
        sealedScrollGroup.scale.setScalar(fadeScale);

        // Update trailing golden stardust along the curved spline behind the scroll
        trailMat.opacity = Math.sin(Math.min(1, flyFrac) * Math.PI) * 0.88;
        for (let i = 0; i < trailCount; i += 1) {
          const backT = Math.max(0, ease - (i / trailCount) * 0.18);
          scrollFlightCurve.getPointAt(backT, trailTmp);
          const jitter = Math.sin(elapsedSec * 5.0 + i * 1.7) * 0.06;
          trailPositions[i * 3] = trailTmp.x + jitter;
          trailPositions[i * 3 + 1] = trailTmp.y + Math.cos(elapsedSec * 4.2 + i) * 0.04;
          trailPositions[i * 3 + 2] = trailTmp.z - jitter;
        }
        trailGeo.attributes.position!.needsUpdate = true;

        if (flyFrac >= 1) {
          letterPhase = 'sent';
          sealedScrollGroup.visible = false;
          scrollTrailPoints.visible = false;
        }
      }
    }

    // 3. Swing Outward Right-Side Arched Double Glass French Doors (~1.1s)
    const doorTarget = balconyDoorsOpen ? 1 : 0;
    balconyDoorsAnim += (doorTarget - balconyDoorsAnim) * Math.min(1, dt * 3.4);
    const swingRad = balconyDoorsAnim * 1.48;
    leftFrenchDoorPivot.rotation.y = eastDoorBaseYaw - swingRad;
    rightFrenchDoorPivot.rotation.y = eastDoorBaseYaw + swingRad;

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
          if (!starDescendSoundFired) {
            starDescendSoundFired = true;
            options?.onStarDescended?.();
          }
        }
      } else {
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
      starDescentProgress01 = Math.min(1, starDescentProgress01 + dt / STARGAZING_STAR_DESCENT_DURATION_SEC);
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
    getWalkBounds,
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
      if (!wishLetterSent) {
        letterOpen = false;
        letterPhase = 'on_table';
        deskParchmentMesh.visible = true;
      }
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
      kandeelGlassMat.dispose();
      candleMat.dispose();
      wickMat.dispose();
      flameMat.dispose();
      innerFlameMat.dispose();
      deskParchmentMat.dispose();
      deskParchmentTex?.dispose();
      skyChartMat.dispose();
      skyChartTex?.dispose();
      packetMat.dispose();
      scrollHollowMat.dispose();
      ribbonMat.dispose();
      waxMat.dispose();
      trailMat.dispose();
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
