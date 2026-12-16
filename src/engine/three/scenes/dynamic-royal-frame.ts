import type * as THREE from 'three';
import type { ThreeNamespace } from '../loader';

export interface DynamicFrameSizeResult {
  readonly outerW: number;
  readonly outerH: number;
  readonly artW: number;
  readonly artH: number;
  readonly borderW: number;
  readonly borderH: number;
  readonly orientation: 'portrait' | 'landscape' | 'square';
}

export interface DynamicRoyalFrameHandle {
  readonly group: THREE.Group;
  readonly artMesh: THREE.Mesh;
  readonly hitMesh: THREE.Mesh;
  readonly highlightMesh: THREE.Mesh | null;
  readonly highlightMat: THREE.MeshBasicMaterial | null;
  applyMediaDimensions(naturalWidth: number, naturalHeight: number): DynamicFrameSizeResult;
  getCurrentDimensions(): DynamicFrameSizeResult;
  getScrollAnchorWorld(zOffset?: number): readonly [number, number, number];
}

function clamp(v: number, minV: number, maxV: number): number {
  return v < minV ? minV : v > maxV ? maxV : v;
}

/**
 * Computes physical outer frame dimensions matching exact portrait / landscape / square
 * media proportions AND uncropped contain-fit artwork opening inside the inner matte board.
 */
export function computeDynamicPhotoFrameDimensions(
  naturalWidth: number,
  naturalHeight: number,
  barT = 0.085,
  scaleFactor = 1.0
): DynamicFrameSizeResult {
  const safeW = Math.max(1, naturalWidth);
  const safeH = Math.max(1, naturalHeight);
  const aspect = safeW / safeH;

  let outerW: number;
  let outerH: number;
  let orientation: 'portrait' | 'landscape' | 'square';

  if (aspect < 0.88) {
    orientation = 'portrait';
    outerH = 1.72 * scaleFactor;
    outerW = clamp(1.72 * aspect, 0.85, 1.5) * scaleFactor;
  } else if (aspect > 1.15) {
    orientation = 'landscape';
    outerW = 1.92 * scaleFactor;
    outerH = clamp(1.92 / aspect, 0.95, 1.55) * scaleFactor;
  } else {
    orientation = 'square';
    outerW = 1.52 * scaleFactor;
    outerH = 1.52 * scaleFactor;
  }

  const maxArtW = Math.max(0.4, outerW - barT * 2.15);
  const maxArtH = Math.max(0.4, outerH - barT * 2.15);
  let artW = maxArtW;
  let artH = artW / aspect;
  if (artH > maxArtH) {
    artH = maxArtH;
    artW = artH * aspect;
  }

  return {
    outerW,
    outerH,
    artW,
    artH,
    borderW: outerW + 0.36,
    borderH: Math.min(outerH + 0.24, 1.88 * scaleFactor),
    orientation,
  };
}

/**
 * Computes responsive 4th-wall Cinema Video Frame dimensions (16:9 wide landscape vs 9:16 portrait vs 1:1 square)
 * without cropping or stretching edges.
 */
export function computeDynamicVideoFrameDimensions(
  videoWidth: number,
  videoHeight: number,
  vBorder = 0.12
): DynamicFrameSizeResult {
  const safeW = Math.max(1, videoWidth);
  const safeH = Math.max(1, videoHeight);
  const aspect = safeW / safeH;

  let outerW: number;
  let outerH: number;
  let orientation: 'portrait' | 'landscape' | 'square';

  if (aspect < 0.88) {
    orientation = 'portrait';
    outerH = 2.55;
    outerW = clamp(2.55 * aspect, 1.45, 2.05);
  } else if (aspect > 1.15) {
    orientation = 'landscape';
    outerW = 3.4;
    outerH = clamp(3.4 / aspect, 1.65, 2.25);
  } else {
    orientation = 'square';
    outerW = 2.35;
    outerH = 2.35;
  }

  const maxArtW = Math.max(0.6, outerW - vBorder * 1.4);
  const maxArtH = Math.max(0.6, outerH - vBorder * 1.4);
  let artW = maxArtW;
  let artH = artW / aspect;
  if (artH > maxArtH) {
    artH = maxArtH;
    artW = artH * aspect;
  }

  return {
    outerW,
    outerH,
    artW,
    artH,
    borderW: outerW + 0.36,
    borderH: Math.min(outerH + 0.28, 2.38),
    orientation,
  };
}

/**
 * Builds a zero-allocation resizable 3D carved golden frame assembly backed by shared
 * unit `BoxGeometry(1,1,1)` and `PlaneGeometry(1,1)` primitives. Calling `applyMediaDimensions`
 * dynamically transforms all 4 rails, corner medallions, inner linen matte, overhead spotlight,
 * hit proxy, glow border, and artwork quad cleanly to zero-crop natural proportions.
 */
export function createDynamicRoyalFrame(params: {
  readonly three: ThreeNamespace;
  readonly unitBoxGeo: THREE.BufferGeometry;
  readonly unitPlaneGeo: THREE.BufferGeometry;
  readonly goldMat: THREE.Material;
  readonly matteMat: THREE.Material;
  readonly brassMat: THREE.Material;
  readonly glowMat: THREE.Material;
  readonly glassMat?: THREE.Material | null;
  readonly artMat: THREE.Material;
  readonly hitMat: THREE.Material;
  readonly worldCenter: readonly [number, number, number];
  readonly worldRotY: number;
  readonly initialW: number;
  readonly initialH: number;
  readonly scaleFactor?: number;
  readonly barThickness?: number;
  readonly frameDepth?: number;
  readonly includeHighlightRing?: boolean;
  readonly includeGlassPane?: boolean;
  readonly includeWallWainscotBorder?: boolean;
  readonly wallBorderMat?: THREE.Material;
  readonly washMat?: THREE.Material | null;
  readonly highlightRingGeo?: THREE.BufferGeometry;
}): DynamicRoyalFrameHandle {
  const {
    three,
    unitBoxGeo,
    unitPlaneGeo,
    goldMat,
    matteMat,
    brassMat,
    glowMat,
    glassMat = null,
    artMat,
    hitMat,
    worldCenter,
    worldRotY,
    initialW,
    initialH,
    scaleFactor = 1.0,
    barThickness = 0.085,
    frameDepth = 0.064,
    includeHighlightRing = false,
    includeGlassPane = false,
    includeWallWainscotBorder = false,
    wallBorderMat = goldMat,
    washMat = null,
    highlightRingGeo,
  } = params;

  const group = new three.Group();
  group.position.set(worldCenter[0], worldCenter[1], worldCenter[2]);
  group.rotation.y = worldRotY;

  const topRail = new three.Mesh(unitBoxGeo, goldMat);
  const botRail = new three.Mesh(unitBoxGeo, goldMat);
  const leftRail = new three.Mesh(unitBoxGeo, goldMat);
  const rightRail = new three.Mesh(unitBoxGeo, goldMat);

  // Subtle carved corner medallions at all 4 joints
  const cornerTL = new three.Mesh(unitBoxGeo, brassMat);
  const cornerTR = new three.Mesh(unitBoxGeo, brassMat);
  const cornerBL = new three.Mesh(unitBoxGeo, brassMat);
  const cornerBR = new three.Mesh(unitBoxGeo, brassMat);

  // Warm museum cream matte backing
  const matteMesh = new three.Mesh(unitBoxGeo, matteMat);

  // Overhead swivel-arm brass museum picture light & emissive bar
  const lampMount = new three.Mesh(unitBoxGeo, brassMat);
  const lampArm = new three.Mesh(unitBoxGeo, brassMat);
  const lampHood = new three.Mesh(unitBoxGeo, brassMat);
  const lampGlow = new three.Mesh(unitBoxGeo, glowMat);

  const glassMesh =
    includeGlassPane && glassMat ? new three.Mesh(unitPlaneGeo, glassMat) : null;
  const washMesh = washMat ? new three.Mesh(unitPlaneGeo, washMat) : null;
  if (washMesh) {
    washMesh.renderOrder = 2;
  }

  const borderTop = includeWallWainscotBorder ? new three.Mesh(unitBoxGeo, wallBorderMat) : null;
  const borderBot = includeWallWainscotBorder ? new three.Mesh(unitBoxGeo, wallBorderMat) : null;
  const borderLeft = includeWallWainscotBorder ? new three.Mesh(unitBoxGeo, wallBorderMat) : null;
  const borderRight = includeWallWainscotBorder ? new three.Mesh(unitBoxGeo, wallBorderMat) : null;

  const artMesh = new three.Mesh(unitPlaneGeo, artMat);

  const hitMesh = new three.Mesh(unitBoxGeo, hitMat);
  hitMesh.visible = false;

  let highlightMat: THREE.MeshBasicMaterial | null = null;
  let highlightMesh: THREE.Mesh | null = null;
  if (includeHighlightRing && highlightRingGeo) {
    highlightMat = new three.MeshBasicMaterial({
      color: 0xffdf7a,
      transparent: true,
      opacity: 0.0,
      side: three.DoubleSide,
      depthWrite: false,
    });
    highlightMesh = new three.Mesh(highlightRingGeo, highlightMat);
  }

  group.add(
    topRail,
    botRail,
    leftRail,
    rightRail,
    cornerTL,
    cornerTR,
    cornerBL,
    cornerBR,
    matteMesh,
    lampMount,
    lampArm,
    lampHood,
    lampGlow,
    artMesh,
    hitMesh
  );
  if (glassMesh) group.add(glassMesh);
  if (washMesh) group.add(washMesh);
  if (borderTop && borderBot && borderLeft && borderRight) {
    group.add(borderTop, borderBot, borderLeft, borderRight);
  }
  if (highlightMesh) group.add(highlightMesh);

  for (const child of group.children) {
    child.frustumCulled = false;
  }

  let currentDims: DynamicFrameSizeResult = computeDynamicPhotoFrameDimensions(
    initialW,
    initialH,
    barThickness,
    scaleFactor
  );

  function layoutForDimensions(dims: DynamicFrameSizeResult): void {
    currentDims = dims;
    const { outerW, outerH, artW, artH } = dims;
    const bt = barThickness;
    const fd = frameDepth;
    const innerSpanW = Math.max(0.2, outerW);
    const innerSpanH = Math.max(0.2, outerH - bt * 2);

    topRail.scale.set(innerSpanW, bt, fd);
    topRail.position.set(0, outerH * 0.5 - bt * 0.5, fd * 0.5);

    botRail.scale.set(innerSpanW, bt, fd);
    botRail.position.set(0, -outerH * 0.5 + bt * 0.5, fd * 0.5);

    leftRail.scale.set(bt, innerSpanH, fd);
    leftRail.position.set(-outerW * 0.5 + bt * 0.5, 0, fd * 0.5);

    rightRail.scale.set(bt, innerSpanH, fd);
    rightRail.position.set(outerW * 0.5 - bt * 0.5, 0, fd * 0.5);

    const cSize = bt * 1.18;
    const cZ = fd * 0.5 + 0.008;
    const cx = outerW * 0.5 - bt * 0.5;
    const cy = outerH * 0.5 - bt * 0.5;
    cornerTL.scale.set(cSize, cSize, fd * 0.35);
    cornerTL.position.set(-cx, cy, cZ);
    cornerTR.scale.set(cSize, cSize, fd * 0.35);
    cornerTR.position.set(cx, cy, cZ);
    cornerBL.scale.set(cSize, cSize, fd * 0.35);
    cornerBL.position.set(-cx, -cy, cZ);
    cornerBR.scale.set(cSize, cSize, fd * 0.35);
    cornerBR.position.set(cx, -cy, cZ);

    matteMesh.scale.set(outerW - bt * 1.55, outerH - bt * 1.55, 0.016);
    matteMesh.position.set(0, 0, 0.012);

    artMesh.scale.set(artW, artH, 1);
    artMesh.position.set(0, 0, 0.028);

    if (glassMesh) {
      glassMesh.scale.set(outerW - bt * 2.0, outerH - bt * 2.0, 1);
      glassMesh.position.set(0, 0, 0.044);
    }

    const lampY = outerH * 0.5 + 0.13;
    lampMount.scale.set(0.16, 0.06, 0.05);
    lampMount.position.set(0, lampY, 0.025);

    lampArm.scale.set(0.055, 0.036, 0.23);
    lampArm.position.set(0, lampY + 0.005, 0.125);

    lampHood.scale.set(Math.min(outerW * 0.68, 1.28), 0.048, 0.078);
    lampHood.position.set(0, lampY - 0.012, 0.24);
    lampHood.rotation.x = 0.36;

    lampGlow.scale.set(Math.min(outerW * 0.6, 1.16), 0.024, 0.04);
    lampGlow.position.set(0, lampY - 0.034, 0.235);
    lampGlow.rotation.x = 0.36;

    if (washMesh) {
      washMesh.scale.set(outerW + 0.42, outerH + 0.36, 1);
      washMesh.position.set(0, 0.06, 0.004);
    }

    if (highlightMesh) {
      highlightMesh.scale.set(
        (outerW + bt * 0.45) * Math.SQRT2,
        (outerH + bt * 0.45) * Math.SQRT2,
        1
      );
      highlightMesh.position.set(0, 0, fd + 0.008);
    }

    if (borderTop && borderBot && borderLeft && borderRight) {
      const { borderW, borderH } = dims;
      const trimT = 0.04;
      const trimD = 0.036;
      const wallFlushZ = -0.012;
      borderTop.scale.set(borderW, trimT, trimD);
      borderTop.position.set(0, borderH * 0.5, wallFlushZ);
      borderBot.scale.set(borderW, trimT, trimD);
      borderBot.position.set(0, -borderH * 0.5, wallFlushZ);
      borderLeft.scale.set(trimT, borderH, trimD);
      borderLeft.position.set(-borderW * 0.5, 0, wallFlushZ);
      borderRight.scale.set(trimT, borderH, trimD);
      borderRight.position.set(borderW * 0.5, 0, wallFlushZ);
    }

    hitMesh.scale.set(outerW + 0.35, outerH + 0.35, 0.55);
    hitMesh.position.set(0, 0, 0.08);
    hitMesh.updateMatrixWorld(true);
  }

  layoutForDimensions(currentDims);

  return {
    group,
    artMesh,
    hitMesh,
    highlightMesh,
    highlightMat,
    applyMediaDimensions(naturalWidth: number, naturalHeight: number): DynamicFrameSizeResult {
      if (naturalWidth <= 0 || naturalHeight <= 0) return currentDims;
      const next = computeDynamicPhotoFrameDimensions(
        naturalWidth,
        naturalHeight,
        barThickness,
        scaleFactor
      );
      layoutForDimensions(next);
      return next;
    },
    getCurrentDimensions: () => currentDims,
    getScrollAnchorWorld(zOffset = 0.052): readonly [number, number, number] {
      const sinR = Math.sin(worldRotY);
      const cosR = Math.cos(worldRotY);
      return [
        worldCenter[0] + sinR * zOffset,
        worldCenter[1] - currentDims.outerH * 0.5 - 0.08,
        worldCenter[2] + cosR * zOffset,
      ];
    },
  };
}
