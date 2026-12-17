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
  createCarvedDoorLeafGeometry,
  createDoorHardwareGeometry,
} from '../utils/carved-door-geometry';
import { mergeStaticGeometries, type MergeGeometryPart } from '../utils/geometry-merge';
import {
  computeDynamicVideoFrameDimensions,
  createDynamicRoyalFrame,
  type DynamicRoyalFrameHandle,
} from './dynamic-royal-frame';
import {
  EYE_HEIGHT_M,
  SUITE_DEPTH,
  SUITE_HEIGHT,
  SUITE_LATERAL_OFFSETS,
  SUITE_WIDTH,
  computeSuiteWalkBounds,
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
  options?: { readonly shadowMapSize?: number; readonly maxAnisotropy?: number }
): MansionSingleRoomHandle & { setScrollWarmupVisible?: (visible: boolean) => void } {
  const group = new three.Group();
  group.name = `mansion-suite-${door.roomId}`;
  group.position.y = floorOffsetY;

  const isSideDoor = Math.abs(door.x) > 8.0;
  const suiteH = SUITE_HEIGHT;
  const sinD = Math.sin(door.rotY);
  const cosD = Math.cos(door.rotY);
  const foyerDepth = isSideDoor ? 3.0 : 2.2;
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
  const wainscotPanelParts: MergeGeometryPart[] = [];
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

  // Enclosed vestibule corridor connecting Grand Hall doorway cleanly 2.2m–3.0m into ROOM_2
  const vestibuleLen = foyerDepth;
  const vestibuleCenterZ = -vestibuleLen * 0.5;
  floorParts.push({
    geometry: new three.BoxGeometry(2.3, 0.16, vestibuleLen + 0.25),
    matrix: doorFrameMat.clone().multiply(composeMat(three, 0, -0.08, vestibuleCenterZ)),
  });
  wallParts.push(
    { geometry: new three.BoxGeometry(vestibuleLen + 0.25, 3.55, 0.2), matrix: doorFrameMat.clone().multiply(composeMat(three, -1.18, 1.775, vestibuleCenterZ, Math.PI * 0.5)) },
    { geometry: new three.BoxGeometry(vestibuleLen + 0.25, 3.55, 0.2), matrix: doorFrameMat.clone().multiply(composeMat(three, 1.18, 1.775, vestibuleCenterZ, Math.PI * 0.5)) },
    { geometry: new three.BoxGeometry(2.5, 0.16, vestibuleLen + 0.25), matrix: doorFrameMat.clone().multiply(composeMat(three, 0, 3.63, vestibuleCenterZ)) }
  );
  obstacleParts.push(
    { geometry: new three.BoxGeometry(0.28, 3.55, vestibuleLen + 0.25), matrix: doorFrameMat.clone().multiply(composeMat(three, -1.18, 1.775, vestibuleCenterZ)) },
    { geometry: new three.BoxGeometry(0.28, 3.55, vestibuleLen + 0.25), matrix: doorFrameMat.clone().multiply(composeMat(three, 1.18, 1.775, vestibuleCenterZ)) }
  );
  walkableParts.push({
    geometry: new three.BoxGeometry(2.3, 0.16, vestibuleLen + 1.0),
    matrix: doorFrameMat.clone().multiply(composeMat(three, 0, -0.07, vestibuleCenterZ + 0.2)),
  });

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
  walkableParts.push(
    {
      geometry: new three.BoxGeometry(SUITE_WIDTH, 0.16, SUITE_DEPTH + 0.5),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, -0.08, midZ + 0.15)),
    },
    {
      geometry: new three.BoxGeometry(2.8, 0.16, 2.2),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, doorLocalXInSuite, -0.08, 0.35)),
    }
  );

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

  // Multi-Shade Museum Wainscoting Molding Panels + Warm Silk-Ivory Recessed Inlays across all 4 walls
  const dadoH = 0.70;
  const pushGoldWallFrame = (cx: number, cy: number, cz: number, rotY: number, w: number, h: number) => {
    const t = 0.04;
    const d = 0.036;
    const base = suiteOriginMat.clone().multiply(composeMat(three, cx, cy, cz, rotY));
    wainscotPanelParts.push({
      geometry: new three.BoxGeometry(Math.max(0.1, w - t), Math.max(0.1, h - t), 0.018),
      matrix: base.clone().multiply(composeMat(three, 0, 0, 0.008)),
    });
    goldTrimParts.push(
      { geometry: new three.BoxGeometry(w, t, d), matrix: base.clone().multiply(composeMat(three, 0, h * 0.5, 0.012)) },
      { geometry: new three.BoxGeometry(w, t, d), matrix: base.clone().multiply(composeMat(three, 0, -h * 0.5, 0.012)) },
      { geometry: new three.BoxGeometry(t, h, d), matrix: base.clone().multiply(composeMat(three, -w * 0.5, 0, 0.012)) },
      { geometry: new three.BoxGeometry(t, h, d), matrix: base.clone().multiply(composeMat(three, w * 0.5, 0, 0.012)) }
    );
  };

  // Honed Calacatta marble baseboard plinths + stepped museum crown cornice along all 4 walls
  const frontLeftSpan = Math.max(0.2, doorLocalXInSuite - 0.92 - (-halfW + 0.05));
  const frontRightSpan = Math.max(0.2, halfW - 0.05 - (doorLocalXInSuite + 0.92));
  carraraParts.push(
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.04, 0.16, 0.07), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.08, -SUITE_DEPTH + 0.035)) },
    { geometry: new three.BoxGeometry(0.07, 0.16, SUITE_DEPTH - 0.04), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + 0.035, 0.08, midZ)) },
    { geometry: new three.BoxGeometry(0.07, 0.16, SUITE_DEPTH - 0.04), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - 0.035, 0.08, midZ)) },
    { geometry: new three.BoxGeometry(frontLeftSpan, 0.16, 0.07), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + 0.05 + frontLeftSpan * 0.5, 0.08, -0.025)) },
    { geometry: new three.BoxGeometry(frontRightSpan, 0.16, 0.07), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - 0.05 - frontRightSpan * 0.5, 0.08, -0.025)) }
  );
  // Subtle perimeter corner AO shadow bands along floor baseboards
  pushShadow(0, 0.008, -SUITE_DEPTH + 0.22, SUITE_WIDTH - 0.2, 0.42, 0, 1, 0.26);
  pushShadow(-halfW + 0.22, 0.008, midZ, 0.42, SUITE_DEPTH - 0.2, 0, 1, 0.26);
  pushShadow(halfW - 0.22, 0.008, midZ, 0.42, SUITE_DEPTH - 0.2, 0, 1, 0.26);

  // Multi-profile stepped plaster crown cornice + antique gold cornice bead
  moldingParts.push(
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.12, 0.22, 0.18), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.11, -SUITE_DEPTH + 0.11)) },
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.12, 0.22, 0.18), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.11, -0.11)) },
    { geometry: new three.BoxGeometry(0.18, 0.22, SUITE_DEPTH - 0.12), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + 0.11, suiteH - 0.11, midZ)) },
    { geometry: new three.BoxGeometry(0.18, 0.22, SUITE_DEPTH - 0.12), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - 0.11, suiteH - 0.11, midZ)) },
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.28, 0.1, 0.26), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.05, -SUITE_DEPTH + 0.15)) },
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.28, 0.1, 0.26), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.05, -0.15)) },
    { geometry: new three.BoxGeometry(0.26, 0.1, SUITE_DEPTH - 0.28), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + 0.15, suiteH - 0.05, midZ)) },
    { geometry: new three.BoxGeometry(0.26, 0.1, SUITE_DEPTH - 0.28), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - 0.15, suiteH - 0.05, midZ)) }
  );
  goldTrimParts.push(
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.16, 0.04, 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.24, -SUITE_DEPTH + 0.04)) },
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.16, 0.04, 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.24, -0.04)) },
    { geometry: new three.BoxGeometry(0.06, 0.04, SUITE_DEPTH - 0.16), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + 0.04, suiteH - 0.24, midZ)) },
    { geometry: new three.BoxGeometry(0.06, 0.04, SUITE_DEPTH - 0.16), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - 0.04, suiteH - 0.24, midZ)) }
  );

  // Coffered museum ceiling ribs + recessed warm cove perimeter trim
  for (const cz of [-3.6, -7.25, -10.9]) {
    moldingParts.push({
      geometry: new three.BoxGeometry(SUITE_WIDTH - 0.4, 0.2, 0.28),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.1, cz)),
    });
  }
  for (const cx of [-3.35, 3.35]) {
    moldingParts.push({
      geometry: new three.BoxGeometry(0.28, 0.2, SUITE_DEPTH - 0.4),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, cx, suiteH - 0.1, midZ)),
    });
  }
  coveParts.push(
    { geometry: new three.BoxGeometry(6.4, 0.03, 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.04, -3.76)) },
    { geometry: new three.BoxGeometry(6.4, 0.03, 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.04, -10.74)) },
    { geometry: new three.BoxGeometry(0.06, 0.03, 7.0), matrix: suiteOriginMat.clone().multiply(composeMat(three, -3.19, suiteH - 0.04, midZ)) },
    { geometry: new three.BoxGeometry(0.06, 0.03, 7.0), matrix: suiteOriginMat.clone().multiply(composeMat(three, 3.19, suiteH - 0.04, midZ)) }
  );

  // Brushed gold chair-rail + lower dado wainscoting frames
  goldTrimParts.push(
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.06, 0.075, 0.075), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, dadoH, -SUITE_DEPTH + 0.045)) },
    { geometry: new three.BoxGeometry(0.075, 0.075, SUITE_DEPTH - 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + 0.045, dadoH, midZ)) },
    { geometry: new three.BoxGeometry(0.075, 0.075, SUITE_DEPTH - 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - 0.045, dadoH, midZ)) },
    { geometry: new three.BoxGeometry(frontLeftSpan, 0.075, 0.075), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + 0.05 + frontLeftSpan * 0.5, dadoH, -0.02)) },
    { geometry: new three.BoxGeometry(frontRightSpan, 0.075, 0.075), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - 0.05 - frontRightSpan * 0.5, dadoH, -0.02)) }
  );

  for (const slot of MEMORY_GALLERY_LOCAL_SLOTS) {
    // Lower dado wainscoting trim below 0.70m chair rail (zero overlap with 1.72m upper frames)
    pushGoldWallFrame(slot.lx, 0.42, slot.lz, slot.lRotY, slot.wallIndex === 3 ? 2.15 : 2.35, 0.38);
  }
  // Wall 4 lower dado wainscoting trims
  pushGoldWallFrame(MEMORY_VIDEO_LOCAL_SLOT.lx, 0.42, -4.4, MEMORY_VIDEO_LOCAL_SLOT.lRotY, 2.6, 0.38);
  pushGoldWallFrame(MEMORY_VIDEO_LOCAL_SLOT.lx, 0.42, -7.25, MEMORY_VIDEO_LOCAL_SLOT.lRotY, 2.6, 0.38);
  pushGoldWallFrame(MEMORY_VIDEO_LOCAL_SLOT.lx, 0.42, -10.1, MEMORY_VIDEO_LOCAL_SLOT.lRotY, 2.6, 0.38);

  // Room outer perimeter wall obstacles (extra doorway cheek tolerance prevents snagging on backward exit)
  const leftCheekW = Math.max(0.2, doorLocalXInSuite - 0.98 - -halfW);
  const rightCheekW = Math.max(0.2, halfW - (doorLocalXInSuite + 0.98));
  obstacleParts.push(
    { geometry: new three.BoxGeometry(SUITE_WIDTH + 0.4, suiteH, 0.36), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH * 0.5, -SUITE_DEPTH - 0.05)) },
    { geometry: new three.BoxGeometry(0.36, suiteH, SUITE_DEPTH + 0.4), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW - 0.05, suiteH * 0.5, midZ)) },
    { geometry: new three.BoxGeometry(0.36, suiteH, SUITE_DEPTH + 0.4), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW + 0.05, suiteH * 0.5, midZ)) },
    { geometry: new three.BoxGeometry(leftCheekW, suiteH, 0.36), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + leftCheekW * 0.5, suiteH * 0.5, -0.08)) },
    { geometry: new three.BoxGeometry(rightCheekW, suiteH, 0.36), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - rightCheekW * 0.5, suiteH * 0.5, -0.08)) }
  );

  // Enlarged Sparkling Central Royal Crystal Chandelier (~1.42x)
  brassParts.push(
    { geometry: new three.CylinderGeometry(0.044, 0.044, 0.62, 10), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.31, midZ)) },
    { geometry: new three.TorusGeometry(1.42, 0.052, 8, 24), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.78, midZ, 0, Math.PI * 0.5)) },
    { geometry: new three.TorusGeometry(0.92, 0.038, 6, 18), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 1.12, midZ, 0, Math.PI * 0.5)) },
    { geometry: new three.TorusGeometry(0.48, 0.03, 6, 14), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 1.42, midZ, 0, Math.PI * 0.5)) }
  );
  for (let k = 0; k < 14; k += 1) {
    const a = (k / 14) * Math.PI * 2;
    coveParts.push({
      geometry: new three.OctahedronGeometry(0.09, 0),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, Math.cos(a) * 1.42, suiteH - 0.66, midZ + Math.sin(a) * 1.42)),
    });
    crystalParts.push({
      geometry: new three.OctahedronGeometry(0.115, 0),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, Math.cos(a) * 1.42, suiteH - 0.98, midZ + Math.sin(a) * 1.42, 0, 0, 0, 0.72, 2.05, 0.72)),
    });
  }
  for (let k = 0; k < 8; k += 1) {
    const a = (k / 8) * Math.PI * 2;
    coveParts.push({
      geometry: new three.OctahedronGeometry(0.075, 0),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, Math.cos(a) * 0.92, suiteH - 1.00, midZ + Math.sin(a) * 0.92)),
    });
    crystalParts.push({
      geometry: new three.OctahedronGeometry(0.095, 0),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, Math.cos(a) * 0.92, suiteH - 1.30, midZ + Math.sin(a) * 0.92, 0, 0, 0, 0.7, 1.95, 0.7)),
    });
  }
  crystalParts.push({
    geometry: new three.OctahedronGeometry(0.18, 0),
    matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 1.66, midZ, 0, 0, 0, 0.88, 2.05, 0.88)),
  });

  // Grand Museum Persian Carpet with Braided Ivory-Gold Fringe & Grounded Contact Border
  rugParts.push({
    geometry: new three.BoxGeometry(9.6, 0.022, 10.6),
    matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.011, midZ)),
  });
  pushShadow(0, 0.006, midZ, 9.85, 10.9, 0, 1, 0.22);
  for (let fIdx = -22; fIdx <= 22; fIdx += 1) {
    const fx = fIdx * 0.21;
    moldingParts.push(
      { geometry: new three.BoxGeometry(0.07, 0.01, 0.14), matrix: suiteOriginMat.clone().multiply(composeMat(three, fx, 0.005, midZ - 5.36)) },
      { geometry: new three.BoxGeometry(0.07, 0.01, 0.14), matrix: suiteOriginMat.clone().multiply(composeMat(three, fx, 0.005, midZ + 5.36)) }
    );
  }

  // Curved Sculpted Luxury Crescent Chesterfield Velvet Gallery Sofa facing Feature Wall (-Z)
  const sofaZ = -6.05;
  for (let seg = -3; seg <= 3; seg += 1) {
    const u = seg / 3;
    const segX = u * 1.18;
    const curveZ = sofaZ + u * u * 0.22;
    const segYaw = -u * 0.24;
    walnutParts.push({
      geometry: new three.CylinderGeometry(0.24, 0.24, 0.1, 12),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, segX, 0.19, curveZ, segYaw, 0, 0, 1.0, 1, 1.85)),
    });
    velvetEmeraldParts.push(
      // Rounded bullnose tufted velvet seat cushions hugging crescent arc
      { geometry: new three.BoxGeometry(0.39, 0.2, 0.86), matrix: suiteOriginMat.clone().multiply(composeMat(three, segX, 0.34, curveZ - 0.04, segYaw)) },
      { geometry: new three.CylinderGeometry(0.1, 0.1, 0.39, 10), matrix: suiteOriginMat.clone().multiply(composeMat(three, segX, 0.34, curveZ - 0.47, segYaw, 0, Math.PI * 0.5)) },
      // Curved scalloped backrest lobe + rounded top bolster crown
      { geometry: new three.BoxGeometry(0.4, 0.58, 0.22), matrix: suiteOriginMat.clone().multiply(composeMat(three, segX, 0.63, curveZ + 0.34, segYaw, 0.08)) },
      { geometry: new three.CylinderGeometry(0.12, 0.12, 0.4, 10), matrix: suiteOriginMat.clone().multiply(composeMat(three, segX, 0.91, curveZ + 0.37, segYaw, 0, Math.PI * 0.5)) }
    );
    if (seg % 2 === 0) {
      brassParts.push({
        geometry: new three.SphereGeometry(0.022, 6, 6),
        matrix: suiteOriginMat.clone().multiply(composeMat(three, segX, 0.67, curveZ + 0.22)),
      });
    }
  }
  for (const lx of [-1.22, -0.42, 0.42, 1.22]) {
    const legCurveZ = sofaZ + (lx / 1.22) * (lx / 1.22) * 0.2;
    for (const lzOff of [-0.36, 0.36]) {
      walnutParts.push({
        geometry: new three.CylinderGeometry(0.046, 0.026, 0.14, 10),
        matrix: suiteOriginMat.clone().multiply(composeMat(three, lx, 0.09, legCurveZ + lzOff)),
      });
      brassParts.push({
        geometry: new three.CylinderGeometry(0.032, 0.026, 0.04, 10),
        matrix: suiteOriginMat.clone().multiply(composeMat(three, lx, 0.02, legCurveZ + lzOff)),
      });
      pushShadow(lx, 0.022, legCurveZ + lzOff, 0.28, 0.28, 0, 0, 0.54);
    }
  }
  // Curved rolled scroll armrests + tufted velvet bolster pillows
  for (const side of [-1, 1] as const) {
    velvetEmeraldParts.push(
      { geometry: new three.BoxGeometry(0.24, 0.36, 0.9), matrix: suiteOriginMat.clone().multiply(composeMat(three, side * 1.28, 0.43, sofaZ + 0.16, -side * 0.22)) },
      { geometry: new three.CylinderGeometry(0.15, 0.15, 0.94, 14), matrix: suiteOriginMat.clone().multiply(composeMat(three, side * 1.31, 0.63, sofaZ + 0.16, -side * 0.22, Math.PI * 0.5)) }
    );
    velvetRoseParts.push({
      geometry: new three.CylinderGeometry(0.12, 0.12, 0.36, 12),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, side * 0.95, 0.52, sofaZ + 0.14, side * 0.35, Math.PI * 0.45, side * 0.25)),
    });
  }

  // Curved Oval Veined Marble & Fluted Champagne-Brass Coffee Table + Crystal Rose Vase + Art Books (z = -7.65)
  const tableZ = -7.65;
  carraraParts.push({
    geometry: new three.CylinderGeometry(0.92, 0.92, 0.055, 28),
    matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.45, tableZ, 0, 0, 0, 1.04, 1, 0.58)),
  });
  brassParts.push(
    { geometry: new three.CylinderGeometry(0.95, 0.95, 0.038, 28), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.405, tableZ, 0, 0, 0, 1.04, 1, 0.58)) },
    { geometry: new three.CylinderGeometry(0.62, 0.62, 0.025, 24), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.06, tableZ, 0, 0, 0, 1.02, 1, 0.56)) }
  );
  for (const px of [-0.46, 0.46]) {
    brassParts.push(
      { geometry: new three.CylinderGeometry(0.12, 0.18, 0.35, 16), matrix: suiteOriginMat.clone().multiply(composeMat(three, px, 0.23, tableZ)) },
      { geometry: new three.TorusGeometry(0.14, 0.022, 8, 16), matrix: suiteOriginMat.clone().multiply(composeMat(three, px, 0.23, tableZ, 0, Math.PI * 0.5)) }
    );
    pushShadow(px, 0.022, tableZ, 0.48, 0.48, 0, 0, 0.48);
  }
  // Crystal & Brass Rose Vase + Velvet Crimson Roses + Foliage + Stacked Art Books
  brassParts.push({
    geometry: new three.CylinderGeometry(0.11, 0.08, 0.08, 12),
    matrix: suiteOriginMat.clone().multiply(composeMat(three, -0.24, 0.515, tableZ)),
  });
  crystalParts.push({
    geometry: new three.CylinderGeometry(0.08, 0.055, 0.17, 10),
    matrix: suiteOriginMat.clone().multiply(composeMat(three, -0.24, 0.62, tableZ)),
  });
  for (const rOff of [[-0.03, 0.02], [0.04, 0.01], [0.0, -0.04]] as const) {
    velvetRoseParts.push({
      geometry: new three.SphereGeometry(0.042, 8, 6),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, -0.24 + rOff[0], 0.74, tableZ + rOff[1])),
    });
    palmParts.push({
      geometry: new three.ConeGeometry(0.045, 0.11, 4),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, -0.24 + rOff[0] * 1.4, 0.7, tableZ + rOff[1] * 1.4, rOff[0] * 10, 0.5)),
    });
  }
  velvetRoseParts.push(
    { geometry: new three.BoxGeometry(0.32, 0.035, 0.24), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0.42, 0.495, tableZ + 0.06, 0.12)) },
    { geometry: new three.BoxGeometry(0.28, 0.03, 0.2), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0.41, 0.528, tableZ + 0.05, -0.08)) }
  );

  // Broad under-sofa & under-table ambient contact shadows + central obstacle block (clear >3.4m aisles all around!)
  pushShadow(0, 0.02, sofaZ, 3.05, 1.4, 0, 1, 0.46);
  pushShadow(0, 0.02, tableZ, 2.2, 1.35, 0, 1, 0.4);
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
  const highlightRimGeo = new three.RingGeometry(0.495, 0.525, 4);
  highlightRimGeo.rotateZ(Math.PI * 0.25);
  const highlightMeshes = new Map<string, { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }>();

  // Multi-shade almost-white luxury walls: Pearl-Alabaster (#f6f2eb) + Luminous Soft White ceiling (#f8f6f2) + Champagne-Gold trim (#d4af37)
  const memoryWallMat = new three.MeshStandardMaterial({
    color: 0xf6f2eb,
    map: (materials.creamMarbleWall as THREE.MeshStandardMaterial).map ?? null,
    normalMap: materials.plasterNormalTex,
    normalScale: new three.Vector2(0.32, 0.32),
    roughnessMap: materials.plasterRoughnessTex,
    roughness: 0.76,
    metalness: 0.02,
    envMapIntensity: 0.56,
  });
  const memoryCeilingMat = new three.MeshStandardMaterial({
    color: 0xf8f6f2,
    normalMap: materials.plasterNormalTex,
    normalScale: new three.Vector2(0.2, 0.2),
    roughness: 0.78,
    metalness: 0.01,
    envMapIntensity: 0.62,
    emissive: 0x3b352c,
    emissiveIntensity: 0.14,
  });
  const memoryGoldTrimMat = new three.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.25,
    metalness: 0.85,
    envMapIntensity: 1.28,
  });

  interface FrameRuntimeRecord {
    readonly id: string;
    readonly slotIndex: number;
    readonly tapTargetId: string;
    readonly worldPos: readonly [number, number, number];
    readonly rotY: number;
    readonly dynamicFrame: DynamicRoyalFrameHandle;
    readonly artMat: THREE.MeshStandardMaterial;
    readonly entryGetter: () => MemoryPhotoFrameEntry;
    imagePath: string;
    aspectRatio: number;
  }

  const frameRecords: FrameRuntimeRecord[] = [];
  const wallTapHitMeshes: THREE.Mesh[] = [];
  const wallTapTargets: WallTapTargetSpec[] = [];
  const loadedTexturePaths = new Set<string>();
  const artworkMaterials: THREE.MeshStandardMaterial[] = [];
  const frameRecById = new Map<string, FrameRuntimeRecord>();

  for (let i = 0; i < MEMORY_GALLERY_LOCAL_SLOTS.length; i += 1) {
    const slot = MEMORY_GALLERY_LOCAL_SLOTS[i]!;
    const initEntry = initialEntries[i]!;
    const frameMat = suiteOriginMat
      .clone()
      .multiply(composeMat(three, slot.lx, slot.ly, slot.lz, slot.lRotY));

    const worldCenter = new three.Vector3(0, 0, 0).applyMatrix4(frameMat);
    const worldRotY = door.rotY + slot.lRotY;

    const dynamicFrameRef: { current: DynamicRoyalFrameHandle | null } = { current: null };
    const recRef: { current: FrameRuntimeRecord | null } = { current: null };
    const targetSpecRef: { current: WallTapTargetSpec | null } = { current: null };
    const artTex = pbrLib.acquireFrameTexture(initEntry.imageUrl, (natW, natH) => {
      const nextDims = dynamicFrameRef.current?.applyMediaDimensions(natW, natH);
      if (nextDims && targetSpecRef.current) {
        const mutableTarget = targetSpecRef.current as { outerWidth?: number; outerHeight?: number };
        mutableTarget.outerWidth = nextDims.outerW;
        mutableTarget.outerHeight = nextDims.outerH;
      }
      if (recRef.current && natW > 0 && natH > 0) {
        recRef.current.aspectRatio = natW / natH;
      }
    });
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

    const existingDims = pbrLib.getFrameDimensions(initEntry.imageUrl);
    const dynamicFrame = createDynamicRoyalFrame({
      three,
      unitBoxGeo: tapBoxGeo,
      unitPlaneGeo: artQuadGeo,
      goldMat: materials.mirrorGoldBrass,
      matteMat: materials.ivoryMolding,
      brassMat: materials.brushedBrass,
      glowMat: materials.coveLightEmissive,
      glassMat: materials.photoFrameGlassMat,
      artMat,
      hitMat: wallTapHitMat,
      worldCenter: [worldCenter.x, worldCenter.y, worldCenter.z],
      worldRotY,
      initialW: existingDims?.width ?? slot.width,
      initialH: existingDims?.height ?? slot.height,
      scaleFactor: slot.wallIndex === 3 ? 0.9 : 1.0,
      barThickness: 0.085,
      frameDepth: 0.065,
      includeHighlightRing: true,
      includeGlassPane: true,
      includeWallWainscotBorder: true,
      wallBorderMat: memoryGoldTrimMat,
      washMat: materials.museumPictureWashMat,
      highlightRingGeo: highlightRimGeo,
    });
    dynamicFrameRef.current = dynamicFrame;
    group.add(dynamicFrame.group);

    if (dynamicFrame.highlightMesh && dynamicFrame.highlightMat) {
      highlightMeshes.set(slot.id, {
        mesh: dynamicFrame.highlightMesh,
        mat: dynamicFrame.highlightMat,
      });
    }

    const tapTargetId = `room-${door.actId}-${slot.id}`;
    dynamicFrame.hitMesh.userData.tapTargetId = tapTargetId;
    dynamicFrame.hitMesh.userData.memoryFrameId = slot.id;
    dynamicFrame.hitMesh.userData.memoryAction = 'frame-tap';
    wallTapHitMeshes.push(dynamicFrame.hitMesh);

    const initFrameDims = dynamicFrame.getCurrentDimensions();
    const normalX = Math.sin(worldRotY);
    const normalZ = Math.cos(worldRotY);
    const standDist = 1.75;
    const targetSpec: WallTapTargetSpec = {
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
      lookPitchRad: 0,
      roomFloorY: worldRoomFloorY,
      outerWidth: initFrameDims.outerW,
      outerHeight: initFrameDims.outerH,
    };
    targetSpecRef.current = targetSpec;
    wallTapTargets.push(targetSpec);

    const record: FrameRuntimeRecord = {
      id: slot.id,
      slotIndex: i,
      tapTargetId,
      worldPos: [worldCenter.x, worldCenter.y, worldCenter.z],
      rotY: worldRotY,
      dynamicFrame,
      artMat,
      entryGetter: () => flattenMemoryFrames(activeManifest)[i] ?? initEntry,
      imagePath: initEntry.imageUrl,
      aspectRatio: existingDims && existingDims.height > 0 ? existingDims.width / existingDims.height : slot.width / slot.height,
    };
    recRef.current = record;
    frameRecords.push(record);
    frameRecById.set(slot.id, record);
  }

  // ---------------------------------------------------------------------------
  // Wall 4 Monumental 3D Carved-Gold Dynamic Video Frame (THREE.VideoTexture + Fallback)
  // ---------------------------------------------------------------------------
  const vSlot = MEMORY_VIDEO_LOCAL_SLOT;
  const videoMatMatrix = suiteOriginMat
    .clone()
    .multiply(composeMat(three, vSlot.lx, vSlot.ly, vSlot.lz, vSlot.lRotY));
  const videoWorldCenter = new three.Vector3(0, 0, 0).applyMatrix4(videoMatMatrix);
  const videoWorldRotY = door.rotY + vSlot.lRotY;
  const vBorder = 0.12;
  const vDepth = 0.1;

  const videoFrameGroup = new three.Group();
  videoFrameGroup.position.copy(videoWorldCenter);
  videoFrameGroup.rotation.y = videoWorldRotY;
  group.add(videoFrameGroup);

  const vTopRail = new three.Mesh(tapBoxGeo, materials.mirrorGoldBrass);
  const vBotRail = new three.Mesh(tapBoxGeo, materials.mirrorGoldBrass);
  const vLeftRail = new three.Mesh(tapBoxGeo, materials.mirrorGoldBrass);
  const vRightRail = new three.Mesh(tapBoxGeo, materials.mirrorGoldBrass);
  const vMatteMesh = new three.Mesh(tapBoxGeo, materials.ivoryMolding);
  const vSpotL = new three.Mesh(tapBoxGeo, materials.brushedBrass);
  const vSpotC = new three.Mesh(tapBoxGeo, materials.brushedBrass);
  const vSpotR = new three.Mesh(tapBoxGeo, materials.brushedBrass);
  const vHoodMesh = new three.Mesh(tapBoxGeo, materials.brushedBrass);
  const vGlowMesh = new three.Mesh(tapBoxGeo, materials.coveLightEmissive);
  const vWallBorderTop = new three.Mesh(tapBoxGeo, memoryGoldTrimMat);
  const vWallBorderBot = new three.Mesh(tapBoxGeo, memoryGoldTrimMat);
  const vWallBorderLeft = new three.Mesh(tapBoxGeo, memoryGoldTrimMat);
  const vWallBorderRight = new three.Mesh(tapBoxGeo, memoryGoldTrimMat);
  videoFrameGroup.add(
    vTopRail,
    vBotRail,
    vLeftRail,
    vRightRail,
    vMatteMesh,
    vSpotL,
    vSpotC,
    vSpotR,
    vHoodMesh,
    vGlowMesh,
    vWallBorderTop,
    vWallBorderBot,
    vWallBorderLeft,
    vWallBorderRight
  );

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

  const videoScreenMat = new three.MeshBasicMaterial({
    map: fallbackVideoTex,
  });
  const videoScreenMesh = new three.Mesh(artQuadGeo, videoScreenMat);
  videoFrameGroup.add(videoScreenMesh);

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
  prevBtnMesh.userData.memoryAction = 'video-prev';
  const nextBtnMesh = new three.Mesh(slideBtnGeo, nextBtnMat);
  nextBtnMesh.userData.memoryAction = 'video-next';
  videoFrameGroup.add(prevBtnMesh, nextBtnMesh);

  const videoTapTargetId = `room-${door.actId}-video`;
  const videoHitMesh = new three.Mesh(tapBoxGeo, wallTapHitMat);
  videoHitMesh.visible = false;
  videoHitMesh.userData.tapTargetId = videoTapTargetId;
  videoHitMesh.userData.memoryAction = 'video-frame-tap';
  videoFrameGroup.add(videoHitMesh);
  wallTapHitMeshes.push(videoHitMesh, prevBtnMesh, nextBtnMesh);

  const vNormX = Math.sin(videoWorldRotY);
  const vNormZ = Math.cos(videoWorldRotY);
  const vStandDist = 2.85;
  const vTapTarget: WallTapTargetSpec = {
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
    lookPitchRad: 0,
    roomFloorY: worldRoomFloorY,
    outerWidth: vSlot.width,
    outerHeight: vSlot.height,
  };

  let currentVideoAspect = vSlot.width / vSlot.height;
  function applyVideoDimensions(vidW: number, vidH: number): void {
    const dims = computeDynamicVideoFrameDimensions(vidW, vidH, vBorder);
    if (vidW > 0 && vidH > 0) {
      currentVideoAspect = vidW / vidH;
    }
    const w = dims.outerW;
    const h = dims.outerH;
    const mutableVTarget = vTapTarget as { outerWidth?: number; outerHeight?: number };
    mutableVTarget.outerWidth = w + vBorder * 2;
    mutableVTarget.outerHeight = h + vBorder * 2;

    vTopRail.scale.set(w + vBorder * 2, vBorder, vDepth);
    vTopRail.position.set(0, h * 0.5 + vBorder * 0.5, vDepth * 0.5);
    vBotRail.scale.set(w + vBorder * 2, vBorder, vDepth);
    vBotRail.position.set(0, -h * 0.5 - vBorder * 0.5, vDepth * 0.5);
    vLeftRail.scale.set(vBorder, h, vDepth);
    vLeftRail.position.set(-w * 0.5 - vBorder * 0.5, 0, vDepth * 0.5);
    vRightRail.scale.set(vBorder, h, vDepth);
    vRightRail.position.set(w * 0.5 + vBorder * 0.5, 0, vDepth * 0.5);

    vMatteMesh.scale.set(w, h, 0.02);
    vMatteMesh.position.set(0, 0, 0.01);

    vSpotL.scale.set(0.18, 0.06, 0.28);
    vSpotL.position.set(-Math.min(0.95, w * 0.34), h * 0.5 + 0.24, 0.14);
    vSpotC.scale.set(0.18, 0.06, 0.28);
    vSpotC.position.set(0, h * 0.5 + 0.24, 0.14);
    vSpotR.scale.set(0.18, 0.06, 0.28);
    vSpotR.position.set(Math.min(0.95, w * 0.34), h * 0.5 + 0.24, 0.14);

    vHoodMesh.scale.set(w * 0.86, 0.055, 0.09);
    vHoodMesh.position.set(0, h * 0.5 + 0.22, 0.28);
    vHoodMesh.rotation.x = 0.34;
    vGlowMesh.scale.set(w * 0.8, 0.03, 0.048);
    vGlowMesh.position.set(0, h * 0.5 + 0.195, 0.275);
    vGlowMesh.rotation.x = 0.34;

    const vBw = w + vBorder * 2 + 0.5;
    const vBh = h + vBorder * 2 + 0.44;
    vWallBorderTop.scale.set(vBw, 0.04, 0.036);
    vWallBorderTop.position.set(0, vBh * 0.5, -0.012);
    vWallBorderBot.scale.set(vBw, 0.04, 0.036);
    vWallBorderBot.position.set(0, -vBh * 0.5, -0.012);
    vWallBorderLeft.scale.set(0.04, vBh, 0.036);
    vWallBorderLeft.position.set(-vBw * 0.5, 0, -0.012);
    vWallBorderRight.scale.set(0.04, vBh, 0.036);
    vWallBorderRight.position.set(vBw * 0.5, 0, -0.012);

    videoScreenMesh.scale.set(dims.artW, dims.artH, 1);
    videoScreenMesh.position.set(0, 0, 0.032);

    prevBtnMesh.position.set(-(w * 0.5 + 0.48), 0, 0.05);
    nextBtnMesh.position.set(w * 0.5 + 0.48, 0, 0.05);

    videoHitMesh.scale.set(w + 0.45, h + 0.45, 0.65);
    videoHitMesh.position.set(0, 0, 0.05);

    for (const child of videoFrameGroup.children) {
      child.frustumCulled = false;
    }
    videoFrameGroup.updateMatrixWorld(true);
  }
  applyVideoDimensions(vSlot.width, vSlot.height);

  if (typeof document !== 'undefined') {
    const vid = document.createElement('video');
    vid.playsInline = true;
    vid.muted = true;
    vid.loop = true;
    vid.preload = 'auto';
    vid.crossOrigin = 'anonymous';
    vid.src = activeManifest.videoSlides[0]!.videoUrl;
    vid.addEventListener('loadedmetadata', () => {
      if (vid.videoWidth > 0 && vid.videoHeight > 0) {
        applyVideoDimensions(vid.videoWidth, vid.videoHeight);
      }
    });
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

  wallTapTargets.push(vTapTarget);

  void (options?.maxAnisotropy ?? 4);
  // Royal Silk Scroll completely removed in Phase 28 (replaced by Focus-Lock Floating Flip-Card UI)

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

  track(addMerged(wallParts, memoryWallMat));
  track(addMerged(ceilingParts, memoryCeilingMat));
  track(addMerged(wainscotPanelParts, materials.wainscotSilkIvory));
  track(addMerged(moldingParts, materials.ivoryMolding));
  track(addMerged(goldTrimParts, memoryGoldTrimMat));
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

  // Sunlit Warm Grand Hall Vista Alcove visible through open exit doorway while GRAND_HALL is hibernated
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
  roomExitHitMesh.position.set(door.x - sinD * (0.36 * ds), door.yBase + EYE_HEIGHT_M * ds, door.z - cosD * (0.36 * ds));
  roomExitHitMesh.rotation.y = door.rotY;
  roomExitHitMesh.scale.set(2.2, 3.3, 0.9);
  roomExitHitMesh.userData.roomExitDoorActId = door.actId;
  roomExitHitMesh.updateMatrixWorld(true);
  wallTapHitMeshes.push(roomExitHitMesh);

  // Glare-Free Diffuse-First Memory Gallery Illumination (elevated, physical decay = 2.0)
  const roomShadowSize = options?.shadowMapSize ?? 1024;
  vTmp.set(0, suiteH - 0.85, midZ).applyMatrix4(suiteOriginMat);
  const roomLight = new three.PointLight(0xffdf9e, 52, 36, 2.0);
  roomLight.position.set(vTmp.x, vTmp.y, vTmp.z);
  roomLight.castShadow = false;
  roomLight.shadow.mapSize.set(roomShadowSize, roomShadowSize);

  const roomFillHemi = new three.HemisphereLight(0xfffdf8, 0xf2eadc, 1.32);
  vTmp.set(-halfW * 0.45, suiteH - 1.15, -SUITE_DEPTH * 0.72).applyMatrix4(suiteOriginMat);
  const roomAccentLight = new three.PointLight(0xffdf9e, 18, 26, 2.0);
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
  let focusedFrameId: string | null = null;
  let cardFloating = false;
  let videoReaderOpen = false;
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
        const nextTex = pbrLib.acquireFrameTexture(entry.imageUrl, (w, h) => {
          rec.dynamicFrame.applyMediaDimensions(w, h);
          if (w > 0 && h > 0) rec.aspectRatio = w / h;
        });
        loadedTexturePaths.add(entry.imageUrl);
        rec.artMat.map = nextTex;
        rec.artMat.emissiveMap = nextTex;
        rec.artMat.needsUpdate = true;
        rec.imagePath = entry.imageUrl;
      } else {
        const d = pbrLib.getFrameDimensions(rec.imagePath);
        if (d) {
          rec.dynamicFrame.applyMediaDimensions(d.width, d.height);
          if (d.height > 0) rec.aspectRatio = d.width / d.height;
        }
      }
      const targetSpec = wallTapTargets.find((t) => t.targetId === rec.tapTargetId) as
        | { titleUrdu: string; outerWidth?: number; outerHeight?: number }
        | undefined;
      if (targetSpec) {
        targetSpec.titleUrdu = entry.titleUrdu;
        const d = rec.dynamicFrame.getCurrentDimensions();
        targetSpec.outerWidth = d.outerW;
        targetSpec.outerHeight = d.outerH;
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
    }
    return true;
  }

  function toggleVideoPlayback(): boolean {
    if (videoPlayingState) {
      pauseVideoPlayback();
      return false;
    }
    startVideoPlayback(true);
    return true;
  }

  function focusWallFrame(rec: FrameRuntimeRecord): void {
    focusedFrameId = rec.id;
    cardFloating = false;
    videoReaderOpen = false;
    pauseVideoPlayback();
  }

  function openFocusFlipCard(rec: FrameRuntimeRecord): void {
    focusedFrameId = rec.id;
    cardFloating = true;
    videoReaderOpen = false;
    pauseVideoPlayback();
  }

  function handleRoomInteract(
    userData: Record<string, unknown>,
    isAutoArrival = false
  ): boolean {
    const action = typeof userData.memoryAction === 'string' ? userData.memoryAction : null;
    const frameId = typeof userData.memoryFrameId === 'string' ? userData.memoryFrameId : null;

    if (action === 'video-prev') {
      stepVideoSlide(-1);
      return true;
    }
    if (action === 'video-next') {
      stepVideoSlide(1);
      return true;
    }
    if (action === 'video-frame-tap' || userData.tapTargetId === videoTapTargetId) {
      if (isAutoArrival) {
        nearVideoWall = true;
        startVideoPlayback(true);
      } else {
        toggleVideoPlayback();
      }
      return true;
    }
    if (frameId) {
      const rec = frameRecById.get(frameId);
      if (rec) {
        nearFrameId = frameId;
        nearFrameTitleUrdu = rec.entryGetter().titleUrdu;
        if (!isAutoArrival && focusedFrameId === frameId && !cardFloating) {
          // Step 2: Second tap on already wall-focused frame -> emerge into Floating Flip-Card
          openFocusFlipCard(rec);
        } else {
          // Step 1: First tap / arrival -> focus & illuminate frame cleanly on wall (cardFloating stays false)
          focusWallFrame(rec);
        }
        return true;
      }
    }
    return false;
  }

  function setMemoryCardFloating(floating: boolean): boolean {
    if (!focusedFrameId) return false;
    cardFloating = floating;
    return true;
  }

  function exitMemoryFocusLock(): boolean {
    if (!focusedFrameId && !cardFloating && !videoReaderOpen) return false;
    focusedFrameId = null;
    cardFloating = false;
    videoReaderOpen = false;
    return true;
  }

  function setMemoryVideoReaderOpen(open: boolean): boolean {
    videoReaderOpen = Boolean(open);
    return true;
  }

  function getMemoryHudSnapshot(): MemoryGalleryHudSnapshot {
    const slides = activeManifest.videoSlides;
    const activeSlide = slides[videoSlideIndex % Math.max(1, slides.length)];
    const focusedRec = focusedFrameId ? frameRecById.get(focusedFrameId) ?? null : null;
    const focusedEntry = focusedRec ? focusedRec.entryGetter() : null;
    return {
      active: true,
      roomTitleUrdu: activeManifest.roomTitleUrdu,
      nearFrameId,
      nearFrameTitleUrdu,
      focusedFrameId,
      cardFloating,
      focusedFrame: focusedRec && focusedEntry
        ? {
            id: focusedRec.id,
            titleUrdu: focusedEntry.titleUrdu,
            dateUrdu: focusedEntry.dateUrdu,
            storyUrdu: focusedEntry.storyUrdu,
            shayariUrdu: focusedEntry.shayariUrdu,
            imageUrl: focusedRec.imagePath,
            aspectRatio: focusedRec.aspectRatio,
          }
        : null,
      nearVideoWall,
      videoReaderOpen,
      videoPlaying: videoPlayingState,
      videoSlideIndex,
      videoSlideCount: slides.length,
      videoSlideTitleUrdu: activeSlide?.titleUrdu ?? null,
      videoSlideDetail: activeSlide
        ? {
            id: activeSlide.id,
            titleUrdu: activeSlide.titleUrdu,
            storyUrdu: activeSlide.storyUrdu,
            posterUrl: activeSlide.posterUrl,
            videoUrl: activeSlide.videoUrl,
            aspectRatio: currentVideoAspect,
          }
        : null,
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
    focusedFrameId = null;
    cardFloating = false;
    videoReaderOpen = false;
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
        const isLit = dist <= 2.3 || focusedFrameId === rec.id;
        const targetOp = isLit ? 0.65 + 0.25 * Math.sin(elapsedSec * 3.4) : 0;
        hl.mat.opacity += (targetOp - hl.mat.opacity) * Math.min(1, dtSec * 8);
      }
      if (dist <= bestDist) {
        bestDist = dist;
        bestFrame = rec;
      }
    }
    nearFrameId = focusedFrameId ?? bestFrame?.id ?? null;
    nearFrameTitleUrdu = focusedFrameId
      ? frameRecById.get(focusedFrameId)?.entryGetter().titleUrdu ?? null
      : bestFrame
        ? bestFrame.entryGetter().titleUrdu
        : null;

    // 2. Detect Wall 4 Video Frame proximity: auto-play video (music ducked)
    const distToVideo = Math.hypot(camX - videoWorldCenter.x, camZ - videoWorldCenter.z);
    if (canAutoTriggerVideo && distToVideo <= 3.9 && !nearVideoWall) {
      nearVideoWall = true;
      startVideoPlayback(true);
    } else if (distToVideo > 4.75 && nearVideoWall) {
      nearVideoWall = false;
      videoReaderOpen = false;
      pauseVideoPlayback();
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
  }

  function setExitDoorOpenProgress(progress: number): void {
    const p = Math.max(0, Math.min(1, progress));
    const swing = p * 1.68;
    leftExitLeaf.rotation.y = door.rotY + swing;
    rightExitLeaf.rotation.y = door.rotY - swing;
  }

  function setExitDoorVisible(visible: boolean): void {
    leftExitLeaf.visible = visible;
    rightExitLeaf.visible = visible;
    hallVistaGroup.visible = visible;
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
      hl.mat.dispose();
    }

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
    setExitDoorOpenProgress,
    setExitDoorVisible,
    update,
    handleRoomInteract,
    getMemoryHudSnapshot,
    stepVideoSlide,
    setMemoryCardFloating,
    exitMemoryFocusLock,
    setMemoryVideoReaderOpen,
    toggleVideoPlayback,
    onRoomEnter,
    onRoomExit,
    dispose,
  };
}
