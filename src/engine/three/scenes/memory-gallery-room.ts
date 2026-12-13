import type * as THREE from 'three';
import {
  DEFAULT_MEMORY_GALLERY_MANIFEST,
  flattenMemoryFrames,
  normalizeMemoryGalleryManifest,
  type MemoryGalleryManifest,
  type MemoryPhotoFrameEntry,
  type MemoryVideoSlideEntry,
} from '@core/contracts/memory-gallery';
import { getRoomThemeBlueprint } from '@core/contracts/room-themes';
import type { MemoryGalleryHudSnapshot } from '@core/contracts/three-stage';
import type { ThreeNamespace } from '../loader';
import type { MansionInteriorMaterialBundle } from '../materials/mansion-interior-materials';
import type { PbrMaterialLibrary } from '../materials/PbrMaterialLibrary';
import {
  createRoyalSilkScroll,
  type RoyalSilkScrollHandle,
} from '../effects/RoyalSilkScroll';
import {
  createCarvedDoorLeafGeometry,
  createDoorHardwareGeometry,
} from '../utils/carved-door-geometry';
import { mergeStaticGeometries, type MergeGeometryPart } from '../utils/geometry-merge';
import {
  EYE_HEIGHT_M,
  SUITE_DEPTH,
  SUITE_HEIGHT,
  SUITE_LATERAL_OFFSETS,
  SUITE_WIDTH,
  type HallDoorPlacement,
  type WallTapTargetSpec,
} from './mansion-layout';
import {
  MEMORY_GALLERY_LOCAL_SLOTS,
  MEMORY_VIDEO_LOCAL_SLOT,
} from './memory-gallery-layout';
import type { MansionSingleRoomHandle } from './mansion-rooms-builder';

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

function createRoomContactShadowsGeo(
  three: ThreeNamespace,
  specs: readonly {
    x: number;
    y: number;
    z: number;
    w: number;
    d: number;
    rotY: number;
    isRect: number;
    opacity: number;
  }[]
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
    const mat = composeMat(three, sh.x, sh.y, sh.z, sh.rotY, 0, 0, sh.w, 1, sh.d);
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

function drawChevronButtonCanvas(direction: 'prev' | 'next'): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.clearRect(0, 0, 256, 128);
  ctx.fillStyle = 'rgba(12, 34, 40, 0.92)';
  ctx.strokeStyle = '#e5bd5a';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(10, 14, 236, 100, 48);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'ltr';
  ctx.fillStyle = '#ffe9a8';
  ctx.font = 'bold 28px "Noto Nastaliq Urdu", Georgia, serif';
  ctx.fillText(direction === 'prev' ? '‹ پچھلی یاد' : 'اگلی یاد ›', 128, 66);
  return canvas;
}

function drawVideoFallbackFrame(
  canvas: HTMLCanvasElement,
  slide: MemoryVideoSlideEntry,
  elapsedSec: number,
  slideIdx: number,
  slideCount: number
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;

  const palettes: readonly [string, string][] = [
    ['#153642', '#5c1f32'],
    ['#2a1a35', '#763626'],
    ['#0e2e29', '#6b152a'],
  ];
  const [c1, c2] = palettes[slideIdx % palettes.length]!;
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, c1);
  grad.addColorStop(1, c2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Moving golden light orbs
  for (let i = 0; i < 18; i += 1) {
    const a = elapsedSec * 0.75 + i * 0.8;
    const x = w * 0.5 + Math.cos(a + i) * (130 + (i % 4) * 35);
    const y = h * 0.5 + Math.sin(a * 0.7 + i * 1.4) * (64 + (i % 3) * 28);
    const r = 10 + (i % 4) * 5;
    const rg = ctx.createRadialGradient(x, y, 1, x, y, r);
    rg.addColorStop(0, 'rgba(255, 224, 140, 0.85)');
    rg.addColorStop(1, 'rgba(255, 210, 100, 0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(244, 210, 125, 0.75)';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, w - 36, h - 36);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'rtl';
  ctx.fillStyle = '#ffe9a8';
  ctx.font = 'bold 38px "Noto Nastaliq Urdu", serif';
  ctx.fillText(slide.titleUrdu, w * 0.5, h * 0.44);
  ctx.fillStyle = 'rgba(255, 240, 200, 0.88)';
  ctx.font = '600 24px "Noto Nastaliq Urdu", serif';
  ctx.fillText(slide.dateUrdu, w * 0.5, h * 0.62);
  ctx.direction = 'ltr';
  ctx.fillStyle = 'rgba(245, 214, 132, 0.78)';
  ctx.font = '600 18px Georgia, serif';
  ctx.fillText(`${slideIdx + 1} / ${slideCount}`, w * 0.5, h - 38);
}

/**
 * Builds Phase 24's Royal Museum Memory Room (`ROOM_2` — "یادوں کی گیلری"):
 * - Warm pearl-ivory walls with sculpted brushed-gold wainscoting panels
 * - Central unobstructed entry sofa lounge + coffee table + brass planters
 * - 12 single-row eye-level (1.72m) golden couple frames across 3 walls + museum spotlights
 * - 4th-wall monumental 3D carved-gold video frame (THREE.VideoTexture) with slide controls
 * - Shared Option-B Royal Silk Scroll with compact Urdu typewriter + auto-scroll
 */
export function buildMemoryGalleryRoom(
  three: ThreeNamespace,
  materials: MansionInteriorMaterialBundle,
  pbrLib: PbrMaterialLibrary,
  door: HallDoorPlacement,
  floorOffsetY = 0,
  options?: { readonly shadowMapSize?: number }
): MansionSingleRoomHandle {
  const group = new three.Group();
  group.name = `mansion-suite-${door.roomId}`;
  group.position.y = floorOffsetY;

  const isSideDoor = Math.abs(door.x) > 8.0;
  const suiteH = SUITE_HEIGHT;
  const sinD = Math.sin(door.rotY);
  const cosD = Math.cos(door.rotY);
  const foyerDepth = isSideDoor ? 3.0 : 0.0;
  const suiteFloorRelY = 0.0;
  const worldRoomFloorY = door.yBase + suiteFloorRelY;
  const lateralX = SUITE_LATERAL_OFFSETS[door.actId] ?? 0;

  const rx = door.x - sinD * 0.28;
  const ry = door.yBase;
  const rz = door.z - cosD * 0.28;
  const doorFrameMat = composeMat(three, rx, ry, rz, door.rotY);
  const suiteOriginMat = doorFrameMat
    .clone()
    .multiply(composeMat(three, lateralX, suiteFloorRelY, -foyerDepth));

  const suiteBlueprint = getRoomThemeBlueprint(door.roomId);
  const suiteMetadataAnchor = new three.Group();
  suiteMetadataAnchor.name = `room-theme-centerpiece-${suiteBlueprint.themeKey}`;
  suiteMetadataAnchor.position
    .set(
      suiteBlueprint.centerpieceAnchorLocal[0],
      suiteBlueprint.centerpieceAnchorLocal[1],
      suiteBlueprint.centerpieceAnchorLocal[2]
    )
    .applyMatrix4(suiteOriginMat);
  group.add(suiteMetadataAnchor);

  const wallParts: MergeGeometryPart[] = [];
  const ceilingParts: MergeGeometryPart[] = [];
  const moldingParts: MergeGeometryPart[] = [];
  const goldTrimParts: MergeGeometryPart[] = [];
  const carraraParts: MergeGeometryPart[] = [];
  const floorParts: MergeGeometryPart[] = [];
  const rugParts: MergeGeometryPart[] = [];
  const walnutParts: MergeGeometryPart[] = [];
  const velvetEmeraldParts: MergeGeometryPart[] = [];
  const velvetRoseParts: MergeGeometryPart[] = [];
  const brassParts: MergeGeometryPart[] = [];
  const coveParts: MergeGeometryPart[] = [];
  const crystalParts: MergeGeometryPart[] = [];
  const palmParts: MergeGeometryPart[] = [];
  const matteBoardParts: MergeGeometryPart[] = [];
  const glassParts: MergeGeometryPart[] = [];
  const walkableParts: MergeGeometryPart[] = [];
  const obstacleParts: MergeGeometryPart[] = [];
  const shadowSpecs: {
    x: number;
    y: number;
    z: number;
    w: number;
    d: number;
    rotY: number;
    isRect: number;
    opacity: number;
  }[] = [];

  const vTmp = new three.Vector3();
  const pushShadow = (
    lx: number,
    ly: number,
    lz: number,
    w: number,
    d: number,
    rotY: number,
    isRect: number,
    opacity: number
  ) => {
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
  };

  // Side foyer corridor connecting Grand Hall act-2 doorway cleanly into ROOM_2
  if (isSideDoor) {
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
      geometry: new three.BoxGeometry(2.3, 0.16, 4.0),
      matrix: doorFrameMat.clone().multiply(composeMat(three, 0, -0.07, -1.3)),
    });
  }

  const halfW = SUITE_WIDTH * 0.5;
  const midZ = -SUITE_DEPTH * 0.5;
  const doorLocalXInSuite = -lateralX;

  // Front Wall with arched doorway cutout at doorLocalXInSuite (-5.4)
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
    matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, -0.08, midZ)),
  });
  walkableParts.push({
    geometry: new three.BoxGeometry(SUITE_WIDTH, 0.16, SUITE_DEPTH + 0.5),
    matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, -0.08, midZ + 0.15)),
  });

  wallParts.push(
    { geometry: frontWallGeo, matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0, -0.2)) },
    { geometry: new three.BoxGeometry(SUITE_WIDTH + 0.2, suiteH, 0.22), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH * 0.5, -SUITE_DEPTH - 0.08)) },
    { geometry: new three.BoxGeometry(0.22, suiteH, SUITE_DEPTH + 0.2), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW - 0.08, suiteH * 0.5, midZ)) },
    { geometry: new three.BoxGeometry(0.22, suiteH, SUITE_DEPTH + 0.2), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW + 0.08, suiteH * 0.5, midZ)) }
  );
  ceilingParts.push({
    geometry: new three.BoxGeometry(SUITE_WIDTH + 0.2, 0.14, SUITE_DEPTH + 0.2),
    matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH + 0.06, midZ)),
  });

  // Museum Ivory Baseboards + Brushed-Gold Wainscoting Molding Panels across all 4 walls
  const dadoH = 0.96;
  const pushGoldWallFrame = (cx: number, cy: number, cz: number, rotY: number, w: number, h: number) => {
    const t = 0.04;
    const d = 0.036;
    const base = suiteOriginMat.clone().multiply(composeMat(three, cx, cy, cz, rotY));
    goldTrimParts.push(
      { geometry: new three.BoxGeometry(w, t, d), matrix: base.clone().multiply(composeMat(three, 0, h * 0.5, 0)) },
      { geometry: new three.BoxGeometry(w, t, d), matrix: base.clone().multiply(composeMat(three, 0, -h * 0.5, 0)) },
      { geometry: new three.BoxGeometry(t, h, d), matrix: base.clone().multiply(composeMat(three, -w * 0.5, 0, 0)) },
      { geometry: new three.BoxGeometry(t, h, d), matrix: base.clone().multiply(composeMat(three, w * 0.5, 0, 0)) }
    );
  };

  // Pearl-ivory chair-rail + skirting molding along 4 walls
  moldingParts.push(
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.04, 0.14, 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.07, -SUITE_DEPTH + 0.03)) },
    { geometry: new three.BoxGeometry(0.06, 0.14, SUITE_DEPTH - 0.04), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + 0.03, 0.07, midZ)) },
    { geometry: new three.BoxGeometry(0.06, 0.14, SUITE_DEPTH - 0.04), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - 0.03, 0.07, midZ)) },
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.2, 0.18, 0.16), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.09, -SUITE_DEPTH + 0.12)) },
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.2, 0.18, 0.16), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.09, -0.12)) },
    { geometry: new three.BoxGeometry(0.16, 0.18, SUITE_DEPTH - 0.2), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + 0.12, suiteH - 0.09, midZ)) },
    { geometry: new three.BoxGeometry(0.16, 0.18, SUITE_DEPTH - 0.2), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - 0.12, suiteH - 0.09, midZ)) }
  );

  // Coffered ceiling ribs
  for (const cz of [-3.6, -7.25, -10.9]) {
    moldingParts.push({
      geometry: new three.BoxGeometry(SUITE_WIDTH - 0.4, 0.18, 0.26),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.09, cz)),
    });
  }
  for (const cx of [-3.35, 3.35]) {
    moldingParts.push({
      geometry: new three.BoxGeometry(0.26, 0.18, SUITE_DEPTH - 0.4),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, cx, suiteH - 0.09, midZ)),
    });
  }

  // Brushed gold chair-rail + lower dado & upper gallery wainscoting frames
  const frontLeftSpan = Math.max(0.2, doorLocalXInSuite - 0.92 - (-halfW + 0.05));
  const frontRightSpan = Math.max(0.2, halfW - 0.05 - (doorLocalXInSuite + 0.92));
  goldTrimParts.push(
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.06, 0.075, 0.075), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, dadoH, -SUITE_DEPTH + 0.045)) },
    { geometry: new three.BoxGeometry(0.075, 0.075, SUITE_DEPTH - 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + 0.045, dadoH, midZ)) },
    { geometry: new three.BoxGeometry(0.075, 0.075, SUITE_DEPTH - 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - 0.045, dadoH, midZ)) },
    { geometry: new three.BoxGeometry(frontLeftSpan, 0.075, 0.075), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + 0.05 + frontLeftSpan * 0.5, dadoH, -0.02)) },
    { geometry: new three.BoxGeometry(frontRightSpan, 0.075, 0.075), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - 0.05 - frontRightSpan * 0.5, dadoH, -0.02)) }
  );

  for (const slot of MEMORY_GALLERY_LOCAL_SLOTS) {
    // Upper bay + lower dado gold trim centered cleanly on each frame column
    pushGoldWallFrame(slot.lx, 2.34, slot.lz, slot.lRotY, 2.35, 2.48);
    pushGoldWallFrame(slot.lx, 0.52, slot.lz, slot.lRotY, 2.35, 0.62);
  }
  // Wall 4 Video Bay sculpted gold wainscoting trims
  pushGoldWallFrame(MEMORY_VIDEO_LOCAL_SLOT.lx, 2.48, MEMORY_VIDEO_LOCAL_SLOT.lz, MEMORY_VIDEO_LOCAL_SLOT.lRotY, 5.1, 2.74);
  pushGoldWallFrame(MEMORY_VIDEO_LOCAL_SLOT.lx, 0.52, -4.4, MEMORY_VIDEO_LOCAL_SLOT.lRotY, 2.6, 0.62);
  pushGoldWallFrame(MEMORY_VIDEO_LOCAL_SLOT.lx, 0.52, -7.25, MEMORY_VIDEO_LOCAL_SLOT.lRotY, 2.6, 0.62);
  pushGoldWallFrame(MEMORY_VIDEO_LOCAL_SLOT.lx, 0.52, -10.1, MEMORY_VIDEO_LOCAL_SLOT.lRotY, 2.6, 0.62);

  // Room outer perimeter wall obstacles
  const leftCheekW = Math.max(0.2, doorLocalXInSuite - 0.86 - -halfW);
  const rightCheekW = Math.max(0.2, halfW - (doorLocalXInSuite + 0.86));
  obstacleParts.push(
    { geometry: new three.BoxGeometry(SUITE_WIDTH + 0.4, suiteH, 0.36), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH * 0.5, -SUITE_DEPTH - 0.05)) },
    { geometry: new three.BoxGeometry(0.36, suiteH, SUITE_DEPTH + 0.4), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW - 0.05, suiteH * 0.5, midZ)) },
    { geometry: new three.BoxGeometry(0.36, suiteH, SUITE_DEPTH + 0.4), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW + 0.05, suiteH * 0.5, midZ)) },
    { geometry: new three.BoxGeometry(leftCheekW, suiteH, 0.36), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + leftCheekW * 0.5, suiteH * 0.5, -0.08)) },
    { geometry: new three.BoxGeometry(rightCheekW, suiteH, 0.36), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - rightCheekW * 0.5, suiteH * 0.5, -0.08)) }
  );

  // Sparkling Central Royal Crystal Chandelier
  brassParts.push(
    { geometry: new three.CylinderGeometry(0.04, 0.04, 0.7, 10), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.35, midZ)) },
    { geometry: new three.TorusGeometry(1.02, 0.045, 8, 22), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.86, midZ, 0, Math.PI * 0.5)) },
    { geometry: new three.TorusGeometry(0.58, 0.032, 6, 16), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 1.24, midZ, 0, Math.PI * 0.5)) }
  );
  for (let k = 0; k < 10; k += 1) {
    const a = (k / 10) * Math.PI * 2;
    coveParts.push({
      geometry: new three.OctahedronGeometry(0.08, 0),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, Math.cos(a) * 1.02, suiteH - 0.76, midZ + Math.sin(a) * 1.02)),
    });
    crystalParts.push({
      geometry: new three.OctahedronGeometry(0.1, 0),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, Math.cos(a) * 1.02, suiteH - 1.04, midZ + Math.sin(a) * 1.02, 0, 0, 0, 0.7, 1.9, 0.7)),
    });
  }
  crystalParts.push({
    geometry: new three.OctahedronGeometry(0.15, 0),
    matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 1.54, midZ, 0, 0, 0, 0.85, 1.95, 0.85)),
  });

  // Grand Museum Carpet & Entry Sofa Island (centered safely at x=0, z=-6.2..-7.8 with wide perimeter aisles)
  rugParts.push({
    geometry: new three.BoxGeometry(9.6, 0.018, 10.6),
    matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.009, midZ)),
  });

  // Plush Royal Entry Sofa facing Feature Wall (-Z)
  const sofaZ = -6.05;
  walnutParts.push({
    geometry: new three.BoxGeometry(2.65, 0.14, 1.02),
    matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.14, sofaZ)),
  });
  velvetEmeraldParts.push(
    { geometry: new three.BoxGeometry(2.38, 0.2, 0.84), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.31, sofaZ - 0.06)) },
    { geometry: new three.BoxGeometry(2.44, 0.58, 0.24), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.58, sofaZ + 0.34)) },
    { geometry: new three.BoxGeometry(0.22, 0.38, 0.9), matrix: suiteOriginMat.clone().multiply(composeMat(three, -1.18, 0.4, sofaZ - 0.02)) },
    { geometry: new three.BoxGeometry(0.22, 0.38, 0.9), matrix: suiteOriginMat.clone().multiply(composeMat(three, 1.18, 0.4, sofaZ - 0.02)) }
  );
  // Burgundy velvet decorative throw cushions on sofa
  velvetRoseParts.push(
    { geometry: new three.BoxGeometry(0.36, 0.32, 0.16), matrix: suiteOriginMat.clone().multiply(composeMat(three, -0.78, 0.52, sofaZ + 0.15, 0.22, -0.18)) },
    { geometry: new three.BoxGeometry(0.36, 0.32, 0.16), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0.78, 0.52, sofaZ + 0.15, -0.22, -0.18)) }
  );

  // Brass & Marble Coffee Table ahead of Sofa (z = -7.65)
  const tableZ = -7.65;
  carraraParts.push({
    geometry: new three.BoxGeometry(1.75, 0.06, 0.95),
    matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.44, tableZ)),
  });
  brassParts.push({
    geometry: new three.BoxGeometry(1.8, 0.04, 1.0),
    matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.4, tableZ)),
  });
  for (const lx of [-0.78, 0.78]) {
    for (const lz of [tableZ - 0.4, tableZ + 0.4]) {
      brassParts.push({
        geometry: new three.BoxGeometry(0.05, 0.4, 0.05),
        matrix: suiteOriginMat.clone().multiply(composeMat(three, lx, 0.2, lz)),
      });
    }
  }
  brassParts.push({
    geometry: new three.CylinderGeometry(0.11, 0.07, 0.14, 12),
    matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.54, tableZ)),
  });
  coveParts.push({
    geometry: new three.SphereGeometry(0.06, 8, 6),
    matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.63, tableZ)),
  });

  // Sofa & Table shadows & central obstacle block (clear >3.4m walkways all around!)
  pushShadow(0, 0.022, sofaZ, 3.0, 1.38, 0, 1, 0.5);
  pushShadow(0, 0.022, tableZ, 2.15, 1.3, 0, 1, 0.44);
  obstacleParts.push({
    geometry: new three.BoxGeometry(2.85, 1.2, 2.95),
    matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.6, -6.85)),
  });

  // 4 Corner Hammered Brass Gamla Planters (clear of wall frame lines)
  const pushPlanter = (lx: number, lz: number) => {
    const baseMat = suiteOriginMat.clone().multiply(composeMat(three, lx, 0, lz));
    brassParts.push(
      { geometry: new three.CylinderGeometry(0.3, 0.2, 0.42, 10, 1), matrix: baseMat.clone().multiply(composeMat(three, 0, 0.21, 0)) },
      { geometry: new three.TorusGeometry(0.3, 0.028, 6, 12), matrix: baseMat.clone().multiply(composeMat(three, 0, 0.42, 0, 0, Math.PI * 0.5)) }
    );
    for (let f = 0; f < 8; f += 1) {
      const ang = (f / 8) * Math.PI * 2;
      const tilt = 0.42 + (f % 3) * 0.16;
      const frondGeo = new three.ConeGeometry(0.13, 0.86, 4);
      frondGeo.translate(0, 0.43, 0);
      palmParts.push({
        geometry: frondGeo,
        matrix: baseMat.clone().multiply(composeMat(three, Math.cos(ang) * 0.09, 0.4, Math.sin(ang) * 0.09, ang, tilt)),
      });
    }
    pushShadow(lx, 0.012, lz, 0.96, 0.96, 0, 0, 0.44);
  };
  pushPlanter(-5.8, -13.6);
  pushPlanter(5.8, -13.6);
  pushPlanter(-5.8, -1.35);
  pushPlanter(5.8, -1.35);

  // ---------------------------------------------------------------------------
  // 12 Single-Row Eye-Level Golden Couple Frames across 3 Walls + Spotlight Bars
  // ---------------------------------------------------------------------------
  let activeManifest: MemoryGalleryManifest = DEFAULT_MEMORY_GALLERY_MANIFEST;
  const initialEntries = flattenMemoryFrames(activeManifest);

  const artQuadGeo = new three.PlaneGeometry(1, 1);
  const tapBoxGeo = new three.BoxGeometry(1, 1, 1);
  const wallTapHitMat = new three.MeshBasicMaterial();
  const frameGoldParts: MergeGeometryPart[] = [];
  const highlightRimGeo = new three.RingGeometry(0.7, 0.78, 4);
  const highlightMeshes = new Map<string, { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }>();

  interface FrameRuntimeRecord {
    readonly id: string;
    readonly slotIndex: number;
    readonly tapTargetId: string;
    readonly worldPos: readonly [number, number, number];
    readonly rotY: number;
    readonly scrollAnchorPos: readonly [number, number, number];
    readonly artMat: THREE.MeshStandardMaterial;
    readonly entryGetter: () => MemoryPhotoFrameEntry;
    imagePath: string;
  }

  const frameRecords: FrameRuntimeRecord[] = [];
  const wallTapHitMeshes: THREE.Mesh[] = [];
  const wallTapTargets: WallTapTargetSpec[] = [];
  const loadedTexturePaths = new Set<string>();
  const artworkMaterials: THREE.MeshStandardMaterial[] = [];

  for (let i = 0; i < MEMORY_GALLERY_LOCAL_SLOTS.length; i += 1) {
    const slot = MEMORY_GALLERY_LOCAL_SLOTS[i]!;
    const initEntry = initialEntries[i]!;
    const frameMat = suiteOriginMat
      .clone()
      .multiply(composeMat(three, slot.lx, slot.ly, slot.lz, slot.lRotY));

    const worldCenter = new three.Vector3(0, 0, 0).applyMatrix4(frameMat);
    const worldRotY = door.rotY + slot.lRotY;
    const w = slot.width;
    const h = slot.height;
    const frameThick = 0.085;
    const frameDepth = 0.065;

    // Ornate carved outer gold border (4 rails)
    frameGoldParts.push(
      { geometry: new three.BoxGeometry(w + frameThick * 2, frameThick, frameDepth), matrix: frameMat.clone().multiply(composeMat(three, 0, h * 0.5 + frameThick * 0.5, frameDepth * 0.5)) },
      { geometry: new three.BoxGeometry(w + frameThick * 2, frameThick, frameDepth), matrix: frameMat.clone().multiply(composeMat(three, 0, -h * 0.5 - frameThick * 0.5, frameDepth * 0.5)) },
      { geometry: new three.BoxGeometry(frameThick, h, frameDepth), matrix: frameMat.clone().multiply(composeMat(three, -w * 0.5 - frameThick * 0.5, 0, frameDepth * 0.5)) },
      { geometry: new three.BoxGeometry(frameThick, h, frameDepth), matrix: frameMat.clone().multiply(composeMat(three, w * 0.5 + frameThick * 0.5, 0, frameDepth * 0.5)) }
    );

    // Ornate brass museum picture-light directly above frame
    brassParts.push(
      { geometry: new three.BoxGeometry(0.14, 0.055, 0.24), matrix: frameMat.clone().multiply(composeMat(three, 0, h * 0.5 + 0.2, 0.12)) },
      { geometry: new three.BoxGeometry(w * 0.7, 0.048, 0.075), matrix: frameMat.clone().multiply(composeMat(three, 0, h * 0.5 + 0.19, 0.25, 0, 0.34)) }
    );
    coveParts.push({
      geometry: new three.BoxGeometry(w * 0.64, 0.025, 0.042),
      matrix: frameMat.clone().multiply(composeMat(three, 0, h * 0.5 + 0.165, 0.245, 0, 0.34)),
    });

    // Museum matte-varnish inset (no milky reflective glass glare over artwork)
    matteBoardParts.push({
      geometry: new three.BoxGeometry(w, h, 0.016),
      matrix: frameMat.clone().multiply(composeMat(three, 0, 0, 0.01)),
    });

    // Artwork Quad Material (rich vivid museum contrast under picture lights)
    const artTex = pbrLib.acquireFrameTexture(initEntry.imageUrl);
    loadedTexturePaths.add(initEntry.imageUrl);
    const artMat = new three.MeshStandardMaterial({
      map: artTex,
      emissiveMap: artTex,
      emissive: 0xffffff,
      emissiveIntensity: initEntry.isFuturePlaceholder ? 0.34 : 0.28,
      roughness: 0.72,
      metalness: 0.0,
      envMapIntensity: 0.08,
    });
    artworkMaterials.push(artMat);

    const artMesh = new three.Mesh(artQuadGeo, artMat);
    const q = new three.Quaternion().setFromEuler(new three.Euler(0, worldRotY, 0, 'YXZ'));
    artMesh.position.set(0, 0, 0.022).applyQuaternion(q).add(worldCenter);
    artMesh.rotation.y = worldRotY;
    artMesh.scale.set(w - 0.12, h - 0.12, 1);
    artMesh.frustumCulled = false;
    group.add(artMesh);

    // Subtle warm golden proximity highlight ring around outer border
    const hlMat = new three.MeshBasicMaterial({
      color: 0xffdf7a,
      transparent: true,
      opacity: 0.0,
      side: three.DoubleSide,
      depthWrite: false,
    });
    const hlGeom = new three.RingGeometry(0.495, 0.525, 4);
    hlGeom.rotateZ(Math.PI * 0.25);
    const hlMesh = new three.Mesh(hlGeom, hlMat);
    hlMesh.position.set(0, 0, 0.072).applyQuaternion(q).add(worldCenter);
    hlMesh.rotation.y = worldRotY;
    hlMesh.scale.set((w + frameThick * 2.15) * Math.SQRT2, (h + frameThick * 2.15) * Math.SQRT2, 1);
    hlMesh.frustumCulled = false;
    highlightMeshes.set(slot.id, { mesh: hlMesh, mat: hlMat });
    group.add(hlMesh);

    const tapTargetId = `room-${door.actId}-${slot.id}`;
    const hitMesh = new three.Mesh(tapBoxGeo, wallTapHitMat);
    hitMesh.position.copy(worldCenter);
    hitMesh.rotation.y = worldRotY;
    hitMesh.scale.set(w + 0.35, h + 0.35, 0.55);
    hitMesh.visible = false;
    hitMesh.userData.tapTargetId = tapTargetId;
    hitMesh.userData.memoryFrameId = slot.id;
    hitMesh.userData.memoryAction = 'frame-tap';
    hitMesh.updateMatrixWorld(true);
    wallTapHitMeshes.push(hitMesh);

    const normalX = Math.sin(worldRotY);
    const normalZ = Math.cos(worldRotY);
    const standDist = 2.02;
    wallTapTargets.push({
      targetId: tapTargetId,
      kind: 'frame',
      actId: door.actId,
      titleUrdu: initEntry.titleUrdu,
      floorY: worldRoomFloorY,
      standPos: [
        worldCenter.x + normalX * standDist,
        worldRoomFloorY,
        worldCenter.z + normalZ * standDist,
      ],
      targetPos: [worldCenter.x, worldCenter.y, worldCenter.z],
      lookYawRad: Math.atan2(normalX, normalZ),
      lookPitchRad: Math.atan2(1.44 - (worldRoomFloorY + EYE_HEIGHT_M), standDist),
      roomFloorY: worldRoomFloorY,
    });

    const scrollLocalVec = new three.Vector3(0, -h * 0.5 - 0.11, 0.052).applyMatrix4(frameMat);
    frameRecords.push({
      id: slot.id,
      slotIndex: i,
      tapTargetId,
      worldPos: [worldCenter.x, worldCenter.y, worldCenter.z],
      rotY: worldRotY,
      scrollAnchorPos: [scrollLocalVec.x, scrollLocalVec.y, scrollLocalVec.z],
      artMat,
      entryGetter: () => flattenMemoryFrames(activeManifest)[i] ?? initEntry,
      imagePath: initEntry.imageUrl,
    });
  }

  // ---------------------------------------------------------------------------
  // Wall 4 Monumental 3D Carved-Gold Video Frame (THREE.VideoTexture + Fallback)
  // ---------------------------------------------------------------------------
  const vSlot = MEMORY_VIDEO_LOCAL_SLOT;
  const videoMatMatrix = suiteOriginMat
    .clone()
    .multiply(composeMat(three, vSlot.lx, vSlot.ly, vSlot.lz, vSlot.lRotY));
  const videoWorldCenter = new three.Vector3(0, 0, 0).applyMatrix4(videoMatMatrix);
  const videoWorldRotY = door.rotY + vSlot.lRotY;
  const vw = vSlot.width;
  const vh = vSlot.height;
  const vBorder = 0.12;
  const vDepth = 0.1;

  frameGoldParts.push(
    { geometry: new three.BoxGeometry(vw + vBorder * 2, vBorder, vDepth), matrix: videoMatMatrix.clone().multiply(composeMat(three, 0, vh * 0.5 + vBorder * 0.5, vDepth * 0.5)) },
    { geometry: new three.BoxGeometry(vw + vBorder * 2, vBorder, vDepth), matrix: videoMatMatrix.clone().multiply(composeMat(three, 0, -vh * 0.5 - vBorder * 0.5, vDepth * 0.5)) },
    { geometry: new three.BoxGeometry(vBorder, vh, vDepth), matrix: videoMatMatrix.clone().multiply(composeMat(three, -vw * 0.5 - vBorder * 0.5, 0, vDepth * 0.5)) },
    { geometry: new three.BoxGeometry(vBorder, vh, vDepth), matrix: videoMatMatrix.clone().multiply(composeMat(three, vw * 0.5 + vBorder * 0.5, 0, vDepth * 0.5)) }
  );
  // Triple gallery spotlight bar overhead above 4th-wall video frame
  brassParts.push(
    { geometry: new three.BoxGeometry(0.18, 0.06, 0.28), matrix: videoMatMatrix.clone().multiply(composeMat(three, -0.95, vh * 0.5 + 0.24, 0.14)) },
    { geometry: new three.BoxGeometry(0.18, 0.06, 0.28), matrix: videoMatMatrix.clone().multiply(composeMat(three, 0, vh * 0.5 + 0.24, 0.14)) },
    { geometry: new three.BoxGeometry(0.18, 0.06, 0.28), matrix: videoMatMatrix.clone().multiply(composeMat(three, 0.95, vh * 0.5 + 0.24, 0.14)) },
    { geometry: new three.BoxGeometry(vw * 0.86, 0.055, 0.09), matrix: videoMatMatrix.clone().multiply(composeMat(three, 0, vh * 0.5 + 0.22, 0.28, 0, 0.34)) }
  );
  coveParts.push({
    geometry: new three.BoxGeometry(vw * 0.8, 0.03, 0.048),
    matrix: videoMatMatrix.clone().multiply(composeMat(three, 0, vh * 0.5 + 0.195, 0.275, 0, 0.34)),
  });
  matteBoardParts.push({
    geometry: new three.BoxGeometry(vw, vh, 0.02),
    matrix: videoMatMatrix.clone().multiply(composeMat(three, 0, 0, 0.01)),
  });

  // Animated Fallback CanvasTexture + Live HTMLVideoElement + THREE.VideoTexture
  const fallbackVideoCanvas =
    typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (fallbackVideoCanvas) {
    fallbackVideoCanvas.width = 768;
    fallbackVideoCanvas.height = 460;
    drawVideoFallbackFrame(
      fallbackVideoCanvas,
      activeManifest.videoSlides[0]!,
      0,
      0,
      activeManifest.videoSlides.length
    );
  }
  const fallbackVideoTex: THREE.Texture = fallbackVideoCanvas
    ? new three.CanvasTexture(fallbackVideoCanvas)
    : new three.DataTexture(new Uint8Array([24, 52, 62, 255]), 1, 1, three.RGBAFormat);
  fallbackVideoTex.colorSpace = three.SRGBColorSpace;
  fallbackVideoTex.needsUpdate = true;

  let videoElement: HTMLVideoElement | null = null;
  let videoTexture: THREE.VideoTexture | null = null;
  let videoElementPlaying = false;
  let videoFrameReady = false;
  let videoSlideIndex = 0;
  let nearVideoWall = false;
  let videoPlayingState = false;
  let lastFallbackDrawSec = -1;

  if (typeof document !== 'undefined') {
    const vid = document.createElement('video');
    vid.playsInline = true;
    vid.muted = true;
    vid.loop = true;
    vid.preload = 'auto';
    vid.crossOrigin = 'anonymous';
    vid.src = activeManifest.videoSlides[0]!.videoUrl;
    vid.addEventListener('canplay', () => {
      videoFrameReady = true;
    });
    vid.addEventListener('loadeddata', () => {
      videoFrameReady = true;
    });
    videoElement = vid;

    const vTex = new three.VideoTexture(vid);
    vTex.colorSpace = three.SRGBColorSpace;
    vTex.minFilter = three.LinearFilter;
    vTex.magFilter = three.LinearFilter;
    vTex.generateMipmaps = false;
    videoTexture = vTex;
  }

  const videoScreenMat = new three.MeshBasicMaterial({
    map: fallbackVideoTex,
  });
  const videoScreenMesh = new three.Mesh(artQuadGeo, videoScreenMat);
  const vQuat = new three.Quaternion().setFromEuler(new three.Euler(0, videoWorldRotY, 0, 'YXZ'));
  videoScreenMesh.position.set(0, 0, 0.032).applyQuaternion(vQuat).add(videoWorldCenter);
  videoScreenMesh.rotation.y = videoWorldRotY;
  videoScreenMesh.scale.set(vw - 0.14, vh - 0.14, 1);
  videoScreenMesh.frustumCulled = false;
  group.add(videoScreenMesh);

  // Sculpted 3D Prev / Next slide control plaques flanking the Video Frame
  const prevCanvas = drawChevronButtonCanvas('prev');
  const nextCanvas = drawChevronButtonCanvas('next');
  const prevBtnTex: THREE.Texture = prevCanvas
    ? new three.CanvasTexture(prevCanvas)
    : new three.DataTexture(new Uint8Array([245, 214, 132, 255]), 1, 1, three.RGBAFormat);
  const nextBtnTex: THREE.Texture = nextCanvas
    ? new three.CanvasTexture(nextCanvas)
    : new three.DataTexture(new Uint8Array([245, 214, 132, 255]), 1, 1, three.RGBAFormat);
  prevBtnTex.colorSpace = three.SRGBColorSpace;
  nextBtnTex.colorSpace = three.SRGBColorSpace;

  const prevBtnMat = new three.MeshBasicMaterial({ map: prevBtnTex, transparent: true });
  const nextBtnMat = new three.MeshBasicMaterial({ map: nextBtnTex, transparent: true });
  const slideBtnGeo = new three.PlaneGeometry(0.68, 0.34);

  const prevBtnMesh = new three.Mesh(slideBtnGeo, prevBtnMat);
  prevBtnMesh.position.set(-(vw * 0.5 + 0.48), 0, 0.05).applyMatrix4(videoMatMatrix);
  prevBtnMesh.rotation.y = videoWorldRotY;
  prevBtnMesh.userData.memoryAction = 'video-prev';
  prevBtnMesh.frustumCulled = false;

  const nextBtnMesh = new three.Mesh(slideBtnGeo, nextBtnMat);
  nextBtnMesh.position.set(vw * 0.5 + 0.48, 0, 0.05).applyMatrix4(videoMatMatrix);
  nextBtnMesh.rotation.y = videoWorldRotY;
  nextBtnMesh.userData.memoryAction = 'video-next';
  nextBtnMesh.frustumCulled = false;

  group.add(prevBtnMesh, nextBtnMesh);

  const videoTapTargetId = `room-${door.actId}-video`;
  const videoHitMesh = new three.Mesh(tapBoxGeo, wallTapHitMat);
  videoHitMesh.position.copy(videoWorldCenter);
  videoHitMesh.rotation.y = videoWorldRotY;
  videoHitMesh.scale.set(vw + 0.45, vh + 0.45, 0.65);
  videoHitMesh.visible = false;
  videoHitMesh.userData.tapTargetId = videoTapTargetId;
  videoHitMesh.userData.memoryAction = 'video-frame-tap';
  videoHitMesh.updateMatrixWorld(true);
  wallTapHitMeshes.push(videoHitMesh, prevBtnMesh, nextBtnMesh);

  const vNormX = Math.sin(videoWorldRotY);
  const vNormZ = Math.cos(videoWorldRotY);
  const vStandDist = 2.85;
  wallTapTargets.push({
    targetId: videoTapTargetId,
    kind: 'frame',
    actId: door.actId,
    titleUrdu: 'چلتی یادوں کا پردہ',
    floorY: worldRoomFloorY,
    standPos: [
      videoWorldCenter.x + vNormX * vStandDist,
      worldRoomFloorY,
      videoWorldCenter.z + vNormZ * vStandDist,
    ],
    targetPos: [videoWorldCenter.x, videoWorldCenter.y, videoWorldCenter.z],
    lookYawRad: Math.atan2(vNormX, vNormZ),
    lookPitchRad: Math.atan2(1.56 - (worldRoomFloorY + EYE_HEIGHT_M), vStandDist),
    roomFloorY: worldRoomFloorY,
  });

  const videoScrollAnchorPos = new three.Vector3(0, -vh * 0.5 - 0.16, 0.055).applyMatrix4(
    videoMatMatrix
  );

  // Shared Option-B Royal Silk Scroll mounted dynamically beneath active photo frame OR 4th-wall video frame
  const silkScroll: RoyalSilkScrollHandle = createRoyalSilkScroll(three);
  group.add(silkScroll.group);
  for (const scrollHit of silkScroll.getInteractiveHitMeshes()) {
    wallTapHitMeshes.push(scrollHit as THREE.Mesh);
  }

  // Merge static gallery geometries cleanly
  const addMerged = (parts: MergeGeometryPart[], mat: THREE.Material) => {
    if (parts.length === 0) return null;
    const mesh = new three.Mesh(mergeStaticGeometries(three, parts), mat);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    group.add(mesh);
    return mesh;
  };
  const trackedGeometries: THREE.BufferGeometry[] = [];
  const track = (m: THREE.Mesh | null) => {
    if (m) trackedGeometries.push(m.geometry);
  };

  // Luminous pearl-ivory & warm champagne-cream gallery walls (#faf6ee / #f6efe2) + brushed gold trims (#dbb656)
  const memoryWallMat = new three.MeshStandardMaterial({
    color: 0xfaf6ee,
    map: (materials.creamMarbleWall as THREE.MeshStandardMaterial).map ?? null,
    roughness: 0.56,
    metalness: 0.02,
    envMapIntensity: 0.68,
  });
  const memoryCeilingMat = new three.MeshStandardMaterial({
    color: 0xfdf9f2,
    roughness: 0.6,
    metalness: 0.02,
    envMapIntensity: 0.55,
  });
  const memoryGoldTrimMat = new three.MeshStandardMaterial({
    color: 0xdbb656,
    roughness: 0.24,
    metalness: 0.88,
    envMapIntensity: 1.65,
  });

  track(addMerged(wallParts, memoryWallMat));
  track(addMerged(ceilingParts, memoryCeilingMat));
  track(addMerged(moldingParts, materials.ivoryMolding));
  track(addMerged(goldTrimParts, memoryGoldTrimMat));
  track(addMerged(frameGoldParts, materials.mirrorGoldBrass));
  track(addMerged(matteBoardParts, materials.ivoryMolding));
  track(addMerged(glassParts, materials.photoFrameGlassMat));
  track(addMerged(carraraParts, materials.brightStairMarble));
  track(addMerged(floorParts, materials.inlaidFloorMarble));
  track(addMerged(rugParts, materials.persianCarpet));
  track(addMerged(walnutParts, materials.carvedWalnut));
  track(addMerged(velvetEmeraldParts, materials.velvetEmerald));
  track(addMerged(velvetRoseParts, materials.velvetRose));
  track(addMerged(brassParts, materials.brushedBrass));
  track(addMerged(coveParts, materials.coveLightEmissive));
  track(addMerged(crystalParts, materials.chandelierCrystal));
  track(addMerged(palmParts, materials.palmFoliageMat));

  const contactShadowGeo = createRoomContactShadowsGeo(three, shadowSpecs);
  if (shadowSpecs.length > 0) {
    const contactMesh = new three.Mesh(contactShadowGeo, materials.contactShadowMat);
    contactMesh.frustumCulled = false;
    contactMesh.renderOrder = 1;
    group.add(contactMesh);
  }
  trackedGeometries.push(contactShadowGeo);

  // Carved Room-Local Exit Door Shutters + Brass Hardware
  const ds = door.scale;
  const shutterGeo = createCarvedDoorLeafGeometry(three, 0.76 * ds, 2.84 * ds, 0.12 * ds);
  shutterGeo.translate(0.38 * ds, 1.42 * ds, 0);
  const leftExitLeaf = new three.Mesh(shutterGeo, materials.mahoganyDoorMat);
  const rightExitGeo = createCarvedDoorLeafGeometry(three, 0.76 * ds, 2.84 * ds, 0.12 * ds);
  rightExitGeo.translate(-0.38 * ds, 1.42 * ds, 0);
  const rightExitLeaf = new three.Mesh(rightExitGeo, materials.mahoganyDoorMat);
  const hardwareGeo = createDoorHardwareGeometry(three);
  const leftHardware = new three.Mesh(hardwareGeo, materials.mirrorGoldBrass);
  leftHardware.position.set(0.62 * ds, 1.2 * ds, 0);
  leftHardware.scale.setScalar(ds);
  leftExitLeaf.add(leftHardware);
  const rightHardware = new three.Mesh(hardwareGeo, materials.mirrorGoldBrass);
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

  const roomExitHitMesh = new three.Mesh(tapBoxGeo, wallTapHitMat);
  roomExitHitMesh.position.set(door.x - sinD * (0.36 * ds), door.yBase + 1.65 * ds, door.z - cosD * (0.36 * ds));
  roomExitHitMesh.rotation.y = door.rotY;
  roomExitHitMesh.scale.set(2.2, 3.3, 0.9);
  roomExitHitMesh.userData.roomExitDoorActId = door.actId;
  roomExitHitMesh.updateMatrixWorld(true);
  wallTapHitMeshes.push(roomExitHitMesh);

  // Luminous High-Contrast Memory Gallery Illumination (physical decay = 2.0)
  const roomShadowSize = options?.shadowMapSize ?? 1024;
  vTmp.set(0, suiteH - 1.0, midZ).applyMatrix4(suiteOriginMat);
  const roomLight = new three.PointLight(0xfff0d2, 86, 36, 2.0);
  roomLight.position.set(vTmp.x, vTmp.y, vTmp.z);
  roomLight.castShadow = false;
  roomLight.shadow.mapSize.set(roomShadowSize, roomShadowSize);

  const roomFillHemi = new three.HemisphereLight(0xfffdf8, 0xe8dac2, 1.05);
  vTmp.set(-halfW * 0.45, suiteH - 1.4, -SUITE_DEPTH * 0.72).applyMatrix4(suiteOriginMat);
  const roomAccentLight = new three.PointLight(0xffe6ba, 36, 26, 2.0);
  roomAccentLight.position.set(vTmp.x, vTmp.y, vTmp.z);
  roomAccentLight.castShadow = false;
  const roomLightsGroup = new three.Group();
  roomLightsGroup.add(roomLight, roomFillHemi, roomAccentLight);
  group.add(roomLightsGroup);

  function setLightsVisible(visible: boolean): void {
    roomLightsGroup.visible = visible;
    roomLight.visible = visible;
    roomFillHemi.visible = visible;
    roomAccentLight.visible = visible;
  }

  const colliderDummyMat = new three.MeshBasicMaterial();
  const walkableMesh = new three.Mesh(mergeStaticGeometries(three, walkableParts), colliderDummyMat);
  walkableMesh.position.y = floorOffsetY;
  walkableMesh.updateMatrixWorld(true);
  const obstacleMesh = new three.Mesh(mergeStaticGeometries(three, obstacleParts), colliderDummyMat);
  obstacleMesh.position.y = floorOffsetY;
  obstacleMesh.updateMatrixWorld(true);

  // Dynamic Runtime State & JSON Loading (`/data/memory-gallery.json`)
  let manifestLoaded = false;
  let openScrollFrameId: string | null = null;
  let nearFrameId: string | null = null;
  let nearFrameTitleUrdu: string | null = null;

  function applyUpdatedManifest(next: MemoryGalleryManifest): void {
    activeManifest = next;
    const entries = flattenMemoryFrames(next);
    for (let i = 0; i < frameRecords.length; i += 1) {
      const rec = frameRecords[i]!;
      const entry = entries[i];
      if (!entry) continue;
      if (entry.imageUrl !== rec.imagePath) {
        const nextTex = pbrLib.acquireFrameTexture(entry.imageUrl);
        loadedTexturePaths.add(entry.imageUrl);
        rec.artMat.map = nextTex;
        rec.artMat.emissiveMap = nextTex;
        rec.artMat.needsUpdate = true;
        rec.imagePath = entry.imageUrl;
      }
      const targetSpec = wallTapTargets.find((t) => t.targetId === rec.tapTargetId);
      if (targetSpec) {
        (targetSpec as { titleUrdu: string }).titleUrdu = entry.titleUrdu;
      }
    }
  }

  function ensureManifestLoaded(): void {
    if (manifestLoaded || typeof fetch !== 'function') return;
    manifestLoaded = true;
    void fetch('/data/memory-gallery.json', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json) {
          applyUpdatedManifest(normalizeMemoryGalleryManifest(json));
        }
      })
      .catch(() => {});
  }

  function startVideoPlayback(shouldDuck: boolean): void {
    videoPlayingState = true;
    if (videoElement) {
      videoElement.muted = !shouldDuck;
      const playPromise = videoElement.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          if (videoElement) {
            videoElement.muted = true;
            void videoElement.play().catch(() => {});
          }
        });
      }
      videoElementPlaying = true;
    }
  }

  function pauseVideoPlayback(): void {
    videoPlayingState = false;
    if (videoElement && videoElementPlaying) {
      videoElement.pause();
      videoElementPlaying = false;
    }
  }

  function openVideoSyncedScroll(): void {
    const slides = activeManifest.videoSlides;
    const slide = slides[videoSlideIndex % slides.length]!;
    openScrollFrameId = 'video-wall';
    silkScroll.openForContent(
      {
        entryKey: `video:${slide.id}:${videoSlideIndex}`,
        dateUrdu: slide.dateUrdu,
        titleUrdu: slide.titleUrdu,
        storyUrdu: slide.storyUrdu,
        shayariUrdu: slide.shayariUrdu,
      },
      [videoScrollAnchorPos.x, videoScrollAnchorPos.y, videoScrollAnchorPos.z],
      videoWorldRotY,
      true
    );
  }

  function stepVideoSlide(delta: -1 | 1): boolean {
    const slides = activeManifest.videoSlides;
    if (slides.length === 0) return false;
    videoSlideIndex = (videoSlideIndex + delta + slides.length) % slides.length;
    const slide = slides[videoSlideIndex]!;
    videoFrameReady = false;
    if (videoElement) {
      videoElement.pause();
      videoElement.src = slide.videoUrl;
      videoElement.load();
    }
    if (nearVideoWall || videoPlayingState) {
      startVideoPlayback(true);
      openVideoSyncedScroll();
    }
    return true;
  }

  function toggleVideoPlayback(): boolean {
    if (videoPlayingState) {
      pauseVideoPlayback();
      return false;
    }
    startVideoPlayback(true);
    openVideoSyncedScroll();
    return true;
  }

  function openFrameScroll(rec: FrameRuntimeRecord): void {
    const entry = rec.entryGetter();
    openScrollFrameId = rec.id;
    pauseVideoPlayback();
    silkScroll.openForContent(
      {
        entryKey: `frame:${entry.id}`,
        dateUrdu: entry.dateUrdu,
        titleUrdu: entry.titleUrdu,
        storyUrdu: entry.storyUrdu,
        shayariUrdu: entry.shayariUrdu,
      },
      rec.scrollAnchorPos,
      rec.rotY,
      false
    );
  }

  function handleRoomInteract(
    userData: Record<string, unknown>,
    isAutoArrival = false
  ): boolean {
    const action = typeof userData.memoryAction === 'string' ? userData.memoryAction : null;
    const frameId = typeof userData.memoryFrameId === 'string' ? userData.memoryFrameId : null;

    if (action === 'close-scroll') {
      openScrollFrameId = null;
      silkScroll.close();
      return true;
    }
    if (action === 'video-prev') {
      stepVideoSlide(-1);
      return true;
    }
    if (action === 'video-next') {
      stepVideoSlide(1);
      return true;
    }
    if (action === 'video-frame-tap' || userData.tapTargetId === videoTapTargetId) {
      startVideoPlayback(true);
      openVideoSyncedScroll();
      return true;
    }
    if (frameId) {
      if (isAutoArrival) {
        // Two-step flow: Tap from far walks to frame & highlights arrival prompt without instantly opening scroll
        nearFrameId = frameId;
        const rec = frameRecords.find((r) => r.id === frameId);
        nearFrameTitleUrdu = rec?.entryGetter().titleUrdu ?? null;
        return true;
      }
      const rec = frameRecords.find((r) => r.id === frameId);
      if (rec) {
        if (openScrollFrameId === rec.id && silkScroll.isOpen()) {
          openScrollFrameId = null;
          silkScroll.close();
        } else {
          openFrameScroll(rec);
        }
        return true;
      }
    }
    return false;
  }

  function closeActiveScroll(): boolean {
    if (!silkScroll.isOpen()) return false;
    openScrollFrameId = null;
    silkScroll.close();
    return true;
  }

  function getMemoryHudSnapshot(): MemoryGalleryHudSnapshot {
    const slides = activeManifest.videoSlides;
    const activeSlide = slides[videoSlideIndex % Math.max(1, slides.length)];
    return {
      active: true,
      roomTitleUrdu: activeManifest.roomTitleUrdu,
      nearFrameId,
      nearFrameTitleUrdu,
      openScrollFrameId: silkScroll.isOpen() ? openScrollFrameId : null,
      nearVideoWall,
      videoPlaying: videoPlayingState,
      videoSlideIndex,
      videoSlideCount: slides.length,
      videoSlideTitleUrdu: activeSlide?.titleUrdu ?? null,
      videoAudioDucked: videoPlayingState,
    };
  }

  function onRoomEnter(): void {
    ensureManifestLoaded();
  }

  function onRoomExit(): void {
    pauseVideoPlayback();
    nearVideoWall = false;
    nearFrameId = null;
    nearFrameTitleUrdu = null;
    openScrollFrameId = null;
    silkScroll.close();
  }

  function update(
    elapsedSec: number,
    dtSec: number,
    camX: number,
    _camY: number,
    camZ: number,
    canAutoTriggerVideo = true
  ): void {
    void _camY;
    // 1. Detect closest photo frame (<= 2.3m) and softly illuminate border
    let bestFrame: FrameRuntimeRecord | null = null;
    let bestDist = 2.3;
    for (const rec of frameRecords) {
      const dist = Math.hypot(camX - rec.worldPos[0], camZ - rec.worldPos[2]);
      const hl = highlightMeshes.get(rec.id);
      if (hl) {
        const isLit = dist <= 2.3 || (openScrollFrameId === rec.id && silkScroll.isOpen());
        const targetOp = isLit ? 0.65 + 0.25 * Math.sin(elapsedSec * 3.4) : 0;
        hl.mat.opacity += (targetOp - hl.mat.opacity) * Math.min(1, dtSec * 8);
      }
      if (dist <= bestDist) {
        bestDist = dist;
        bestFrame = rec;
      }
    }
    nearFrameId = bestFrame?.id ?? null;
    nearFrameTitleUrdu = bestFrame ? bestFrame.entryGetter().titleUrdu : null;

    // 2. Detect Wall 4 Video Frame proximity: auto-play video & auto-unfurl synced silk scroll!
    const distToVideo = Math.hypot(camX - videoWorldCenter.x, camZ - videoWorldCenter.z);
    if (canAutoTriggerVideo && distToVideo <= 3.9 && !nearVideoWall) {
      nearVideoWall = true;
      startVideoPlayback(true);
      openVideoSyncedScroll();
    } else if (distToVideo > 4.75 && nearVideoWall) {
      nearVideoWall = false;
      pauseVideoPlayback();
      if (openScrollFrameId === 'video-wall') {
        openScrollFrameId = null;
        silkScroll.close();
      }
    }

    // 3. Drive VideoTexture when decoded frames are ready, else render animated gold fallback reel
    const useLiveVideo = Boolean(
      videoElement &&
        videoTexture &&
        videoFrameReady &&
        !videoElement.paused &&
        videoElement.readyState >= 2
    );
    if (useLiveVideo && videoTexture) {
      if (videoScreenMat.map !== videoTexture) {
        videoScreenMat.map = videoTexture;
        videoScreenMat.needsUpdate = true;
      }
    } else {
      if (videoScreenMat.map !== fallbackVideoTex) {
        videoScreenMat.map = fallbackVideoTex;
        videoScreenMat.needsUpdate = true;
      }
      if (
        fallbackVideoCanvas &&
        (lastFallbackDrawSec < 0 || elapsedSec - lastFallbackDrawSec >= 0.065)
      ) {
        lastFallbackDrawSec = elapsedSec;
        const slides = activeManifest.videoSlides;
        const slide = slides[videoSlideIndex % slides.length]!;
        drawVideoFallbackFrame(
          fallbackVideoCanvas,
          slide,
          elapsedSec,
          videoSlideIndex,
          slides.length
        );
        fallbackVideoTex.needsUpdate = true;
      }
    }

    silkScroll.update(dtSec, elapsedSec);
  }

  function setExitDoorOpenProgress(progress: number): void {
    const p = Math.max(0, Math.min(1, progress));
    const swing = p * 1.42;
    leftExitLeaf.rotation.y = door.rotY + swing;
    rightExitLeaf.rotation.y = door.rotY - swing;
  }

  function setExitDoorVisible(visible: boolean): void {
    leftExitLeaf.visible = visible;
    rightExitLeaf.visible = visible;
  }

  function dispose(): void {
    onRoomExit();
    if (videoElement) {
      videoElement.pause();
      videoElement.removeAttribute('src');
      videoElement.load();
      videoElement = null;
    }
    videoTexture?.dispose();
    videoTexture = null;
    fallbackVideoTex.dispose();
    videoScreenMat.dispose();
    prevBtnTex.dispose();
    nextBtnTex.dispose();
    prevBtnMat.dispose();
    nextBtnMat.dispose();
    slideBtnGeo.dispose();
    highlightRimGeo.dispose();
    for (const hl of highlightMeshes.values()) {
      hl.mesh.geometry.dispose();
      hl.mat.dispose();
    }
    silkScroll.dispose();

    for (const geo of trackedGeometries) {
      geo.dispose();
    }
    shutterGeo.dispose();
    rightExitGeo.dispose();
    walkableMesh.geometry.dispose();
    obstacleMesh.geometry.dispose();
    colliderDummyMat.dispose();
    artQuadGeo.dispose();
    tapBoxGeo.dispose();
    wallTapHitMat.dispose();
    roomLight.dispose();
    roomFillHemi.dispose();
    roomAccentLight.dispose();
    memoryWallMat.dispose();
    memoryCeilingMat.dispose();
    memoryGoldTrimMat.dispose();
    for (const m of artworkMaterials) {
      m.map = null;
      m.emissiveMap = null;
      m.dispose();
    }
    for (const imgPath of loadedTexturePaths) {
      pbrLib.releaseFrameTexture(imgPath);
    }
  }

  return {
    actId: door.actId,
    roomId: door.roomId,
    group,
    roomLight,
    floorY: worldRoomFloorY + floorOffsetY,
    getWalkableObjects: () => [walkableMesh],
    getObstacleObjects: () => [obstacleMesh],
    getWallTapHitMeshes: () => [...wallTapHitMeshes, ...(silkScroll.getInteractiveHitMeshes() as THREE.Mesh[])],
    getWallTapTargets: () => wallTapTargets,
    setLightsVisible,
    setExitDoorOpenProgress,
    setExitDoorVisible,
    update,
    handleRoomInteract,
    getMemoryHudSnapshot,
    stepVideoSlide,
    closeActiveScroll,
    toggleVideoPlayback,
    onRoomEnter,
    onRoomExit,
    dispose,
  };
}
