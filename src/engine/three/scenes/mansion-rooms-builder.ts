import type * as THREE from 'three';
import {
  DEFAULT_HALL_FRAMES_MANIFEST,
  normalizeHallFramesManifest,
  type HallFrameManifestEntry,
  type HallFramesManifest,
} from '@core/contracts/hall-frames';
import { getRoomThemeBlueprint } from '@core/contracts/room-themes';
import type { StargazingHudSnapshot } from '@core/contracts/stargazing-room';
import type { MemoryGalleryHudSnapshot } from '@core/contracts/three-stage';
import type { ThreeNamespace } from '../loader';
import type { MansionInteriorMaterialBundle } from '../materials/mansion-interior-materials';
import type { PbrMaterialLibrary } from '../materials/PbrMaterialLibrary';
import {
  createCarvedDoorLeafGeometry,
  createDoorHardwareGeometry,
} from '../utils/carved-door-geometry';
import { mergeStaticGeometries, type MergeGeometryPart } from '../utils/geometry-merge';
import { createDynamicRoyalFrame, type DynamicRoyalFrameHandle } from './dynamic-royal-frame';
import { buildMemoryGalleryRoom } from './memory-gallery-room';
import { buildRoyalLibraryRoom } from './rooms/royal-library-room';
import { buildStargazingStudyRoom } from './rooms/stargazing-study-room';
import {
  EYE_HEIGHT_M,
  HALL_DOOR_PLACEMENTS,
  HALL_FRAME_SPECS,
  SUITE_DEPTH,
  SUITE_HEIGHT,
  SUITE_LATERAL_OFFSETS,
  SUITE_WIDTH,
  computeAllSuiteNavDescriptors,
  computeStaticWallTapTargets,
  computeSuiteWalkBounds,
  type HallDoorPlacement,
  type RoomFramePlacementSpec,
  type RoomWalkBoundsSpec,
  type RoomZoneId,
  type SuiteNavDescriptor,
  type WallTapTargetSpec,
} from './mansion-layout';

export type { SuiteNavDescriptor, WallTapTargetSpec };

export interface RoomDoorPlacement {
  readonly actId: string;
  readonly x: number;
  readonly yBase: number;
  readonly z: number;
  readonly rotY: number;
  readonly scale: number;
}

export interface MansionHallDecorHandle {
  readonly group: THREE.Group;
  readonly clockLightsGroup: THREE.Group;
  getDoorBlockerMesh(actId: string): THREE.Object3D | null;
  getWallTapHitMeshes(): THREE.Object3D[];
  getWallTapTargets(): readonly WallTapTargetSpec[];
  getSuiteNavDescriptors(): readonly SuiteNavDescriptor[];
  setDoorBackingVisible(actId: string, visible: boolean): void;
  setStencilMasked(enabled: boolean): void;
  update(elapsedSec: number): void;
  dispose(): void;
}

export interface MansionSingleRoomHandle {
  readonly actId: string;
  readonly roomId: RoomZoneId;
  readonly group: THREE.Group;
  readonly roomLight: THREE.PointLight;
  readonly floorY: number;
  getWalkableObjects(): THREE.Object3D[];
  getObstacleObjects(): THREE.Object3D[];
  getWallTapHitMeshes(): THREE.Object3D[];
  getWallTapTargets(): readonly WallTapTargetSpec[];
  getWalkBounds?(): RoomWalkBoundsSpec | null;
  setLightsVisible(visible: boolean): void;
  setExitDoorOpenProgress(progress: number): void;
  setExitDoorVisible(visible: boolean): void;
  update?(
    elapsedSec: number,
    dtSec: number,
    camX: number,
    camY: number,
    camZ: number,
    canAutoTriggerVideo?: boolean,
    camera?: THREE.PerspectiveCamera
  ): void;
  handleRoomInteract?(userData: Record<string, unknown>, isAutoArrival?: boolean): boolean;
  getMemoryHudSnapshot?(): MemoryGalleryHudSnapshot;
  stepVideoSlide?(delta: -1 | 1): boolean;
  setMemoryCardFloating?(floating: boolean): boolean;
  exitMemoryFocusLock?(): boolean;
  setMemoryVideoReaderOpen?(open: boolean): boolean;
  toggleVideoPlayback?(): boolean;
  getStargazingHudSnapshot?(): StargazingHudSnapshot;
  updateStargazingWishText?(wishText: string): boolean;
  submitStargazingWishLetter?(wishText: string): boolean;
  closeStargazingWishLetter?(): boolean;
  setTelescopeActive?(active: boolean): boolean;
  panTelescopeView?(deltaYawRad: number, deltaPitchRad: number): boolean;
  setTelescopeZoom?(zoom: number): boolean;
  getTelescopeCameraPose?(): {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly yaw: number;
    readonly pitch: number;
    readonly fov: number;
  } | null;
  onRoomEnter?(): void;
  onRoomExit?(): void;
  dispose(): void;
}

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

interface BuiltFrameRecord {
  readonly spec: RoomFramePlacementSpec;
  readonly frameHandle: DynamicRoyalFrameHandle;
  readonly artMat: THREE.MeshStandardMaterial;
  readonly tapTarget: WallTapTargetSpec;
  imagePath: string;
}

interface BuiltFramesGroup {
  readonly frameRecords: BuiltFrameRecord[];
  readonly frameGroups: THREE.Group[];
  readonly artworkMaterials: THREE.MeshStandardMaterial[];
  readonly loadedPaths: Set<string>;
  readonly hitMeshes: THREE.Mesh[];
  readonly tapTargets: WallTapTargetSpec[];
}

function appendPhotoFrames(
  three: ThreeNamespace,
  materials: MansionInteriorMaterialBundle,
  pbrLib: PbrMaterialLibrary,
  specs: readonly RoomFramePlacementSpec[],
  artQuadGeo: THREE.BufferGeometry,
  tapBoxGeo: THREE.BufferGeometry,
  wallTapHitMat: THREE.Material,
  manifest: HallFramesManifest = DEFAULT_HALL_FRAMES_MANIFEST
): BuiltFramesGroup {
  const manifestMap = new Map<string, HallFrameManifestEntry>(
    manifest.frames.map((m) => [m.slotId, m])
  );
  const frameRecords: BuiltFrameRecord[] = [];
  const frameGroups: THREE.Group[] = [];
  const artworkMaterials: THREE.MeshStandardMaterial[] = [];
  const loadedPaths = new Set<string>();
  const hitMeshes: THREE.Mesh[] = [];
  const tapTargets: WallTapTargetSpec[] = [];

  for (const spec of specs) {
    const manifestEntry = manifestMap.get(spec.slotId);
    const imgPath = manifestEntry?.imagePath ?? '/images/frames/frame-01.jpg';
    loadedPaths.add(imgPath);

    // Invariant shader permutation (map + emissiveMap) shared across Hall & ALL Rooms (0 runtime shader recompiles!)
    const frameRef: { current: DynamicRoyalFrameHandle | null } = { current: null };
    const tapTargetRef: { current: WallTapTargetSpec | null } = { current: null };
    const artTex = pbrLib.acquireFrameTexture(imgPath, (natW, natH) => {
      const nextDims = frameRef.current?.applyMediaDimensions(natW, natH);
      if (nextDims && tapTargetRef.current) {
        const mutableT = tapTargetRef.current as { outerWidth?: number; outerHeight?: number };
        mutableT.outerWidth = nextDims.outerW;
        mutableT.outerHeight = nextDims.outerH;
      }
    });
    const artMat = new three.MeshStandardMaterial({
      map: artTex,
      emissiveMap: artTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.14,
      roughness: 0.55,
      metalness: 0.02,
      envMapIntensity: 0.25,
    });
    artworkMaterials.push(artMat);

    const existingDims = pbrLib.getFrameDimensions(imgPath);
    const scaleFactor = spec.actId ? 1.0 : Math.max(0.84, Math.min(1.06, spec.width / 1.56));
    const frameHandle = createDynamicRoyalFrame({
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
      worldCenter: spec.pos,
      worldRotY: spec.rotY,
      initialW: existingDims?.width ?? spec.width,
      initialH: existingDims?.height ?? spec.height,
      scaleFactor,
      includeGlassPane: true,
    });
    frameRef.current = frameHandle;
    frameGroups.push(frameHandle.group);

    frameHandle.hitMesh.userData.tapTargetId = spec.slotId;
    frameHandle.hitMesh.userData.tapKind = 'frame';
    hitMeshes.push(frameHandle.hitMesh);

    const curDims = frameHandle.getCurrentDimensions();
    const normalX = Math.sin(spec.rotY);
    const normalZ = Math.cos(spec.rotY);
    const standDist = 1.75;
    const standX = spec.pos[0] + normalX * standDist;
    const standZ = spec.pos[2] + normalZ * standDist;
    const lookYaw = Math.atan2(normalX, normalZ);
    const lookPitch = spec.slotId === 'hall-east-1'
      ? Math.atan2(spec.pos[1] - (spec.floorY + EYE_HEIGHT_M), standDist)
      : 0;

    const tapTarget: WallTapTargetSpec = {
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
      outerWidth: curDims.outerW,
      outerHeight: curDims.outerH,
    };
    tapTargetRef.current = tapTarget;
    tapTargets.push(tapTarget);

    frameRecords.push({
      spec,
      frameHandle,
      artMat,
      tapTarget,
      imagePath: imgPath,
    });
  }

  return {
    frameRecords,
    frameGroups,
    artworkMaterials,
    loadedPaths,
    hitMeshes,
    tapTargets,
  };
}

function applyHallManifestUpdates(
  built: BuiltFramesGroup,
  manifest: HallFramesManifest,
  pbrLib: PbrMaterialLibrary
): void {
  const bySlot = new Map(manifest.frames.map((f) => [f.slotId, f]));
  for (const rec of built.frameRecords) {
    const entry = bySlot.get(rec.spec.slotId);
    if (!entry) continue;
    (rec.tapTarget as { titleUrdu: string }).titleUrdu = entry.title;
    if (entry.imagePath !== rec.imagePath) {
      const nextTex = pbrLib.acquireFrameTexture(entry.imagePath, (w, h) => {
        rec.frameHandle.applyMediaDimensions(w, h);
      });
      built.loadedPaths.add(entry.imagePath);
      rec.artMat.map = nextTex;
      rec.artMat.emissiveMap = nextTex;
      rec.artMat.needsUpdate = true;
      rec.imagePath = entry.imagePath;
    } else {
      const d = pbrLib.getFrameDimensions(rec.imagePath);
      if (d) rec.frameHandle.applyMediaDimensions(d.width, d.height);
    }
  }
}

/**
 * Builds ONLY the Grand Hall architectural decor:
 * - Real-time 3D upper + ground analog wall clocks
 * - 8 Grand Hall & entrance golden photo frames (lazy-loading ONLY those 8 PNGs)
 * - 9 doorway closed-state blockers & thin opaque door backing recesses
 * - Entrance exit doorway trigger
 * ZERO room geometry or room-only textures are created here.
 */
export function buildHallClocksAndFrames(
  three: ThreeNamespace,
  materials: MansionInteriorMaterialBundle,
  pbrLib: PbrMaterialLibrary,
  doorPlacements: readonly RoomDoorPlacement[] = HALL_DOOR_PLACEMENTS,
  maxAnisotropy = 4
): MansionHallDecorHandle {
  const group = new three.Group();
  group.name = 'mansion-hall-clocks-and-frames';
  const clockLightsGroup = new three.Group();
  group.add(clockLightsGroup);

  const clockX = 0;
  const clockY = 6.15;
  const clockZ = -16.66;
  const groundClockX = 0.0;
  const groundClockY = 2.22;
  const groundClockZ = -16.66;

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
  const clockBrassParts: MergeGeometryPart[] = [];
  const clockWalnutParts: MergeGeometryPart[] = [];
  const clockDialParts: MergeGeometryPart[] = [];
  const clockGlassParts: MergeGeometryPart[] = [];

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

    const baseM = composeMat(three, cx, cy, cz, 0, 0, 0, scaleVal, scaleVal, scaleVal);
    clockWalnutParts.push({ geometry: clockBackGeo, matrix: baseM.clone().multiply(composeMat(three, 0, 0, -0.02)) });
    clockBrassParts.push(
      { geometry: bezelGeo, matrix: baseM.clone().multiply(composeMat(three, 0, 0, 0.05)) },
      { geometry: innerRimGeo, matrix: baseM.clone().multiply(composeMat(three, 0, 0, 0.07)) },
      { geometry: finialGeo, matrix: baseM.clone().multiply(composeMat(three, 0, 1.03, 0.04, 0, 0, 0, 0.75, 1.25, 0.55)) },
      { geometry: finialGeo, matrix: baseM.clone().multiply(composeMat(three, 0, -1.03, 0.04, 0, 0, 0, 0.65, 1.15, 0.55)) },
      { geometry: bossGeo, matrix: baseM.clone().multiply(composeMat(three, 0, 0, 0.114)) }
    );
    clockDialParts.push({ geometry: dialGeo, matrix: baseM.clone().multiply(composeMat(three, 0, 0, 0.056)) });
    clockGlassParts.push({ geometry: clockGlassGeo, matrix: baseM.clone().multiply(composeMat(three, 0, 0, 0.128)) });

    const hPiv = new three.Group();
    hPiv.position.z = 0.076;
    hPiv.add(new three.Mesh(hourHandGeo, handDarkMat));

    const mPiv = new three.Group();
    mPiv.position.z = 0.092;
    mPiv.add(new three.Mesh(minHandGeo, handDarkMat));

    const sPiv = new three.Group();
    sPiv.position.z = 0.106;
    sPiv.add(new three.Mesh(secHandGeo, secGoldMat));

    hourPivots.push(hPiv);
    minPivots.push(mPiv);
    secPivots.push(sPiv);

    cg.add(hPiv, mPiv, sPiv);
    cg.traverse((o) => {
      o.frustumCulled = false;
    });
    group.add(cg);
    return cg;
  }

  mountAnalogClock('antique-analog-wall-clock', clockX, clockY, clockZ, 1.0);
  mountAnalogClock('ground-analog-wall-clock', groundClockX, groundClockY, groundClockZ, 0.72);

  const mergedClockWalnutMesh = new three.Mesh(mergeStaticGeometries(three, clockWalnutParts), materials.carvedWalnut);
  const mergedClockBrassMesh = new three.Mesh(mergeStaticGeometries(three, clockBrassParts), materials.mirrorGoldBrass);
  const mergedClockDialMesh = new three.Mesh(mergeStaticGeometries(three, clockDialParts), dialMat);
  const mergedClockGlassMesh = new three.Mesh(mergeStaticGeometries(three, clockGlassParts), materials.photoFrameGlassMat);
  for (const cm of [mergedClockWalnutMesh, mergedClockBrassMesh, mergedClockDialMesh, mergedClockGlassMesh]) {
    cm.frustumCulled = false;
    group.add(cm);
  }

  // Closed-door blockers + 1 batched InstancedMesh for recessed jamb backing seals (1 draw call vs 9!)
  const doorBlockerMap = new Map<string, THREE.Mesh>();
  const doorSlotIndexMap = new Map<string, number>();
  const doorBlockerGeo = new three.BoxGeometry(2.05, 3.2, 0.54);
  const doorBackingGeo = new three.BoxGeometry(1.75, 3.05, 0.08);
  const doorBlockerMat = new three.MeshBasicMaterial();
  const doorBackingMat = new three.MeshStandardMaterial({
    color: 0x0b0806,
    roughness: 0.9,
    metalness: 0.02,
  });
  const doorBackingInstanced = new three.InstancedMesh(
    doorBackingGeo,
    doorBackingMat,
    doorPlacements.length
  );
  doorBackingInstanced.frustumCulled = false;
  const backingDummy = new three.Object3D();

  doorPlacements.forEach((door, slotIndex) => {
    const sinD = Math.sin(door.rotY);
    const cosD = Math.cos(door.rotY);

    const blockerMesh = new three.Mesh(doorBlockerGeo, doorBlockerMat);
    blockerMesh.position.set(door.x, door.yBase + 1.6, door.z);
    blockerMesh.rotation.y = door.rotY;
    blockerMesh.updateMatrixWorld(true);
    doorBlockerMap.set(door.actId, blockerMesh);
    doorSlotIndexMap.set(door.actId, slotIndex);

    backingDummy.position.set(
      door.x - sinD * (0.26 * door.scale),
      door.yBase + 1.52 * door.scale,
      door.z - cosD * (0.26 * door.scale)
    );
    backingDummy.rotation.set(0, door.rotY, 0);
    backingDummy.scale.setScalar(door.scale);
    backingDummy.updateMatrix();
    doorBackingInstanced.setMatrixAt(slotIndex, backingDummy.matrix);
  });
  doorBackingInstanced.instanceMatrix.needsUpdate = true;
  group.add(doorBackingInstanced);

  const artQuadGeo = new three.PlaneGeometry(1, 1);
  const tapBoxGeo = new three.BoxGeometry(1, 1, 1);
  const wallTapHitMat = new three.MeshBasicMaterial();

  const builtHallFrames = appendPhotoFrames(
    three,
    materials,
    pbrLib,
    HALL_FRAME_SPECS,
    artQuadGeo,
    tapBoxGeo,
    wallTapHitMat
  );
  for (const fg of builtHallFrames.frameGroups) {
    group.add(fg);
  }
  let hallManifestDisposed = false;
  if (typeof fetch === 'function') {
    void fetch('/data/hall-frames.json', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json && !hallManifestDisposed) {
          applyHallManifestUpdates(builtHallFrames, normalizeHallFramesManifest(json), pbrLib);
        }
      })
      .catch(() => {});
  }

  const wallTapHitMeshes: THREE.Mesh[] = [...builtHallFrames.hitMeshes];

  const clockHitMesh = new three.Mesh(tapBoxGeo, wallTapHitMat);
  clockHitMesh.position.set(clockX, clockY, clockZ + 0.1);
  clockHitMesh.scale.set(2.1, 2.1, 0.6);
  clockHitMesh.userData.tapTargetId = 'clock';
  clockHitMesh.userData.tapKind = 'clock';
  clockHitMesh.updateMatrixWorld(true);
  wallTapHitMeshes.push(clockHitMesh);

  const groundClockHitMesh = new three.Mesh(tapBoxGeo, wallTapHitMat);
  groundClockHitMesh.position.set(groundClockX, groundClockY, groundClockZ + 0.1);
  groundClockHitMesh.scale.set(1.55, 1.55, 0.6);
  groundClockHitMesh.userData.tapTargetId = 'ground-clock';
  groundClockHitMesh.userData.tapKind = 'clock';
  groundClockHitMesh.updateMatrixWorld(true);
  wallTapHitMeshes.push(groundClockHitMesh);

  const innerGateHit = new three.Mesh(tapBoxGeo, wallTapHitMat);
  innerGateHit.position.set(0, 2.9, 2.96);
  innerGateHit.scale.set(4.2, 6.6, 0.9);
  innerGateHit.userData.tapTargetId = 'entrance-exit';
  innerGateHit.userData.tapKind = 'gate';
  innerGateHit.updateMatrixWorld(true);
  wallTapHitMeshes.push(innerGateHit);

  // Clock illumination handled smoothly by Grand Hall chandelier lighting (keeps hall light shader tight!)
  void clockX;
  void groundClockX;

  const allStaticWallTapTargets = computeStaticWallTapTargets(0);
  const allSuiteNavDescriptors = computeAllSuiteNavDescriptors();

  function setDoorBackingVisible(actId: string, visible: boolean): void {
    const slotIndex = doorSlotIndexMap.get(actId);
    const door = slotIndex !== undefined ? doorPlacements[slotIndex] : undefined;
    if (slotIndex === undefined || !door) return;
    const sinD = Math.sin(door.rotY);
    const cosD = Math.cos(door.rotY);
    backingDummy.position.set(
      door.x - sinD * (0.26 * door.scale),
      door.yBase + 1.52 * door.scale,
      door.z - cosD * (0.26 * door.scale)
    );
    backingDummy.rotation.set(0, door.rotY, 0);
    backingDummy.scale.setScalar(visible ? door.scale : 0.0001);
    backingDummy.updateMatrix();
    doorBackingInstanced.setMatrixAt(slotIndex, backingDummy.matrix);
    doorBackingInstanced.instanceMatrix.needsUpdate = true;
  }

  function setStencilMasked(enabled: boolean): void {
    const mats: THREE.Material[] = [
      dialMat,
      handDarkMat,
      secGoldMat,
      doorBackingMat,
      ...builtHallFrames.artworkMaterials,
    ];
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

  function update(): void {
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
  }

  function dispose(): void {
    hallManifestDisposed = true;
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
    mergedClockWalnutMesh.geometry.dispose();
    mergedClockBrassMesh.geometry.dispose();
    mergedClockDialMesh.geometry.dispose();
    mergedClockGlassMesh.geometry.dispose();
    handDarkMat.dispose();
    secGoldMat.dispose();
    doorBlockerGeo.dispose();
    doorBackingGeo.dispose();
    doorBlockerMat.dispose();
    doorBackingMat.dispose();
    artQuadGeo.dispose();
    tapBoxGeo.dispose();
    wallTapHitMat.dispose();
    for (const m of builtHallFrames.artworkMaterials) {
      m.map = null;
      m.emissiveMap = null;
      m.dispose();
    }
    for (const imgPath of builtHallFrames.loadedPaths) {
      pbrLib.releaseFrameTexture(imgPath);
    }
  }

  update();

  return {
    group,
    clockLightsGroup,
    getDoorBlockerMesh: (actId: string) => doorBlockerMap.get(actId) ?? null,
    getWallTapHitMeshes: () => wallTapHitMeshes,
    getWallTapTargets: () => allStaticWallTapTargets,
    getSuiteNavDescriptors: () => allSuiteNavDescriptors,
    setDoorBackingVisible,
    setStencilMasked,
    update,
    dispose,
  };
}

/**
 * Lazily builds ONLY ONE spacious furnished Royal Suite (`ROOM_1`..`ROOM_9`) on demand:
 * - Renders in `<= 28` draw calls when GRAND_HALL is hibernated
 * - Uses shared PbrMaterialLibrary materials & lazy-loads only this room's frame PNGs
 * - Includes `1` room light, contact shadows, room-local exit door & interior hit boxes
 */
export function buildSingleSuiteRoom(
  three: ThreeNamespace,
  materials: MansionInteriorMaterialBundle,
  pbrLib: PbrMaterialLibrary,
  door: HallDoorPlacement,
  floorOffsetY = 0,
  options?: { readonly shadowMapSize?: number; readonly maxAnisotropy?: number }
): MansionSingleRoomHandle {
  if (door.roomId === 'ROOM_2') {
    return buildMemoryGalleryRoom(three, materials, pbrLib, door, floorOffsetY, options);
  }
  if (door.roomId === 'ROOM_1') {
    return buildRoyalLibraryRoom(three, materials, pbrLib, door, floorOffsetY, options);
  }
  if (door.roomId === 'ROOM_3') {
    return buildStargazingStudyRoom(three, materials, door, floorOffsetY);
  }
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
  const roomShadowSpecs: {
    x: number;
    y: number;
    z: number;
    w: number;
    d: number;
    rotY: number;
    isRect: number;
    opacity: number;
  }[] = [];
  const vRoomTmp = new three.Vector3();
  const pushRoomShadow = (
    lx: number,
    ly: number,
    lz: number,
    w: number,
    d: number,
    rotY: number,
    isRect: number,
    opacity: number
  ): void => {
    vRoomTmp.set(lx, ly, lz).applyMatrix4(suiteOriginMat);
    roomShadowSpecs.push({
      x: vRoomTmp.x,
      y: vRoomTmp.y,
      z: vRoomTmp.z,
      w,
      d,
      rotY: door.rotY + rotY,
      isRect,
      opacity,
    });
  };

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
      geometry: new three.BoxGeometry(2.3, 0.14, 1.3),
      matrix: doorFrameMat.clone().multiply(composeMat(three, 0, -0.06, 0.1)),
    });
  } else if (isSideDoor) {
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
  } else {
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
      geometry: new three.BoxGeometry(2.3, 0.14, vestibuleLen + 1.0),
      matrix: doorFrameMat.clone().multiply(composeMat(three, 0, -0.06, vestibuleCenterZ + 0.2)),
    });
  }

  const halfW = SUITE_WIDTH * 0.5;
  const midZ = -SUITE_DEPTH * 0.5;
  const doorLocalXInSuite = -lateralX;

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

  // High-Contrast Deep Walnut Lower Wainscoting (0..0.96m) + Crisp Brushed-Gold Dado Trim & Ceiling Cornice
  const dadoH = 0.96;
  wainscotParts.push(
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.04, dadoH, 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, dadoH * 0.5, -SUITE_DEPTH + 0.04)) },
    { geometry: new three.BoxGeometry(0.06, dadoH, SUITE_DEPTH - 0.04), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + 0.04, dadoH * 0.5, midZ)) },
    { geometry: new three.BoxGeometry(0.06, dadoH, SUITE_DEPTH - 0.04), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - 0.04, dadoH * 0.5, midZ)) }
  );
  const frontLeftSpan = Math.max(0.2, (doorLocalXInSuite - 0.92) - (-halfW + 0.05));
  const frontRightSpan = Math.max(0.2, (halfW - 0.05) - (doorLocalXInSuite + 0.92));
  wainscotParts.push(
    { geometry: new three.BoxGeometry(frontLeftSpan, dadoH, 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + 0.05 + frontLeftSpan * 0.5, dadoH * 0.5, -0.02)) },
    { geometry: new three.BoxGeometry(frontRightSpan, dadoH, 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - 0.05 - frontRightSpan * 0.5, dadoH * 0.5, -0.02)) }
  );
  goldTrimParts.push(
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.06, 0.08, 0.09), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, dadoH + 0.04, -SUITE_DEPTH + 0.055)) },
    { geometry: new three.BoxGeometry(0.09, 0.08, SUITE_DEPTH - 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + 0.055, dadoH + 0.04, midZ)) },
    { geometry: new three.BoxGeometry(0.09, 0.08, SUITE_DEPTH - 0.06), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - 0.055, dadoH + 0.04, midZ)) },
    { geometry: new three.BoxGeometry(frontLeftSpan, 0.08, 0.09), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + 0.05 + frontLeftSpan * 0.5, dadoH + 0.04, -0.02)) },
    { geometry: new three.BoxGeometry(frontRightSpan, 0.08, 0.09), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - 0.05 - frontRightSpan * 0.5, dadoH + 0.04, -0.02)) },
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.22, 0.06, 0.08), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.16, -SUITE_DEPTH + 0.08)) },
    { geometry: new three.BoxGeometry(0.08, 0.06, SUITE_DEPTH - 0.22), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + 0.08, suiteH - 0.16, midZ)) },
    { geometry: new three.BoxGeometry(0.08, 0.06, SUITE_DEPTH - 0.22), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - 0.08, suiteH - 0.16, midZ)) }
  );

  moldingParts.push(
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.2, 0.16, 0.14), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.09, -SUITE_DEPTH + 0.12)) },
    { geometry: new three.BoxGeometry(SUITE_WIDTH - 0.2, 0.16, 0.14), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.09, -0.12)) },
    { geometry: new three.BoxGeometry(0.14, 0.16, SUITE_DEPTH - 0.2), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + 0.12, suiteH - 0.09, midZ)) },
    { geometry: new three.BoxGeometry(0.14, 0.16, SUITE_DEPTH - 0.2), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - 0.12, suiteH - 0.09, midZ)) }
  );

  const leftCheekW = Math.max(0.2, doorLocalXInSuite - 0.98 - -halfW);
  const rightCheekW = Math.max(0.2, halfW - (doorLocalXInSuite + 0.98));
  obstacleParts.push(
    { geometry: new three.BoxGeometry(SUITE_WIDTH + 0.4, suiteH, 0.36), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH * 0.5, -SUITE_DEPTH - 0.05)) },
    { geometry: new three.BoxGeometry(0.36, suiteH, SUITE_DEPTH + 0.4), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW - 0.05, suiteH * 0.5, midZ)) },
    { geometry: new three.BoxGeometry(0.36, suiteH, SUITE_DEPTH + 0.4), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW + 0.05, suiteH * 0.5, midZ)) },
    { geometry: new three.BoxGeometry(leftCheekW, suiteH, 0.36), matrix: suiteOriginMat.clone().multiply(composeMat(three, -halfW + leftCheekW * 0.5, suiteH * 0.5, -0.08)) },
    { geometry: new three.BoxGeometry(rightCheekW, suiteH, 0.36), matrix: suiteOriginMat.clone().multiply(composeMat(three, halfW - rightCheekW * 0.5, suiteH * 0.5, -0.08)) }
  );

  // Enlarged Tiered Suite Crystal Chandelier (~1.40x) + Sconces
  brassParts.push(
    { geometry: new three.CylinderGeometry(0.04, 0.04, 0.62, 8), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.31, midZ)) },
    { geometry: new three.TorusGeometry(1.30, 0.048, 8, 22), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 0.78, midZ, 0, Math.PI * 0.5)) },
    { geometry: new three.TorusGeometry(0.84, 0.036, 6, 16), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 1.12, midZ, 0, Math.PI * 0.5)) },
    { geometry: new three.TorusGeometry(0.44, 0.028, 6, 14), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 1.42, midZ, 0, Math.PI * 0.5)) }
  );
  for (let k = 0; k < 12; k += 1) {
    const a = (k / 12) * Math.PI * 2;
    coveParts.push({
      geometry: new three.OctahedronGeometry(0.088, 0),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, Math.cos(a) * 1.30, suiteH - 0.66, midZ + Math.sin(a) * 1.30)),
    });
    crystalParts.push({
      geometry: new three.OctahedronGeometry(0.11, 0),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, Math.cos(a) * 1.30, suiteH - 0.98, midZ + Math.sin(a) * 1.30, 0, 0, 0, 0.7, 2.0, 0.7)),
    });
  }
  for (let k = 0; k < 8; k += 1) {
    const a = (k / 8) * Math.PI * 2;
    coveParts.push({
      geometry: new three.OctahedronGeometry(0.072, 0),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, Math.cos(a) * 0.84, suiteH - 1.01, midZ + Math.sin(a) * 0.84)),
    });
    crystalParts.push({
      geometry: new three.OctahedronGeometry(0.092, 0),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, Math.cos(a) * 0.84, suiteH - 1.30, midZ + Math.sin(a) * 0.84, 0, 0, 0, 0.68, 1.9, 0.68)),
    });
  }
  crystalParts.push({
    geometry: new three.OctahedronGeometry(0.17, 0),
    matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, suiteH - 1.66, midZ, 0, 0, 0, 0.85, 2.05, 0.85)),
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

  rugParts.push({
    geometry: new three.BoxGeometry(8.6, 0.018, 10.2),
    matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.009, midZ)),
  });

  function pushPlanter(lx: number, ly: number, lz: number): void {
    const baseMat = suiteOriginMat.clone().multiply(composeMat(three, lx, ly, lz));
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

  const LOUNGE_ROOMS = new Set(['act-1', 'act-4', 'upper-2']);
  const STUDY_ROOMS = new Set(['act-2', 'act-5', 'upper-3']);

  if (LOUNGE_ROOMS.has(door.actId)) {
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
    walnutParts.push(
      { geometry: new three.CylinderGeometry(0.36, 0.36, 0.05, 12), matrix: suiteOriginMat.clone().multiply(composeMat(three, -2.5, 0.64, midZ - 2.15)) },
      { geometry: new three.CylinderGeometry(0.05, 0.14, 0.62, 8), matrix: suiteOriginMat.clone().multiply(composeMat(three, -2.5, 0.31, midZ - 2.15)) }
    );
    brassParts.push({ geometry: new three.CylinderGeometry(0.045, 0.1, 0.26, 8), matrix: suiteOriginMat.clone().multiply(composeMat(three, -2.5, 0.78, midZ - 2.15)) });
    coveParts.push({ geometry: new three.CylinderGeometry(0.15, 0.26, 0.28, 10), matrix: suiteOriginMat.clone().multiply(composeMat(three, -2.5, 1.02, midZ - 2.15)) });
    pushPlanter(3.6, 0, -SUITE_DEPTH + 1.15);
    pushRoomShadow(3.6, 0.012, -SUITE_DEPTH + 1.15, 1.05, 1.05, 0, 0, 0.45);
    pushPlanter(-3.6, 0, -SUITE_DEPTH + 1.15);
    pushRoomShadow(-3.6, 0.012, -SUITE_DEPTH + 1.15, 1.05, 1.05, 0, 0, 0.45);
    pushRoomShadow(-2.55, 0.022, midZ, 1.48, 3.5, 0, 1, 0.52);
    pushRoomShadow(-0.65, 0.022, midZ, 1.42, 2.55, 0, 1, 0.44);
    pushRoomShadow(-2.5, 0.022, midZ - 2.15, 1.0, 1.0, 0, 0, 0.42);
    obstacleParts.push(
      { geometry: new three.BoxGeometry(1.3, 1.2, 4.2), matrix: suiteOriginMat.clone().multiply(composeMat(three, -2.55, 0.6, midZ - 0.3)) },
      { geometry: new three.BoxGeometry(1.25, 0.8, 2.4), matrix: suiteOriginMat.clone().multiply(composeMat(three, -0.65, 0.4, midZ)) }
    );
  } else if (STUDY_ROOMS.has(door.actId)) {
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
    velvetSapphireParts.push(
      { geometry: new three.BoxGeometry(0.58, 0.1, 0.54), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.51, midZ - 1.34)) },
      { geometry: new three.BoxGeometry(0.6, 0.62, 0.12), matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.84, midZ - 1.6)) }
    );
    brassParts.push({ geometry: new three.CylinderGeometry(0.04, 0.1, 0.28, 8), matrix: suiteOriginMat.clone().multiply(composeMat(three, -0.78, 0.94, midZ - 0.25)) });
    coveParts.push({ geometry: new three.CylinderGeometry(0.13, 0.22, 0.22, 10), matrix: suiteOriginMat.clone().multiply(composeMat(three, -0.78, 1.14, midZ - 0.25)) });
    pushPlanter(-3.6, 0, -SUITE_DEPTH + 1.15);
    pushRoomShadow(-3.6, 0.012, -SUITE_DEPTH + 1.15, 1.05, 1.05, 0, 0, 0.45);
    pushPlanter(3.6, 0, -SUITE_DEPTH + 1.15);
    pushRoomShadow(3.6, 0.012, -SUITE_DEPTH + 1.15, 1.05, 1.05, 0, 0, 0.45);
    pushRoomShadow(0, 0.022, midZ - 0.4, 2.65, 1.45, 0, 1, 0.5);
    pushRoomShadow(0, 0.022, midZ - 1.35, 1.05, 1.05, 0, 1, 0.46);
    obstacleParts.push({
      geometry: new three.BoxGeometry(2.4, 1.2, 2.2),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.6, midZ - 0.9)),
    });
  } else {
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
    pushPlanter(-3.6, 0, -SUITE_DEPTH + 1.15);
    pushPlanter(3.6, 0, -SUITE_DEPTH + 1.15);
    pushRoomShadow(-3.6, 0.012, -SUITE_DEPTH + 1.15, 1.05, 1.05, 0, 0, 0.45);
    pushRoomShadow(3.6, 0.012, -SUITE_DEPTH + 1.15, 1.05, 1.05, 0, 0, 0.45);
    pushRoomShadow(-1.95, 0.022, midZ - 0.4, 1.35, 1.35, 0.5, 1, 0.48);
    pushRoomShadow(1.95, 0.022, midZ - 0.4, 1.35, 1.35, -0.5, 1, 0.48);
    pushRoomShadow(0, 0.022, midZ - 0.8, 1.45, 1.45, 0, 0, 0.44);
    obstacleParts.push({
      geometry: new three.BoxGeometry(4.9, 1.2, 1.7),
      matrix: suiteOriginMat.clone().multiply(composeMat(three, 0, 0.6, midZ - 0.5)),
    });
  }

  // Room Golden Photo Frames (lazy-loads ONLY this room's PNGs!)
  const vTmp = new three.Vector3();
  const roomFrameSpecs: RoomFramePlacementSpec[] = [];
  const pushRoomFrame = (slotId: string, lx: number, ly: number, lz: number, lRotY: number, w: number, h: number) => {
    vTmp.set(lx, ly, lz).applyMatrix4(suiteOriginMat);
    roomFrameSpecs.push({
      slotId,
      actId: door.actId,
      pos: [vTmp.x, vTmp.y, vTmp.z],
      rotY: door.rotY + lRotY,
      width: w,
      height: h,
      floorY: worldRoomFloorY,
    });
  };
  pushRoomFrame(`room-${door.actId}-frame-1`, 0, EYE_HEIGHT_M, -SUITE_DEPTH + 0.05, 0, 2.15, 1.56);
  pushRoomFrame(`room-${door.actId}-frame-2`, halfW - 0.05, EYE_HEIGHT_M, midZ, -Math.PI * 0.5, 1.88, 1.42);

  const artQuadGeo = new three.PlaneGeometry(1, 1);
  const tapBoxGeo = new three.BoxGeometry(1, 1, 1);
  const wallTapHitMat = new three.MeshBasicMaterial();
  const builtRoomFrames = appendPhotoFrames(
    three,
    materials,
    pbrLib,
    roomFrameSpecs,
    artQuadGeo,
    tapBoxGeo,
    wallTapHitMat
  );

  // Combine suite static meshes cleanly by material so draw calls stay <= 24!
  const addMergedIfNonEmpty = (parts: MergeGeometryPart[], mat: THREE.Material) => {
    if (parts.length === 0) return null;
    const mesh = new three.Mesh(mergeStaticGeometries(three, parts), mat);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    group.add(mesh);
    return mesh;
  };

  const trackedGeometries: THREE.BufferGeometry[] = [];
  const trackMesh = (m: THREE.Mesh | null) => {
    if (m) trackedGeometries.push(m.geometry);
  };

  trackMesh(addMergedIfNonEmpty(wallParts, materials.suiteWallUpperMat));
  trackMesh(addMergedIfNonEmpty(ceilingParts, materials.suiteCeilingMat));
  trackMesh(addMergedIfNonEmpty(wainscotParts, materials.suiteWainscotMat));
  trackMesh(addMergedIfNonEmpty(moldingParts, materials.ivoryMolding));
  trackMesh(addMergedIfNonEmpty(goldTrimParts, materials.mirrorGoldBrass));
  trackMesh(addMergedIfNonEmpty(carraraParts, materials.brightStairMarble));
  trackMesh(addMergedIfNonEmpty(floorParts, materials.hardwoodFloorMat));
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

  for (const fg of builtRoomFrames.frameGroups) {
    group.add(fg);
  }
  let roomManifestDisposed = false;
  if (typeof fetch === 'function') {
    void fetch('/data/hall-frames.json', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json && !roomManifestDisposed) {
          applyHallManifestUpdates(builtRoomFrames, normalizeHallFramesManifest(json), pbrLib);
        }
      })
      .catch(() => {});
  }

  // Room-local Contact Shadows under furniture & planters (MultiplyBlending)
  const shadowGeo = new three.BufferGeometry();
  if (roomShadowSpecs.length > 0) {
    const sc = roomShadowSpecs.length;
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
      const sh = roomShadowSpecs[i]!;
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
    shadowGeo.setAttribute('position', new three.BufferAttribute(sPos, 3));
    shadowGeo.setAttribute('uv', new three.BufferAttribute(sUv, 2));
    shadowGeo.setAttribute('aShadowMeta', new three.BufferAttribute(sMeta, 2));
    const roomContactShadowMesh = new three.Mesh(shadowGeo, materials.contactShadowMat);
    roomContactShadowMesh.frustumCulled = false;
    roomContactShadowMesh.renderOrder = 1;
    group.add(roomContactShadowMesh);
  }
  trackedGeometries.push(shadowGeo);

  // Room-local Carved Exit Door Shutters + Brass Hardware (visible while GRAND_HALL is hibernated!)
  const s = door.scale;
  const shutterGeo = createCarvedDoorLeafGeometry(three, 0.76 * s, 2.84 * s, 0.12 * s);
  shutterGeo.translate(0.38 * s, 1.42 * s, 0);
  const leftExitLeaf = new three.Mesh(shutterGeo, materials.mahoganyDoorMat);
  const rightExitGeo = createCarvedDoorLeafGeometry(three, 0.76 * s, 2.84 * s, 0.12 * s);
  rightExitGeo.translate(-0.38 * s, 1.42 * s, 0);
  const rightExitLeaf = new three.Mesh(rightExitGeo, materials.mahoganyDoorMat);
  const hardwareGeo = createDoorHardwareGeometry(three);
  const leftHardware = new three.Mesh(hardwareGeo, materials.mirrorSilverHardware);
  leftHardware.position.set(0.62 * s, 1.2 * s, 0);
  leftHardware.scale.setScalar(s);
  leftExitLeaf.add(leftHardware);
  const rightHardware = new three.Mesh(hardwareGeo, materials.mirrorSilverHardware);
  rightHardware.position.set(-0.62 * s, 1.2 * s, 0);
  rightHardware.scale.set(-s, s, s);
  rightExitLeaf.add(rightHardware);
  trackedGeometries.push(hardwareGeo);
  const hingeOffset = 0.77 * s;
  leftExitLeaf.position.set(
    door.x + sinD * (0.12 * s) - cosD * hingeOffset,
    door.yBase,
    door.z + cosD * (0.12 * s) + sinD * hingeOffset
  );
  rightExitLeaf.position.set(
    door.x + sinD * (0.12 * s) + cosD * hingeOffset,
    door.yBase,
    door.z + cosD * (0.12 * s) - sinD * hingeOffset
  );
  leftExitLeaf.rotation.y = door.rotY;
  rightExitLeaf.rotation.y = door.rotY;
  leftExitLeaf.frustumCulled = false;
  rightExitLeaf.frustumCulled = false;
  leftExitLeaf.visible = false;
  rightExitLeaf.visible = false;
  group.add(leftExitLeaf, rightExitLeaf);

  // Sunlit Warm Grand Hall Vista Alcove visible through open room doorway when GRAND_HALL is hibernated
  const hallVistaGroup = new three.Group();
  const hvBackWall = new three.Mesh(tapBoxGeo, materials.creamMarbleWall);
  hvBackWall.position.set(door.x + sinD * (3.6 * s), door.yBase + 2.0 * s, door.z + cosD * (3.6 * s));
  hvBackWall.rotation.y = door.rotY;
  hvBackWall.scale.set(4.6, 4.2, 0.14);
  const hvFloor = new three.Mesh(tapBoxGeo, materials.inlaidFloorMarble);
  hvFloor.position.set(door.x + sinD * (1.8 * s), door.yBase - 0.06, door.z + cosD * (1.8 * s));
  hvFloor.rotation.y = door.rotY;
  hvFloor.scale.set(4.4, 0.12, 3.8);
  const hvLeftWall = new three.Mesh(tapBoxGeo, materials.creamMarbleWall);
  hvLeftWall.position.set(door.x + sinD * (1.8 * s) - cosD * 2.1, door.yBase + 2.0 * s, door.z + cosD * (1.8 * s) + sinD * 2.1);
  hvLeftWall.rotation.y = door.rotY;
  hvLeftWall.scale.set(0.14, 4.2, 3.8);
  const hvRightWall = new three.Mesh(tapBoxGeo, materials.creamMarbleWall);
  hvRightWall.position.set(door.x + sinD * (1.8 * s) + cosD * 2.1, door.yBase + 2.0 * s, door.z + cosD * (1.8 * s) - sinD * 2.1);
  hvRightWall.rotation.y = door.rotY;
  hvRightWall.scale.set(0.14, 4.2, 3.8);
  const hvCeiling = new three.Mesh(tapBoxGeo, materials.suiteCeilingMat);
  hvCeiling.position.set(door.x + sinD * (1.8 * s), door.yBase + 3.65 * s, door.z + cosD * (1.8 * s));
  hvCeiling.rotation.y = door.rotY;
  hvCeiling.scale.set(4.4, 0.14, 3.8);
  hallVistaGroup.add(hvBackWall, hvFloor, hvCeiling, hvLeftWall, hvRightWall);
  for (const child of hallVistaGroup.children) {
    child.frustumCulled = false;
  }
  hallVistaGroup.frustumCulled = false;
  hallVistaGroup.visible = false;
  group.add(hallVistaGroup);

  // Room-local Hit Meshes: interior frames + room exit door + foyer entrance tap
  const roomExitHitMesh = new three.Mesh(tapBoxGeo, wallTapHitMat);
  roomExitHitMesh.position.set(
    door.x - sinD * (0.36 * s),
    door.yBase + EYE_HEIGHT_M * s,
    door.z - cosD * (0.36 * s)
  );
  roomExitHitMesh.rotation.y = door.rotY;
  roomExitHitMesh.scale.set(2.2, 3.3, 0.9);
  roomExitHitMesh.userData.roomExitDoorActId = door.actId;
  roomExitHitMesh.updateMatrixWorld(true);

  const wallTapHitMeshes: THREE.Mesh[] = [...builtRoomFrames.hitMeshes, roomExitHitMesh];

  // Glare-Free Diffuse-First Golden Suite Lighting (elevated, physical decay = 2.0)
  const roomShadowSize = options?.shadowMapSize ?? 1024;
  vTmp.set(0, suiteH - 0.85, midZ).applyMatrix4(suiteOriginMat);
  const roomLight = new three.PointLight(0xffdf9e, 50, 36, 2.0);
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

  const colliderDummyMat = new three.MeshBasicMaterial();
  const walkableMesh = new three.Mesh(mergeStaticGeometries(three, walkableParts), colliderDummyMat);
  walkableMesh.position.y = floorOffsetY;
  walkableMesh.updateMatrixWorld(true);
  const obstacleMesh = new three.Mesh(mergeStaticGeometries(three, obstacleParts), colliderDummyMat);
  obstacleMesh.position.y = floorOffsetY;
  obstacleMesh.updateMatrixWorld(true);

  const roomWallTapTargets = builtRoomFrames.tapTargets;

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
    roomManifestDisposed = true;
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
    for (const m of builtRoomFrames.artworkMaterials) {
      m.map = null;
      m.emissiveMap = null;
      m.dispose();
    }
    for (const imgPath of builtRoomFrames.loadedPaths) {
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
    getWallTapTargets: () => roomWallTapTargets,
    getWalkBounds: () => defaultWalkBounds,
    setLightsVisible,
    setExitDoorOpenProgress,
    setExitDoorVisible,
    dispose,
  };
}
