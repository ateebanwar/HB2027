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
  grad.addColorStop(0, '#fcf3dc');
  grad.addColorStop(0.72, '#eed8af');
  grad.addColorStop(1, '#c8a36c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 640);

  for (let i = 0; i < 420; i += 1) {
    const px = ((i * 197 + 53) % 512);
    const py = ((i * 331 + 19) % 640);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(130, 86, 38, 0.06)' : 'rgba(255, 248, 226, 0.09)';
    ctx.fillRect(px, py, 2, 2);
  }

  ctx.strokeStyle = 'rgba(138, 92, 42, 0.38)';
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, 464, 592);
  ctx.strokeStyle = 'rgba(166, 118, 58, 0.20)';
  ctx.lineWidth = 1.4;
  ctx.strokeRect(32, 32, 448, 576);
  ctx.strokeStyle = 'rgba(155, 112, 58, 0.16)';
  ctx.lineWidth = 1.2;
  for (let y = 136; y < 564; y += 44) {
    ctx.beginPath();
    ctx.moveTo(56, y);
    ctx.lineTo(456, y);
    ctx.stroke();
  }

  ctx.fillStyle = '#5a3614';
  ctx.textAlign = 'center';
  ctx.direction = 'rtl';
  ctx.font = '600 24px "Jameel Noori Nastaleeq", "Noto Nastaliq Urdu", Georgia, serif';
  ctx.fillText('آسمان کے نام ایک تمنا', 256, 84);

  if (filledText.trim().length > 0) {
    const clean = filledText.trim();
    const isRtl = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(clean);
    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.textAlign = isRtl ? 'right' : 'left';
    ctx.fillStyle = '#2d1708';
    ctx.font = isRtl
      ? '500 26px "Jameel Noori Nastaleeq", "Noto Nastaliq Urdu", serif'
      : 'italic 24px Georgia, "Times New Roman", serif';
    const maxLineW = 382;
    const words = clean.split(/\s+/);
    const lines: string[] = [];
    let currentLine = '';
    for (const w of words) {
      const cand = currentLine ? `${currentLine} ${w}` : w;
      if (ctx.measureText(cand).width > maxLineW && currentLine) {
        lines.push(currentLine);
        currentLine = w;
      } else {
        currentLine = cand;
      }
    }
    if (currentLine) lines.push(currentLine);
    const startX = isRtl ? 446 : 66;
    lines.slice(0, 7).forEach((ln, idx) => {
      ctx.fillText(ln, startX, 174 + idx * 44);
    });
  }

  const tex = new three.CanvasTexture(canvas);
  tex.colorSpace = three.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildAntiqueBrassTextures(three: ThreeNamespace): {
  readonly albedoTex: THREE.DataTexture;
  readonly roughnessTex: THREE.DataTexture;
} {
  const s = 128;
  const albedoData = new Uint8Array(s * s * 4);
  const roughData = new Uint8Array(s * s * 4);
  for (let y = 0; y < s; y += 1) {
    const v = y / s;
    for (let x = 0; x < s; x += 1) {
      const u = x / s;
      const brush = Math.sin(u * Math.PI * 36.0 + Math.sin(v * Math.PI * 4.0) * 0.6) * 0.5 + 0.5;
      const patina = Math.sin((u * 7.0 + v * 5.0) * Math.PI) * 0.5 + 0.5;
      const micro = (((x * 37 + y * 73) & 15) - 7.5) * 0.01;
      const idx = (y * s + x) * 4;
      const tone = 0.78 + brush * 0.24 + patina * 0.08 + micro;
      albedoData[idx] = Math.min(255, Math.max(0, Math.round(188 * tone)));
      albedoData[idx + 1] = Math.min(255, Math.max(0, Math.round(142 * tone)));
      albedoData[idx + 2] = Math.min(255, Math.max(0, Math.round(58 * tone)));
      albedoData[idx + 3] = 255;

      const rVal = Math.min(220, Math.max(62, Math.round(86 + (1 - brush) * 44 + patina * 24)));
      roughData[idx] = rVal;
      roughData[idx + 1] = rVal;
      roughData[idx + 2] = rVal;
      roughData[idx + 3] = 255;
    }
  }
  const albedoTex = new three.DataTexture(albedoData, s, s, three.RGBAFormat);
  albedoTex.colorSpace = three.SRGBColorSpace;
  albedoTex.wrapS = three.RepeatWrapping;
  albedoTex.wrapT = three.RepeatWrapping;
  albedoTex.needsUpdate = true;

  const roughnessTex = new three.DataTexture(roughData, s, s, three.RGBAFormat);
  roughnessTex.wrapS = three.RepeatWrapping;
  roughnessTex.wrapT = three.RepeatWrapping;
  roughnessTex.needsUpdate = true;
  return { albedoTex, roughnessTex };
}

function buildKandeelFiligreeTextures(three: ThreeNamespace): {
  readonly colorTex: THREE.CanvasTexture | null;
  readonly alphaTex: THREE.CanvasTexture | null;
} {
  if (typeof document === 'undefined') return { colorTex: null, alphaTex: null };
  const s = 256;
  const colCanvas = document.createElement('canvas');
  colCanvas.width = s;
  colCanvas.height = s;
  const alphaCanvas = document.createElement('canvas');
  alphaCanvas.width = s;
  alphaCanvas.height = s;
  const cCtx = colCanvas.getContext('2d');
  const aCtx = alphaCanvas.getContext('2d');
  if (!cCtx || !aCtx) return { colorTex: null, alphaTex: null };

  cCtx.fillStyle = '#b98b34';
  cCtx.fillRect(0, 0, s, s);
  aCtx.fillStyle = '#000000';
  aCtx.fillRect(0, 0, s, s);

  aCtx.fillStyle = '#ffffff';
  aCtx.fillRect(0, 0, s, 26);
  aCtx.fillRect(0, s - 22, s, 22);
  aCtx.lineWidth = 10;
  aCtx.strokeStyle = '#ffffff';
  for (let i = -s; i < s * 2; i += 36) {
    aCtx.beginPath();
    aCtx.moveTo(i, 24);
    aCtx.lineTo(i + s * 0.72, s - 20);
    aCtx.stroke();
    aCtx.beginPath();
    aCtx.moveTo(i + s * 0.72, 24);
    aCtx.lineTo(i, s - 20);
    aCtx.stroke();
  }
  aCtx.lineWidth = 14;
  for (let p = 0; p < 8; p += 1) {
    const x0 = (p * s) / 8;
    const pw = s / 8;
    aCtx.beginPath();
    aCtx.moveTo(x0, s);
    aCtx.lineTo(x0, 96);
    aCtx.quadraticCurveTo(x0 + pw * 0.5, 22, x0 + pw, 96);
    aCtx.lineTo(x0 + pw, s);
    aCtx.stroke();
  }

  cCtx.strokeStyle = '#e8c468';
  cCtx.lineWidth = 4;
  cCtx.strokeRect(0, 4, s, s - 8);

  const colorTex = new three.CanvasTexture(colCanvas);
  colorTex.colorSpace = three.SRGBColorSpace;
  colorTex.wrapS = three.RepeatWrapping;
  colorTex.needsUpdate = true;

  const alphaTex = new three.CanvasTexture(alphaCanvas);
  alphaTex.wrapS = three.RepeatWrapping;
  alphaTex.needsUpdate = true;
  return { colorTex, alphaTex };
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

  // Room-side animated brushed-silver exit double doors matching Hall shutters (`0.76 * ds` exact scale, no double scale)
  const ds = door.scale;
  const exitLeafW = 0.76 * ds;
  const exitLeafH = 2.84 * ds;
  const exitLeafDepth = 0.12 * ds;
  const exitHingeOffset = 0.77 * ds;
  const exitLeafGeo = createCarvedDoorLeafGeometry(three, exitLeafW, exitLeafH, exitLeafDepth, 'left');
  exitLeafGeo.translate(exitLeafW * 0.5, exitLeafH * 0.5, 0);
  const rightExitGeo = createCarvedDoorLeafGeometry(three, exitLeafW, exitLeafH, exitLeafDepth, 'right');
  rightExitGeo.translate(-exitLeafW * 0.5, exitLeafH * 0.5, 0);
  const exitTrimGeo = createDoorHardwareGeometry(three);
  const exitTrimRightGeo = createDoorHardwareGeometry(three);

  const leftExitLeaf = new three.Mesh(exitLeafGeo, materials.mahoganyDoorMat);
  leftExitLeaf.position.set(
    door.x + sinD * (0.12 * ds) - cosD * exitHingeOffset,
    door.yBase,
    door.z + cosD * (0.12 * ds) + sinD * exitHingeOffset
  );
  leftExitLeaf.rotation.y = door.rotY;
  leftExitLeaf.frustumCulled = false;
  leftExitLeaf.visible = false;
  const leftExitHardware = new three.Mesh(exitTrimGeo, materials.mirrorSilverHardware);
  leftExitHardware.position.set(0.62 * ds, 1.2 * ds, 0);
  leftExitHardware.scale.setScalar(ds);
  leftExitLeaf.add(leftExitHardware);

  const rightExitLeaf = new three.Mesh(rightExitGeo, materials.mahoganyDoorMat);
  rightExitLeaf.position.set(
    door.x + sinD * (0.12 * ds) + cosD * exitHingeOffset,
    door.yBase,
    door.z + cosD * (0.12 * ds) - sinD * exitHingeOffset
  );
  rightExitLeaf.rotation.y = door.rotY;
  rightExitLeaf.frustumCulled = false;
  rightExitLeaf.visible = false;
  const rightExitHardware = new three.Mesh(exitTrimRightGeo, materials.mirrorSilverHardware);
  rightExitHardware.position.set(-0.62 * ds, 1.2 * ds, 0);
  rightExitHardware.scale.set(-ds, ds, ds);
  rightExitLeaf.add(rightExitHardware);
  group.add(leftExitLeaf, rightExitLeaf);

  const hallVistaGroup = new three.Group();
  const vistaBack = new three.Mesh(new three.BoxGeometry(5.2, 4.4, 0.14), materials.creamMarbleWall);
  const vistaFloor = new three.Mesh(new three.BoxGeometry(5.2, 0.12, 4.8), materials.inlaidFloorMarble);
  const vistaLeft = new three.Mesh(new three.BoxGeometry(0.14, 4.4, 4.8), materials.creamMarbleWall);
  const vistaRight = new three.Mesh(new three.BoxGeometry(0.14, 4.4, 4.8), materials.creamMarbleWall);
  const vistaCeil = new three.Mesh(new three.BoxGeometry(5.2, 0.14, 4.8), materials.suiteCeilingMat);
  const vBackPos = new three.Vector3(0, 2.1, 4.2).applyMatrix4(doorFrameMat);
  const vFloorPos = new three.Vector3(0, -0.058, 2.2).applyMatrix4(doorFrameMat);
  const vLeftPos = new three.Vector3(-2.3, 2.1, 2.2).applyMatrix4(doorFrameMat);
  const vRightPos = new three.Vector3(2.3, 2.1, 2.2).applyMatrix4(doorFrameMat);
  const vCeilPos = new three.Vector3(0, 3.92, 2.2).applyMatrix4(doorFrameMat);
  vistaBack.position.copy(vBackPos);
  vistaBack.rotation.y = door.rotY;
  vistaFloor.position.copy(vFloorPos);
  vistaFloor.rotation.y = door.rotY;
  vistaLeft.position.copy(vLeftPos);
  vistaLeft.rotation.y = door.rotY;
  vistaRight.position.copy(vRightPos);
  vistaRight.rotation.y = door.rotY;
  vistaCeil.position.copy(vCeilPos);
  vistaCeil.rotation.y = door.rotY;
  hallVistaGroup.add(vistaBack, vistaFloor, vistaLeft, vistaRight, vistaCeil);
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

  // 5. Museum-Grade Vintage 3D Brass & Perforated-Filigree Amber Glass "Kandeel" (~0.50m height)
  const { albedoTex: antiqueBrassAlbedo, roughnessTex: antiqueBrassRough } = buildAntiqueBrassTextures(three);
  const antiqueBrassMat = new three.MeshStandardMaterial({
    color: 0xffffff,
    map: antiqueBrassAlbedo,
    roughnessMap: antiqueBrassRough,
    roughness: 0.30,
    metalness: 0.88,
    envMapIntensity: 1.05,
  });
  const { colorTex: filigreeColTex, alphaTex: filigreeAlphaTex } = buildKandeelFiligreeTextures(three);
  const kandeelFiligreeMat = new three.MeshStandardMaterial({
    color: 0xe6bf64,
    map: filigreeColTex ?? undefined,
    alphaMap: filigreeAlphaTex ?? undefined,
    alphaTest: 0.40,
    roughness: 0.28,
    metalness: 0.86,
    side: three.DoubleSide,
    emissive: 0x3b2206,
    emissiveIntensity: 0.05,
  });

  const kandeelGroup = new three.Group();
  const kandeelWorldPos = new three.Vector3(-0.34, 0.80, -0.10).applyMatrix4(deskOriginMat);
  kandeelGroup.position.copy(kandeelWorldPos);

  const kandeelBrassParts: MergeGeometryPart[] = [];
  const latheBasePts = [
    new three.Vector2(0.001, 0.0),
    new three.Vector2(0.112, 0.0),
    new three.Vector2(0.118, 0.015),
    new three.Vector2(0.095, 0.030),
    new three.Vector2(0.072, 0.044),
    new three.Vector2(0.104, 0.062),
    new three.Vector2(0.098, 0.074),
    new three.Vector2(0.058, 0.076),
    new three.Vector2(0.001, 0.076),
  ];
  kandeelBrassParts.push({ geometry: new three.LatheGeometry(latheBasePts, 8), matrix: new three.Matrix4() });

  const latheCrownPts = [
    new three.Vector2(0.102, 0.290),
    new three.Vector2(0.116, 0.304),
    new three.Vector2(0.104, 0.326),
    new three.Vector2(0.082, 0.362),
    new three.Vector2(0.048, 0.398),
    new three.Vector2(0.054, 0.415),
    new three.Vector2(0.020, 0.432),
    new three.Vector2(0.027, 0.450),
    new three.Vector2(0.007, 0.472),
    new three.Vector2(0.001, 0.484),
  ];
  kandeelBrassParts.push({ geometry: new three.LatheGeometry(latheCrownPts, 8), matrix: new three.Matrix4() });

  for (let i = 0; i < 8; i += 1) {
    const ang = (i / 8) * Math.PI * 2;
    const rxRib = Math.cos(ang) * 0.099;
    const rzRib = Math.sin(ang) * 0.099;
    kandeelBrassParts.push(
      { geometry: new three.CylinderGeometry(0.0052, 0.0065, 0.224, 6), matrix: composeMat(rxRib, 0.184, rzRib) },
      { geometry: new three.SphereGeometry(0.010, 6, 6), matrix: composeMat(rxRib, 0.302, rzRib) },
      { geometry: new three.SphereGeometry(0.012, 6, 6), matrix: composeMat(Math.cos(ang) * 0.105, 0.009, Math.sin(ang) * 0.105) }
    );
    const vx = Math.cos(ang) * 0.050;
    const vz = Math.sin(ang) * 0.050;
    kandeelBrassParts.push({ geometry: new three.CylinderGeometry(0.0035, 0.0035, 0.028, 5), matrix: composeMat(vx, 0.408, vz) });
  }
  kandeelBrassParts.push(
    { geometry: new three.TorusGeometry(0.100, 0.0055, 6, 8), matrix: composeMat(0, 0.182, 0, 0, Math.PI * 0.5) },
    { geometry: new three.TorusGeometry(0.102, 0.006, 6, 8), matrix: composeMat(0, 0.288, 0, 0, Math.PI * 0.5) },
    { geometry: new three.TorusGeometry(0.032, 0.0052, 8, 18), matrix: composeMat(0, 0.506, 0, 0.28, 0) }
  );

  const kandeelBrassMesh = new three.Mesh(mergeStaticGeometries(three, kandeelBrassParts), antiqueBrassMat);

  const kandeelFiligreeGeo = new three.CylinderGeometry(0.095, 0.095, 0.115, 8, 1, true);
  const kandeelFiligreeMesh = new three.Mesh(kandeelFiligreeGeo, kandeelFiligreeMat);
  kandeelFiligreeMesh.position.y = 0.232;

  const kandeelGlassGeo = new three.CylinderGeometry(0.093, 0.091, 0.214, 8, 1, true);
  const kandeelGlassMat = new three.MeshPhysicalMaterial({
    color: 0xffdfa2,
    emissive: 0xff9a28,
    emissiveIntensity: 0.02,
    transparent: true,
    opacity: 0.36,
    roughness: 0.10,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    transmission: 0.42,
    side: three.DoubleSide,
    depthWrite: false,
  });
  const kandeelGlassMesh = new three.Mesh(kandeelGlassGeo, kandeelGlassMat);
  kandeelGlassMesh.position.y = 0.180;

  const candleGeo = new three.CylinderGeometry(0.030, 0.033, 0.102, 14);
  const candleMat = new three.MeshStandardMaterial({ color: 0xf8efe0, roughness: 0.85 });
  const candleMesh = new three.Mesh(candleGeo, candleMat);
  candleMesh.position.y = 0.126;

  const wickGeo = new three.CylinderGeometry(0.0020, 0.0024, 0.018, 6);
  const wickMat = new three.MeshBasicMaterial({ color: 0x1a1410 });
  const wickMesh = new three.Mesh(wickGeo, wickMat);
  wickMesh.position.y = 0.184;

  const flameGeo = new three.ConeGeometry(0.019, 0.058, 10);
  const flameMat = new three.MeshBasicMaterial({ color: 0xffa62b });
  const flameMesh = new three.Mesh(flameGeo, flameMat);
  flameMesh.position.y = 0.214;
  flameMesh.visible = false;

  const innerFlameGeo = new three.ConeGeometry(0.010, 0.034, 8);
  const innerFlameMat = new three.MeshBasicMaterial({ color: 0xfff8cc });
  const innerFlameMesh = new three.Mesh(innerFlameGeo, innerFlameMat);
  innerFlameMesh.position.y = 0.208;
  innerFlameMesh.visible = false;

  const kandeelShadowGeo = new three.PlaneGeometry(0.28, 0.28);
  const kandeelShadowMat = new three.MeshBasicMaterial({
    color: 0x090503,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const kandeelShadowMesh = new three.Mesh(kandeelShadowGeo, kandeelShadowMat);
  kandeelShadowMesh.rotation.x = -Math.PI * 0.5;
  kandeelShadowMesh.position.y = 0.003;

  kandeelGroup.add(
    kandeelShadowMesh,
    kandeelBrassMesh,
    kandeelFiligreeMesh,
    kandeelGlassMesh,
    candleMesh,
    wickMesh,
    flameMesh,
    innerFlameMesh
  );
  group.add(kandeelGroup);
  trackedGeos.push(
    kandeelShadowGeo,
    kandeelBrassMesh.geometry,
    kandeelFiligreeGeo,
    kandeelGlassGeo,
    candleGeo,
    wickGeo,
    flameGeo,
    innerFlameGeo
  );

  // 6. Interactive Blank Vintage Parchment Sheet + Real-Time Deforming 32x12 Curling 3D Letter + Progressive Ribbon & Wax Seal
  let deskParchmentTex = buildParchmentSheetTexture(three);
  const deskParchmentGeo = new three.PlaneGeometry(0.32, 0.40);
  const deskParchmentMat = new three.MeshStandardMaterial({
    map: deskParchmentTex ?? undefined,
    color: 0xf8ecd2,
    roughness: 0.88,
    metalness: 0.02,
  });
  const deskParchmentMesh = new three.Mesh(deskParchmentGeo, deskParchmentMat);
  const deskLetterWorldPos = new three.Vector3(0.22, 0.806, 0.06).applyMatrix4(deskOriginMat);
  deskParchmentMesh.position.copy(deskLetterWorldPos);
  deskParchmentMesh.rotation.set(-Math.PI * 0.5, door.rotY + 0.34, 0);
  group.add(deskParchmentMesh);
  trackedGeos.push(deskParchmentGeo);

  const sheetW = 0.28;
  const sheetH = 0.34;
  const curlingSheetGeo = new three.PlaneGeometry(sheetW, sheetH, 32, 12);
  const curlPosAttr = curlingSheetGeo.attributes.position!;
  const origSheetXY = new Float32Array(curlPosAttr.count * 2);
  for (let vi = 0; vi < curlPosAttr.count; vi += 1) {
    origSheetXY[vi * 2] = curlPosAttr.getX(vi);
    origSheetXY[vi * 2 + 1] = curlPosAttr.getY(vi);
  }
  const curlingSheetMat = new three.MeshStandardMaterial({
    map: deskParchmentTex ?? undefined,
    color: 0xfaf0dc,
    roughness: 0.90,
    metalness: 0.01,
    side: three.DoubleSide,
  });
  const curlingSheetMesh = new three.Mesh(curlingSheetGeo, curlingSheetMat);

  function updateParchmentCurlGeometry(curlT: number): void {
    const t = Math.max(0, Math.min(1, curlT));
    const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const rollStart = 1.0 - eased;
    const centerShift = eased * (sheetW * 0.5 - 0.008);
    const pos = curlingSheetGeo.attributes.position!;
    for (let vi = 0; vi < pos.count; vi += 1) {
      const ox = origSheetXY[vi * 2]!;
      const oy = origSheetXY[vi * 2 + 1]!;
      const s = (ox + sheetW * 0.5) / sheetW;
      if (s <= rollStart) {
        pos.setXYZ(vi, ox + centerShift, oy, 0);
      } else {
        const arc = (s - rollStart) * sheetW;
        const rBase = 0.030 - eased * 0.004;
        const r = Math.max(0.016, rBase - (arc / sheetW) * 0.009);
        const theta = arc / r;
        const boundaryX = (rollStart - 0.5) * sheetW;
        const px = boundaryX + Math.sin(theta) * r + centerShift;
        const pz = (1.0 - Math.cos(theta)) * r;
        pos.setXYZ(vi, px, oy, pz);
      }
    }
    pos.needsUpdate = true;
    curlingSheetGeo.computeVertexNormals();
  }

  const sealedScrollGroup = new three.Group();
  const ribbonMat = new three.MeshPhysicalMaterial({
    color: 0xa8162a,
    emissive: 0x3b040c,
    emissiveIntensity: 0.22,
    roughness: 0.26,
    metalness: 0.14,
    clearcoat: 0.35,
    side: three.DoubleSide,
  });
  const waxMat = new three.MeshPhysicalMaterial({
    color: 0xb81a30,
    emissive: 0x48060f,
    emissiveIntensity: 0.32,
    roughness: 0.24,
    clearcoat: 0.45,
  });
  const ribbonBandGeo = new three.CylinderGeometry(0.0335, 0.0335, 0.028, 32, 1, true);
  ribbonBandGeo.rotateZ(Math.PI * 0.5);
  const ribbonWrapMesh = new three.Mesh(ribbonBandGeo, ribbonMat);
  ribbonWrapMesh.rotation.z = Math.PI * 0.5;
  ribbonWrapMesh.position.set(0, 0, 0.025);

  const goldRibbonEdgeGeo = new three.CylinderGeometry(0.0330, 0.0330, 0.038, 32, 1, true);
  goldRibbonEdgeGeo.rotateZ(Math.PI * 0.5);
  const goldRibbonMesh = new three.Mesh(goldRibbonEdgeGeo, materials.mirrorGoldBrass);
  goldRibbonMesh.rotation.z = Math.PI * 0.5;
  goldRibbonMesh.position.set(0, 0, 0.025);

  const ribbonTotalIndices = ribbonBandGeo.index ? ribbonBandGeo.index.count : 0;
  const goldRibbonTotalIndices = goldRibbonEdgeGeo.index ? goldRibbonEdgeGeo.index.count : 0;

  const bowLoopGeo = new three.TorusGeometry(0.022, 0.0055, 6, 16);
  const ribbonTailGeo = new three.BoxGeometry(0.014, 0.044, 0.004);
  const waxSealGeo = new three.CylinderGeometry(0.017, 0.019, 0.010, 16);
  waxSealGeo.rotateX(Math.PI * 0.5);

  const ribbonAccessoriesGroup = new three.Group();
  ribbonAccessoriesGroup.position.set(0, 0, 0.056);
  const bowLeft = new three.Mesh(bowLoopGeo, ribbonMat);
  bowLeft.position.set(-0.020, 0.016, 0);
  bowLeft.rotation.set(0.25, 0.3, 0.55);
  const bowRight = new three.Mesh(bowLoopGeo, ribbonMat);
  bowRight.position.set(0.020, 0.016, 0);
  bowRight.rotation.set(0.25, -0.3, -0.55);
  const tailLeft = new three.Mesh(ribbonTailGeo, ribbonMat);
  tailLeft.position.set(-0.015, -0.022, -0.002);
  tailLeft.rotation.z = 0.28;
  const tailRight = new three.Mesh(ribbonTailGeo, ribbonMat);
  tailRight.position.set(0.015, -0.022, -0.002);
  tailRight.rotation.z = -0.28;
  const waxSealMesh = new three.Mesh(waxSealGeo, waxMat);
  waxSealMesh.position.set(0, 0, 0.006);
  ribbonAccessoriesGroup.add(bowLeft, bowRight, tailLeft, tailRight, waxSealMesh);

  sealedScrollGroup.add(curlingSheetMesh, goldRibbonMesh, ribbonWrapMesh, ribbonAccessoriesGroup);
  sealedScrollGroup.visible = false;
  group.add(sealedScrollGroup);
  trackedGeos.push(curlingSheetGeo, ribbonBandGeo, goldRibbonEdgeGeo, bowLoopGeo, ribbonTailGeo, waxSealGeo);

  // Subtle Golden Pulsing Target Rings & Balcony Trail Orbs (Deliverable G)
  const guideRingGeo = new three.RingGeometry(0.18, 0.23, 28);
  const guideRingMat = new three.MeshBasicMaterial({
    color: 0xf7cf6d,
    transparent: true,
    opacity: 0.75,
    side: three.DoubleSide,
    depthWrite: false,
  });
  const kandeelHaloMesh = new three.Mesh(guideRingGeo, guideRingMat);
  kandeelHaloMesh.position.set(kandeelWorldPos.x, kandeelWorldPos.y + 0.012, kandeelWorldPos.z);
  kandeelHaloMesh.rotation.x = -Math.PI * 0.5;

  const letterHaloMesh = new three.Mesh(guideRingGeo, guideRingMat);
  letterHaloMesh.position.set(deskLetterWorldPos.x, deskLetterWorldPos.y + 0.012, deskLetterWorldPos.z);
  letterHaloMesh.rotation.x = -Math.PI * 0.5;
  letterHaloMesh.visible = false;

  const telescopeHaloMesh = new three.Mesh(guideRingGeo, guideRingMat);
  vTmp.set(5.35, 0.03, -4.20).applyMatrix4(suiteOriginMat);
  telescopeHaloMesh.position.set(vTmp.x, vTmp.y + floorOffsetY, vTmp.z);
  telescopeHaloMesh.rotation.x = -Math.PI * 0.5;
  telescopeHaloMesh.scale.setScalar(2.6);
  telescopeHaloMesh.visible = false;

  const trailMarkerGeo = new three.SphereGeometry(0.055, 10, 8);
  const balconyTrailGroup = new three.Group();
  for (let mi = 0; mi < 4; mi += 1) {
    const mx = 0.65 + mi * 0.85;
    vTmp.set(mx, 0.06, -3.15).applyMatrix4(suiteOriginMat);
    const orb = new three.Mesh(trailMarkerGeo, guideRingMat);
    orb.position.set(vTmp.x, vTmp.y + floorOffsetY, vTmp.z);
    balconyTrailGroup.add(orb);
  }
  balconyTrailGroup.visible = false;
  group.add(kandeelHaloMesh, letterHaloMesh, telescopeHaloMesh, balconyTrailGroup);
  trackedGeos.push(guideRingGeo, trailMarkerGeo);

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
  addMerged(ceilingParts, materials.suiteCeilingMat);
  addMerged(wainscotParts, materials.suiteWainscotMat);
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

  // 11. Shader-Invariant 3-Light Rig (Readable Moonlit Mood -> Warm Golden #ffb347 Illumination Lighting Bright Ceiling & Floor)
  const roomLightsGroup = new three.Group();
  roomLightsGroup.name = 'room-lights-ROOM_3';
  const roomFillHemi = new three.HemisphereLight(0xbcd2fa, 0xe8decb, 0.72);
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
  let balconyDoorsLinearT = 0;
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
    curlingSheetMat.map = deskParchmentTex;
    curlingSheetMat.needsUpdate = true;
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
    updateParchmentCurlGeometry(0);
    ribbonWrapMesh.visible = false;
    goldRibbonMesh.visible = false;
    ribbonAccessoriesGroup.visible = false;
    if (latestCamera) {
      latestCamera.getWorldDirection(moonDirTmp);
      initScrollFlightPath(camVecTmp, moonDirTmp);
    }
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
    hoverStartWorld.copy(camWorld).addScaledVector(camForward, 0.78);
    hoverStartWorld.y -= 0.04;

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

    // 1. Animate Kandeel Warm Golden Candlelight (~1.0s graceful warm-up & dual-layer flicker)
    const targetGlow = lanternLit ? 1.0 : 0.0;
    lanternGlowAlpha += (targetGlow - lanternGlowAlpha) * Math.min(1, dt * 2.4);
    const flicker = lanternLit ? 0.88 + 0.11 * Math.sin(elapsedSec * 12.6) + 0.06 * Math.cos(elapsedSec * 20.4) : 1.0;
    roomLight.intensity = 0.40 + lanternGlowAlpha * 56.0 * flicker;
    roomFillHemi.intensity = 0.72 + lanternGlowAlpha * 0.56;
    kandeelGlassMat.emissiveIntensity = 0.02 + lanternGlowAlpha * 1.95 * flicker;
    kandeelFiligreeMat.emissiveIntensity = 0.05 + lanternGlowAlpha * 0.65 * flicker;
    if (flameMesh.visible) {
      flameMesh.scale.set(0.9 + 0.14 * flicker, 0.85 + 0.22 * flicker, 0.9 + 0.14 * flicker);
      innerFlameMesh.scale.set(0.92 + 0.10 * flicker, 0.88 + 0.18 * flicker, 0.92 + 0.10 * flicker);
    }

    // Pulse contextual 3D target halos & balcony guidance trail orbs smoothly
    const pulseScale = 0.94 + Math.sin(elapsedSec * 3.2) * 0.10;
    guideRingMat.opacity = 0.48 + 0.34 * Math.sin(elapsedSec * 3.4);
    kandeelHaloMesh.visible = !lanternLit;
    kandeelHaloMesh.scale.setScalar(pulseScale);
    letterHaloMesh.visible = lanternLit && !wishLetterSent && !letterOpen;
    letterHaloMesh.scale.setScalar(pulseScale);
    balconyTrailGroup.visible = wishLetterSent && !onBalcony && balconyDoorsOpen;
    if (balconyTrailGroup.visible) {
      balconyTrailGroup.children.forEach((child, idx) => {
        child.position.y = floorOffsetY + 0.08 + Math.sin(elapsedSec * 3.6 - idx * 0.7) * 0.035;
      });
    }
    telescopeHaloMesh.visible = onBalcony && !telescopeActive && !starDescended;
    telescopeHaloMesh.scale.setScalar(2.4 + Math.sin(elapsedSec * 3.0) * 0.22);

    // 2. Continuous Physical Wish Letter Timeline:
    //    lifting -> editing -> 32x12 spiral curl (1.35s) -> progressive ribbon wrap & wax seal (1.05s) -> door swing (1.50s) -> sky flight (4.80s) -> sent
    if (letterOpen && letterPhase === 'lifting') {
      letterPhaseElapsedSec += dt;
      if (letterPhaseElapsedSec >= 0.04) {
        letterPhase = 'editing';
        letterPhaseElapsedSec = 0;
      }
    } else if (wishLetterSent && letterPhase !== 'sent') {
      letterPhaseElapsedSec += dt;

      if (camera && !hoverAnchorInitialized) {
        camera.getWorldDirection(moonDirTmp);
        initScrollFlightPath(camVecTmp, moonDirTmp);
      }

      if (letterPhase === 'rolling') {
        const rollFrac = Math.min(1, letterPhaseElapsedSec / 1.35);
        sealedScrollGroup.visible = true;
        sealedScrollGroup.position.copy(hoverStartWorld);
        sealedScrollGroup.position.y += Math.sin(elapsedSec * 2.2) * 0.008;
        if (camera) {
          sealedScrollGroup.lookAt(camera.position);
        }
        sealedScrollGroup.scale.setScalar(1.0);
        updateParchmentCurlGeometry(rollFrac);
        if (letterPhaseElapsedSec >= 0.28) {
          letterOpen = false;
        }
        if (rollFrac >= 1) {
          letterPhase = 'tying_ribbon';
          letterPhaseElapsedSec = 0;
        }
      } else if (letterPhase === 'tying_ribbon') {
        const tieFrac = Math.min(1, letterPhaseElapsedSec / 1.05);
        sealedScrollGroup.visible = true;
        sealedScrollGroup.position.copy(hoverStartWorld);
        sealedScrollGroup.position.y += Math.sin(elapsedSec * 2.2) * 0.008;
        if (camera) {
          sealedScrollGroup.lookAt(camera.position);
        }
        sealedScrollGroup.scale.setScalar(1.0);
        updateParchmentCurlGeometry(1);

        const wrapFrac = Math.min(1, tieFrac / 0.55);
        ribbonWrapMesh.visible = wrapFrac > 0.01;
        goldRibbonMesh.visible = wrapFrac > 0.01;
        if (ribbonTotalIndices > 0) {
          ribbonBandGeo.setDrawRange(0, Math.floor(wrapFrac * ribbonTotalIndices));
        }
        if (goldRibbonTotalIndices > 0) {
          goldRibbonEdgeGeo.setDrawRange(0, Math.floor(wrapFrac * goldRibbonTotalIndices));
        }

        const bowFrac = Math.max(0, Math.min(1, (tieFrac - 0.42) / 0.42));
        ribbonAccessoriesGroup.visible = bowFrac > 0.01;
        bowLeft.scale.setScalar(Math.max(0.01, bowFrac));
        bowRight.scale.setScalar(Math.max(0.01, bowFrac));
        tailLeft.scale.setScalar(Math.max(0.01, bowFrac));
        tailRight.scale.setScalar(Math.max(0.01, bowFrac));

        const waxFrac = Math.max(0, Math.min(1, (tieFrac - 0.68) / 0.32));
        waxSealMesh.visible = waxFrac > 0.01;
        waxSealMesh.scale.setScalar(0.4 + 0.6 * waxFrac);
        waxSealMesh.position.z = 0.022 - waxFrac * 0.016;

        if (tieFrac >= 1) {
          letterPhase = 'door_opening';
          letterPhaseElapsedSec = 0;
          balconyDoorsOpen = true;
          const bDoorHit = hitMeshByKind.get('balcony-door');
          if (bDoorHit) {
            bDoorHit.position.y = -40;
            bDoorHit.updateMatrixWorld(true);
          }
        }
      } else if (letterPhase === 'door_opening') {
        sealedScrollGroup.visible = true;
        sealedScrollGroup.position.copy(hoverStartWorld);
        sealedScrollGroup.position.y += Math.sin(elapsedSec * 2.6) * 0.012;
        if (camera) {
          sealedScrollGroup.lookAt(camera.position);
        }
        sealedScrollGroup.scale.setScalar(1.0);
        letterOpen = false;
        if (letterPhaseElapsedSec >= 1.50) {
          letterPhase = 'flying';
          letterPhaseElapsedSec = 0;
          scrollTrailPoints.visible = true;
        }
      } else if (letterPhase === 'flying' && scrollFlightCurve) {
        const flyFrac = Math.min(1, letterPhaseElapsedSec / 4.8);
        const ease = flyFrac * flyFrac * (3 - 2 * flyFrac);
        scrollFlightCurve.getPointAt(ease, vTmp);
        sealedScrollGroup.position.copy(vTmp);
        sealedScrollGroup.rotation.set(-0.28 * ease, door.rotY + 0.18 + flyFrac * 1.1, Math.sin(flyFrac * 5.0) * 0.10);
        const fadeScale = Math.max(0.02, 1.0 - Math.max(0, (flyFrac - 0.68) / 0.32));
        sealedScrollGroup.scale.setScalar(fadeScale);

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

    // 3. Smooth Eased Cubic-In-Out Arched Double Glass French Doors (~1.55s full arc 0 -> 1.66 rad)
    const doorDir = balconyDoorsOpen ? 1 : -1;
    balconyDoorsLinearT = Math.max(0, Math.min(1, balconyDoorsLinearT + doorDir * (dt / 1.55)));
    balconyDoorsAnim = balconyDoorsLinearT * balconyDoorsLinearT * (3 - 2 * balconyDoorsLinearT);
    const swingRad = balconyDoorsAnim * 1.66;
    leftFrenchDoorPivot.rotation.y = eastDoorBaseYaw - swingRad;
    rightFrenchDoorPivot.rotation.y = eastDoorBaseYaw + swingRad;
    balconyDoorBlockerMesh.userData.obstacleDisabled = balconyDoorsAnim >= 0.78;
    if (balconyDoorsAnim >= 0.78) {
      balconyDoorBlockerMesh.position.y = -40;
    } else {
      balconyDoorBlockerMesh.position.set(
        balconyDoorBlockerMesh.position.x,
        worldRoomFloorY + floorOffsetY + 1.5,
        balconyDoorBlockerMesh.position.z
      );
    }
    balconyDoorBlockerMesh.updateMatrixWorld(true);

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
      const swing = p * 1.68;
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
      vistaLeft.geometry.dispose();
      vistaRight.geometry.dispose();
      vistaCeil.geometry.dispose();
      antiqueBrassMat.dispose();
      antiqueBrassAlbedo.dispose();
      antiqueBrassRough.dispose();
      kandeelFiligreeMat.dispose();
      filigreeColTex?.dispose();
      filigreeAlphaTex?.dispose();
      kandeelShadowMat.dispose();
      kandeelGlassMat.dispose();
      candleMat.dispose();
      wickMat.dispose();
      flameMat.dispose();
      innerFlameMat.dispose();
      deskParchmentMat.dispose();
      curlingSheetMat.dispose();
      deskParchmentTex?.dispose();
      skyChartMat.dispose();
      skyChartTex?.dispose();
      ribbonMat.dispose();
      waxMat.dispose();
      guideRingMat.dispose();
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
