import type * as THREE from 'three';
import { BIRTHDAY_LETTER_CONTENT } from '@core/contracts/birthday-letter';
import type { BirthdayMomentStage } from '@core/contracts/three-stage';
import type { ThreeNamespace } from '../loader';

export interface BirthdayBalloonAndLetterHandle {
  readonly group: THREE.Group;
  getInteractiveHitMeshes(): THREE.Object3D[];
  getStage(): BirthdayMomentStage;
  triggerEntranceBalloon(): void;
  handleBalloonTapped(camPos: THREE.Vector3, camForward: THREE.Vector3): boolean;
  handleLetterTapped(
    camPos: THREE.Vector3,
    camForward: THREE.Vector3,
    camAspect: number,
    camFovDeg?: number
  ): boolean;
  closeLetter(): boolean;
  setWarmupVisible(visible: boolean): void;
  reset(): void;
  update(
    dtSec: number,
    elapsedSec: number,
    camera?: THREE.PerspectiveCamera
  ): BirthdayMomentStage;
  dispose(): void;
}

const POP_SPARKLE_COUNT = 220;
const BALLOON_ANCHOR: readonly [number, number, number] = [0, 2.04, -3.35];

function createHeartGeometry(
  three: ThreeNamespace,
  targetWidth: number,
  targetHeight: number,
  bevelThickness: number,
  targetDepth = 0.68,
  radialPuffAmp = 0.16
): THREE.BufferGeometry {
  const shape = new three.Shape();
  shape.moveTo(0, -0.52);
  shape.bezierCurveTo(0.36, -0.28, 0.72, 0.08, 0.72, 0.36);
  shape.bezierCurveTo(0.72, 0.62, 0.46, 0.78, 0.22, 0.74);
  shape.bezierCurveTo(0.08, 0.72, 0.02, 0.62, 0, 0.54);
  shape.bezierCurveTo(-0.02, 0.62, -0.08, 0.72, -0.22, 0.74);
  shape.bezierCurveTo(-0.46, 0.78, -0.72, 0.62, -0.72, 0.36);
  shape.bezierCurveTo(-0.72, 0.08, -0.36, -0.28, 0, -0.52);

  const geo = new three.ExtrudeGeometry(shape, {
    depth: 0.16,
    bevelEnabled: true,
    bevelSegments: 10,
    steps: 1,
    bevelSize: bevelThickness,
    bevelThickness,
    curveSegments: 28,
  });
  geo.center();
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  if (bb) {
    const curW = Math.max(0.001, bb.max.x - bb.min.x);
    const curH = Math.max(0.001, bb.max.y - bb.min.y);
    const curD = Math.max(0.001, bb.max.z - bb.min.z);
    // Slightly inflate front/back depth smoothly so the heart looks plump like a mylar/latex heart balloon
    geo.scale(targetWidth / curW, targetHeight / curH, targetDepth / curD);
  }
  // Subtle pneumatic puff outward near the center equator for natural 3D balloon curvature
  const posAttr = geo.getAttribute('position');
  if (posAttr && radialPuffAmp > 0) {
    const hw = targetWidth * 0.52;
    const hh = targetHeight * 0.52;
    for (let i = 0; i < posAttr.count; i += 1) {
      const vx = posAttr.getX(i) / hw;
      const vy = posAttr.getY(i) / hh;
      const vz = posAttr.getZ(i);
      const radialPuff = Math.max(0, 1 - (vx * vx * 0.65 + vy * vy * 0.55));
      posAttr.setZ(i, vz + Math.sign(vz || 1) * radialPuff * radialPuffAmp);
    }
    posAttr.needsUpdate = true;
    geo.computeVertexNormals();
  }
  return geo;
}

function fractSeed(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOutCubic(t: number): number {
  const u = clamp01(t);
  return 1 - Math.pow(1 - u, 3);
}

function easeInOutCubic(t: number): number {
  const u = clamp01(t);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

function drawHeroBalloonLabelCanvas(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Translucent ruby-gold sheen radial emblem nestled seamlessly inside the crimson heart
  const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.48, w * 0.04, w * 0.5, h * 0.5, w * 0.45);
  bgGrad.addColorStop(0, 'rgba(130, 8, 22, 0.74)');
  bgGrad.addColorStop(0.65, 'rgba(98, 6, 18, 0.48)');
  bgGrad.addColorStop(1, 'rgba(72, 4, 14, 0)');
  ctx.fillStyle = bgGrad;
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, w * 0.45, 0, Math.PI * 2);
  ctx.fill();

  // Golden double crest arc framing the calligraphy
  ctx.strokeStyle = 'rgba(248, 214, 122, 0.85)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, w * 0.4, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 242, 198, 0.55)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, w * 0.365, 0, Math.PI * 2);
  ctx.stroke();

  // Upper Line: Luminous Metallic Gold "Happy Birthday"
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(255, 214, 110, 0.85)';
  ctx.shadowBlur = 22;
  ctx.fillStyle = '#ffe99e';
  ctx.font = 'italic 700 72px Georgia, "Times New Roman", serif';
  ctx.fillText(BIRTHDAY_LETTER_CONTENT.balloonTopText, w * 0.5, h * 0.33);

  // Ornamental gold heart divider
  ctx.strokeStyle = 'rgba(248, 214, 122, 0.9)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(w * 0.28, h * 0.42);
  ctx.lineTo(w * 0.72, h * 0.42);
  ctx.stroke();

  // Center Hero Name in gleaming Liquid-Gold Urdu Nastaleeq: "رُخسار"
  ctx.shadowColor = 'rgba(255, 218, 108, 0.95)';
  ctx.shadowBlur = 30;
  ctx.fillStyle = '#ffeca6';
  ctx.direction = 'rtl';
  ctx.font = 'bold 164px "Noto Nastaliq Urdu", "Noto Naskh Arabic", serif';
  ctx.fillText(BIRTHDAY_LETTER_CONTENT.balloonHeroUrduName, w * 0.5, h * 0.59);
  ctx.direction = 'ltr';

  // Subtle gold tap cue at lower apex
  ctx.shadowBlur = 12;
  ctx.fillStyle = 'rgba(255, 236, 178, 0.92)';
  ctx.font = '600 28px Georgia, serif';
  ctx.fillText('TAP HEART TO POP', w * 0.5, h * 0.77);
}

function drawWaxSealCanvas(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const grad = ctx.createRadialGradient(w * 0.42, h * 0.38, 12, w * 0.5, h * 0.5, w * 0.48);
  grad.addColorStop(0, '#c82d42');
  grad.addColorStop(0.7, '#8d1527');
  grad.addColorStop(1, '#580a17');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, w * 0.46, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#f2cc6e';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, w * 0.4, 0, Math.PI * 2);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'rtl';
  ctx.fillStyle = '#ffe9a8';
  ctx.shadowColor = 'rgba(255, 216, 120, 0.65)';
  ctx.shadowBlur = 10;
  ctx.font = 'bold 74px "Noto Nastaliq Urdu", serif';
  ctx.fillText(BIRTHDAY_LETTER_CONTENT.balloonHeroUrduName, w * 0.5, h * 0.54);
  ctx.direction = 'ltr';
}

function wrapUrduLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const cand = current ? `${current} ${word}` : word;
    if (ctx.measureText(cand).width <= maxWidth) {
      current = cand;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawCornerMedallion(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#c99935';
  ctx.strokeStyle = '#7e5514';
  ctx.lineWidth = 3;
  for (let p = 0; p < 8; p += 1) {
    ctx.save();
    ctx.rotate((p * Math.PI) / 4);
    ctx.beginPath();
    ctx.ellipse(0, -radius * 0.56, radius * 0.22, radius * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = '#8b1728';
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.28, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawParchmentLetterPageCanvas(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const s = w / 2048;
  const URDU_FONT = '"Jameel Noori Nastaleeq", "Noto Nastaliq Urdu", "Urdu Typesetting", serif';

  // Rich crimson velvet edge border surrounding luminous ivory parchment (#fcf9f2)
  ctx.fillStyle = '#6f1122';
  ctx.fillRect(0, 0, w, h);

  const paperGrad = ctx.createRadialGradient(w * 0.5, h * 0.44, w * 0.08, w * 0.5, h * 0.5, w * 0.72);
  paperGrad.addColorStop(0, '#fcf9f2');
  paperGrad.addColorStop(0.74, '#faf4e6');
  paperGrad.addColorStop(1, '#f0e2c6');
  ctx.fillStyle = paperGrad;
  ctx.beginPath();
  ctx.roundRect(38 * s, 38 * s, w - 76 * s, h - 76 * s, 28 * s);
  ctx.fill();

  // Ornate Double Liquid-Gold & Rose-Gold Mughal Border
  const outerPad = 62 * s;
  const innerPad = 98 * s;
  const goldGrad = ctx.createLinearGradient(0, 0, w, h);
  goldGrad.addColorStop(0, '#b38122');
  goldGrad.addColorStop(0.5, '#f0cf72');
  goldGrad.addColorStop(1, '#9c6e1b');

  ctx.strokeStyle = goldGrad;
  ctx.lineWidth = 18 * s;
  ctx.strokeRect(outerPad, outerPad, w - outerPad * 2, h - outerPad * 2);

  ctx.strokeStyle = 'rgba(210, 146, 86, 0.85)';
  ctx.lineWidth = 6 * s;
  ctx.strokeRect(innerPad, innerPad, w - innerPad * 2, h - innerPad * 2);

  // Scalloped liquid-gold lace filigree along top, bottom, and side borders
  ctx.strokeStyle = 'rgba(196, 148, 46, 0.58)';
  ctx.lineWidth = 4 * s;
  const scallopSpan = w - innerPad * 2 - 36 * s;
  const scallopCount = 24;
  const scallopR = scallopSpan / (scallopCount * 2);
  for (let i = 0; i < scallopCount; i += 1) {
    const sx = innerPad + 18 * s + scallopR * (i * 2 + 1);
    ctx.beginPath();
    ctx.arc(sx, innerPad + 8 * s, scallopR, 0, Math.PI, false);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sx, h - innerPad - 8 * s, scallopR, Math.PI, 0, false);
    ctx.stroke();
  }

  const sideScallopSpan = h - innerPad * 2 - 36 * s;
  const sideScallopCount = 28;
  const sideScallopR = sideScallopSpan / (sideScallopCount * 2);
  for (let i = 0; i < sideScallopCount; i += 1) {
    const sy = innerPad + 18 * s + sideScallopR * (i * 2 + 1);
    ctx.beginPath();
    ctx.arc(innerPad + 8 * s, sy, sideScallopR, -Math.PI * 0.5, Math.PI * 0.5, false);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(w - innerPad - 8 * s, sy, sideScallopR, Math.PI * 0.5, Math.PI * 1.5, false);
    ctx.stroke();
  }

  // Rose-gold floral corner medallions
  for (const [cx, cy] of [
    [innerPad, innerPad],
    [w - innerPad, innerPad],
    [innerPad, h - innerPad],
    [w - innerPad, h - innerPad],
  ] as const) {
    drawCornerMedallion(ctx, cx, cy, 42 * s);
  }

  // Embossed Crimson-and-Gold Royal Crest at top center
  const crestY = h * 0.1;
  ctx.fillStyle = '#8a112c';
  ctx.strokeStyle = '#e8c468';
  ctx.lineWidth = 6 * s;
  ctx.beginPath();
  ctx.ellipse(w * 0.5, crestY, 76 * s, 50 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'rtl';
  ctx.fillStyle = '#ffefc0';
  ctx.font = `bold ${Math.round(48 * s)}px ${URDU_FONT}`;
  ctx.fillText(BIRTHDAY_LETTER_CONTENT.balloonHeroUrduName, w * 0.5, crestY + 4 * s);

  // Hero Urdu Title in high-contrast royal crimson-burgundy (#8a112c)
  ctx.fillStyle = '#8a112c';
  ctx.shadowColor = 'rgba(212, 175, 55, 0.25)';
  ctx.shadowBlur = 8 * s;
  ctx.font = `bold ${Math.round(126 * s)}px ${URDU_FONT}`;
  ctx.fillText(BIRTHDAY_LETTER_CONTENT.letterTitleUrdu, w * 0.5, h * 0.2);

  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#c99b38';
  ctx.lineWidth = 5 * s;
  ctx.beginPath();
  ctx.moveTo(w * 0.18, h * 0.265);
  ctx.lineTo(w * 0.82, h * 0.265);
  ctx.stroke();

  ctx.fillStyle = '#8a112c';
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.265, 11 * s, 0, Math.PI * 2);
  ctx.fill();

  // Body Urdu lines rendered in crisp high-contrast deep velvety espresso-black (#170d08)
  ctx.fillStyle = '#170d08';
  ctx.font = `700 ${Math.round(78 * s)}px ${URDU_FONT}`;
  const maxTextWidth = w * 0.77;
  let cursorY = h * 0.34;
  const lineStep = 144 * s;

  for (const para of BIRTHDAY_LETTER_CONTENT.letterBodyLinesUrdu) {
    const wrapped = wrapUrduLine(ctx, para, maxTextWidth);
    for (const ln of wrapped) {
      ctx.fillText(ln, w * 0.5, cursorY);
      cursorY += lineStep;
    }
    cursorY += 28 * s;
  }

  // Closing Urdu signature in rich royal crimson (#8a112c)
  ctx.fillStyle = '#8a112c';
  ctx.font = `bold ${Math.round(84 * s)}px ${URDU_FONT}`;
  ctx.fillText(BIRTHDAY_LETTER_CONTENT.letterClosingUrdu, w * 0.5, Math.max(cursorY + 32 * s, h * 0.88));
  ctx.direction = 'ltr';
}

function drawCoverFiligreeCanvas(canvas: HTMLCanvasElement, side: 'left' | 'right' | 'flap'): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const s = Math.min(w, h) / 512;

  // Pearl-ivory silk center framed by rich crimson-velvet backing inlay
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#781024');
  grad.addColorStop(0.5, '#991834');
  grad.addColorStop(1, '#580a18');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#fbf5e9';
  ctx.beginPath();
  ctx.roundRect(28 * s, 28 * s, w - 56 * s, h - 56 * s, 18 * s);
  ctx.fill();

  ctx.strokeStyle = '#d4a644';
  ctx.lineWidth = 10 * s;
  ctx.strokeRect(32 * s, 32 * s, w - 64 * s, h - 64 * s);

  ctx.strokeStyle = 'rgba(155, 114, 34, 0.65)';
  ctx.lineWidth = 4 * s;
  ctx.strokeRect(48 * s, 48 * s, w - 96 * s, h - 96 * s);

  // Ornamental Mughal diamond & rose-gold medallion motif
  ctx.strokeStyle = 'rgba(182, 138, 44, 0.85)';
  ctx.lineWidth = 5 * s;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h * 0.18);
  ctx.lineTo(w * 0.8, h * 0.5);
  ctx.lineTo(w * 0.5, h * 0.82);
  ctx.lineTo(w * 0.2, h * 0.5);
  ctx.closePath();
  ctx.stroke();

  drawCornerMedallion(ctx, w * 0.5, h * 0.5, Math.min(w, h) * 0.11);

  if (side !== 'flap') {
    drawCornerMedallion(ctx, w * 0.5, h * 0.18, Math.min(w, h) * 0.055);
    drawCornerMedallion(ctx, w * 0.5, h * 0.82, Math.min(w, h) * 0.055);
  }
}

/**
 * 3-Stage Interactive Birthday Sequence in the Grand Hall Foyer:
 * 1. `balloon_ready`: Descending sculpted metallic rose-gold "Happy Birthday رُخسار" hero balloon
 *    + 4 accent balloons + pulsing golden ring.
 * 2. `popping` -> `letter_floating`: Balloon bursts into 180 golden/rose sparkles and drops
 *    a crimson-gold wax-sealed letter that glides & levitates at eye-level.
 * 3. `letter_unfolded`: Multi-hinge 3D L-fold & book-wing unfolding parchment directly in front
 *    of the camera displaying crisp Urdu Nastaleeq wishes.
 */
export function createBirthdayBalloonAndLetter(
  three: ThreeNamespace,
  onStageChange?: (stage: BirthdayMomentStage) => void
): BirthdayBalloonAndLetterHandle {
  const group = new three.Group();
  group.name = 'birthday-balloon-and-letter';
  group.visible = false;

  let currentStage: BirthdayMomentStage = 'idle';
  let stageElapsedSec = 0;
  let unFoldAnimT = 0;
  let foldingShut = false;

  // -------------------------------------------------------------------------
  // Stage 1 Objects: Hero Balloon + 4 Orbiting Accent Balloons + Silk Ribbons
  // -------------------------------------------------------------------------
  const balloonRig = new three.Group();
  balloonRig.name = 'birthday-balloon-rig';
  balloonRig.position.set(BALLOON_ANCHOR[0], 4.6, BALLOON_ANCHOR[2]);
  balloonRig.visible = false;
  group.add(balloonRig);

  const heroBalloonGeo = createHeartGeometry(three, 1.66, 1.56, 0.22);
  const heroBalloonMat = new three.MeshPhysicalMaterial({
    color: 0xd91430,
    metalness: 0.34,
    roughness: 0.12,
    emissive: 0x5c0814,
    emissiveIntensity: 0.46,
    clearcoat: 0.96,
    clearcoatRoughness: 0.06,
    envMapIntensity: 2.25,
  });
  const heroBalloonMesh = new three.Mesh(heroBalloonGeo, heroBalloonMat);
  heroBalloonMesh.userData.birthdayInteract = 'balloon';
  heroBalloonMesh.frustumCulled = false;

  // Front & Back Gold Calligraphy Medallion Caps hugging the glossy heart faces
  const labelCanvas =
    typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (labelCanvas) {
    labelCanvas.width = 1024;
    labelCanvas.height = 1024;
    drawHeroBalloonLabelCanvas(labelCanvas);
  }
  const labelTex: THREE.Texture = labelCanvas
    ? new three.CanvasTexture(labelCanvas)
    : new three.DataTexture(new Uint8Array([255, 255, 255, 0]), 1, 1, three.RGBAFormat);
  labelTex.colorSpace = three.SRGBColorSpace;
  labelTex.anisotropy = 8;
  labelTex.needsUpdate = true;

  const labelCapGeo = new three.CircleGeometry(0.56, 40);
  const labelCapMat = new three.MeshStandardMaterial({
    map: labelTex,
    emissiveMap: labelTex,
    emissive: 0xffe49c,
    emissiveIntensity: 0.72,
    transparent: true,
    roughness: 0.22,
    metalness: 0.32,
    depthWrite: false,
    envMapIntensity: 1.35,
  });
  const labelCapMesh = new three.Mesh(labelCapGeo, labelCapMat);
  labelCapMesh.position.set(0, 0.08, 0.495);
  labelCapMesh.userData.birthdayInteract = 'balloon';
  labelCapMesh.frustumCulled = false;

  const labelCapBackMesh = new three.Mesh(labelCapGeo, labelCapMat);
  labelCapBackMesh.position.set(0, 0.08, -0.495);
  labelCapBackMesh.rotation.y = Math.PI;
  labelCapBackMesh.userData.birthdayInteract = 'balloon';
  labelCapBackMesh.frustumCulled = false;

  const collarGeo = new three.CylinderGeometry(0.055, 0.085, 0.065, 14);
  const goldSilkMat = new three.MeshStandardMaterial({
    color: 0xf6d578,
    metalness: 0.88,
    roughness: 0.18,
    emissive: 0x624510,
    emissiveIntensity: 0.35,
    envMapIntensity: 1.9,
  });
  const collarMesh = new three.Mesh(collarGeo, goldSilkMat);
  collarMesh.position.set(0, -0.78, 0);

  const ribbonGeo = new three.CylinderGeometry(0.0055, 0.0075, 1.32, 6);
  ribbonGeo.translate(0, -0.66, 0);
  const heroRibbonMesh = new three.Mesh(ribbonGeo, goldSilkMat);
  heroRibbonMesh.position.set(0, -0.8, 0);

  // Subtle glowing golden tap aura ring encircling lower heart base cleanly below text
  const haloRingGeo = new three.TorusGeometry(0.5, 0.012, 8, 48);
  const haloRingMat = new three.MeshStandardMaterial({
    color: 0xffe494,
    emissive: 0xf5c851,
    emissiveIntensity: 1.4,
    roughness: 0.2,
    metalness: 0.8,
    transparent: true,
    opacity: 0.78,
  });
  const haloRingMesh = new three.Mesh(haloRingGeo, haloRingMat);
  haloRingMesh.rotation.x = Math.PI * 0.5;
  haloRingMesh.position.set(0, -0.78, 0);

  // 4 smaller orbiting accent heart & champagne-gold balloons
  const accentGeo = new three.SphereGeometry(0.22, 18, 14);
  const champagneBalloonMat = new three.MeshPhysicalMaterial({
    color: 0xf5d682,
    metalness: 0.78,
    roughness: 0.15,
    clearcoat: 0.88,
    envMapIntensity: 2.0,
  });
  const accentSpecs = [
    { pos: [-1.06, 0.38, -0.4], scale: 1.04, gold: true },
    { pos: [1.06, 0.34, -0.36], scale: 0.96, gold: false },
    { pos: [-0.76, -0.42, -0.5], scale: 0.86, gold: false },
    { pos: [0.78, -0.38, -0.46], scale: 0.9, gold: true },
  ] as const;
  const accentRibbonsGeo = new three.CylinderGeometry(0.003, 0.004, 0.9, 5);
  accentRibbonsGeo.translate(0, -0.45, 0);
  const accentMeshes: THREE.Group[] = accentSpecs.map((spec) => {
    const ag = new three.Group();
    ag.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    const sphere = new three.Mesh(
      accentGeo,
      spec.gold ? champagneBalloonMat : heroBalloonMat
    );
    sphere.scale.set(spec.scale, spec.scale * 1.15, spec.scale * 0.95);
    const rib = new three.Mesh(accentRibbonsGeo, goldSilkMat);
    rib.position.y = -0.24 * spec.scale;
    ag.add(sphere, rib);
    return ag;
  });

  // Raycast hit proxy covering the hero crimson heart + accent balloon cluster
  const hitProxyMat = new three.MeshBasicMaterial({
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    side: three.DoubleSide,
  });
  const balloonHitGeo = new three.SphereGeometry(1.38, 16, 12);
  const balloonHitMesh = new three.Mesh(balloonHitGeo, hitProxyMat);
  balloonHitMesh.userData.birthdayInteract = 'balloon';
  balloonHitMesh.visible = false;
  haloRingMesh.userData.birthdayInteract = 'balloon';

  balloonRig.add(
    heroBalloonMesh,
    labelCapMesh,
    labelCapBackMesh,
    collarMesh,
    heroRibbonMesh,
    haloRingMesh,
    balloonHitMesh,
    ...accentMeshes
  );

  // -------------------------------------------------------------------------
  // Pop Burst Sparkles & Shockwave Ring
  // -------------------------------------------------------------------------
  const popGroup = new three.Group();
  popGroup.name = 'balloon-pop-burst';
  popGroup.visible = false;
  group.add(popGroup);

  const sparkleGeo = new three.CircleGeometry(0.028, 4);
  const sparkleMat = new three.MeshStandardMaterial({
    color: 0xffe8a3,
    emissive: 0xf0be47,
    emissiveIntensity: 1.4,
    metalness: 0.85,
    roughness: 0.1,
    side: three.DoubleSide,
  });
  const popSparkles = new three.InstancedMesh(sparkleGeo, sparkleMat, POP_SPARKLE_COUNT);
  popSparkles.frustumCulled = false;
  const popColors = [0xffd269, 0xfff0c4, 0xf3a3ad, 0xe89b3c] as const;
  const popColorTmp = new three.Color();
  for (let i = 0; i < POP_SPARKLE_COUNT; i += 1) {
    popColorTmp.setHex(popColors[i % popColors.length]!);
    popSparkles.setColorAt(i, popColorTmp);
  }
  if (popSparkles.instanceColor) popSparkles.instanceColor.needsUpdate = true;

  const shockRingGeo = new three.RingGeometry(0.32, 0.4, 32);
  const shockRingMat = new three.MeshBasicMaterial({
    color: 0xffdf85,
    side: three.DoubleSide,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const shockRingMesh = new three.Mesh(shockRingGeo, shockRingMat);
  popGroup.add(popSparkles, shockRingMesh);

  const spPos = new Float32Array(POP_SPARKLE_COUNT * 3);
  const spVel = new Float32Array(POP_SPARKLE_COUNT * 3);
  const spRot = new Float32Array(POP_SPARKLE_COUNT * 3);
  const spDummy = new three.Object3D();
  let popBurstAge = 0;
  let popBurstActive = false;

  // -------------------------------------------------------------------------
  // Stage 2 & 3 Objects: Floating Sealed Letter & Articulated L-Fold / Book Unfold
  // -------------------------------------------------------------------------
  const letterRoot = new three.Group();
  letterRoot.name = 'birthday-3d-letter';
  letterRoot.visible = false;
  group.add(letterRoot);

  // Page & Cover Textures (High-DPI 2048x2560 tall royal illuminated Mughal parchment)
  const pageCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (pageCanvas) {
    pageCanvas.width = 2048;
    pageCanvas.height = 2560;
    drawParchmentLetterPageCanvas(pageCanvas);
  }
  const pageTex: THREE.Texture = pageCanvas
    ? new three.CanvasTexture(pageCanvas)
    : new three.DataTexture(new Uint8Array([248, 238, 218, 255]), 1, 1, three.RGBAFormat);
  pageTex.colorSpace = three.SRGBColorSpace;
  pageTex.anisotropy = 8;
  pageTex.needsUpdate = true;

  const leftWingCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (leftWingCanvas) {
    leftWingCanvas.width = 1024;
    leftWingCanvas.height = 2048;
    drawCoverFiligreeCanvas(leftWingCanvas, 'left');
  }
  const leftWingTex: THREE.Texture = leftWingCanvas
    ? new three.CanvasTexture(leftWingCanvas)
    : new three.DataTexture(new Uint8Array([244, 232, 206, 255]), 1, 1, three.RGBAFormat);
  leftWingTex.colorSpace = three.SRGBColorSpace;
  leftWingTex.anisotropy = 8;
  leftWingTex.needsUpdate = true;

  const rightWingCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (rightWingCanvas) {
    rightWingCanvas.width = 1024;
    rightWingCanvas.height = 2048;
    drawCoverFiligreeCanvas(rightWingCanvas, 'right');
  }
  const rightWingTex: THREE.Texture = rightWingCanvas
    ? new three.CanvasTexture(rightWingCanvas)
    : new three.DataTexture(new Uint8Array([244, 232, 206, 255]), 1, 1, three.RGBAFormat);
  rightWingTex.colorSpace = three.SRGBColorSpace;
  rightWingTex.anisotropy = 8;
  rightWingTex.needsUpdate = true;

  const flapCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (flapCanvas) {
    flapCanvas.width = 2048;
    flapCanvas.height = 1024;
    drawCoverFiligreeCanvas(flapCanvas, 'flap');
  }
  const flapTex: THREE.Texture = flapCanvas
    ? new three.CanvasTexture(flapCanvas)
    : new three.DataTexture(new Uint8Array([240, 224, 196, 255]), 1, 1, three.RGBAFormat);
  flapTex.colorSpace = three.SRGBColorSpace;
  flapTex.anisotropy = 8;
  flapTex.needsUpdate = true;

  const waxCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (waxCanvas) {
    waxCanvas.width = 512;
    waxCanvas.height = 512;
    drawWaxSealCanvas(waxCanvas);
  }
  const waxTex: THREE.Texture = waxCanvas
    ? new three.CanvasTexture(waxCanvas)
    : new three.DataTexture(new Uint8Array([165, 24, 42, 255]), 1, 1, three.RGBAFormat);
  waxTex.colorSpace = three.SRGBColorSpace;
  waxTex.needsUpdate = true;

  // Materials for parchment letter & hinges (self-lit via emissiveMap so ink is crisp with 0 extra PointLights)
  const parchmentBackMat = new three.MeshStandardMaterial({
    color: 0xf0e2c6,
    roughness: 0.78,
    metalness: 0.04,
    envMapIntensity: 0.45,
  });
  const letterPageMat = new three.MeshStandardMaterial({
    map: pageTex,
    emissiveMap: pageTex,
    roughness: 0.85,
    metalness: 0.02,
    emissive: 0xfff3de,
    emissiveIntensity: 0.56,
    envMapIntensity: 0.22,
  });
  const leftWingMat = new three.MeshStandardMaterial({
    map: leftWingTex,
    emissiveMap: leftWingTex,
    roughness: 0.74,
    metalness: 0.08,
    emissive: 0xffeccf,
    emissiveIntensity: 0.36,
    side: three.DoubleSide,
    envMapIntensity: 0.35,
  });
  const rightWingMat = new three.MeshStandardMaterial({
    map: rightWingTex,
    emissiveMap: rightWingTex,
    roughness: 0.74,
    metalness: 0.08,
    emissive: 0xffeccf,
    emissiveIntensity: 0.36,
    side: three.DoubleSide,
    envMapIntensity: 0.35,
  });
  const flapMat = new three.MeshStandardMaterial({
    map: flapTex,
    emissiveMap: flapTex,
    roughness: 0.72,
    metalness: 0.1,
    emissive: 0xffeccf,
    emissiveIntensity: 0.34,
    side: three.DoubleSide,
    envMapIntensity: 0.4,
  });
  const waxMat = new three.MeshStandardMaterial({
    map: waxTex,
    roughness: 0.34,
    metalness: 0.22,
    emissive: 0x62151f,
    emissiveIntensity: 0.42,
    envMapIntensity: 1.1,
  });

  // Geometry: Taller Ornate Center Folio Panel (0.48m x 0.56m — royal illuminated scroll proportions)
  const folioW = 0.48;
  const folioH = 0.56;
  const folioThickness = 0.008;
  const centerBackingGeo = new three.BoxGeometry(folioW, folioH, folioThickness);
  const centerBackingMesh = new three.Mesh(centerBackingGeo, parchmentBackMat);
  centerBackingMesh.userData.birthdayInteract = 'letter';

  const centerFaceGeo = new three.PlaneGeometry(folioW - 0.008, folioH - 0.008);
  const centerFaceMesh = new three.Mesh(centerFaceGeo, letterPageMat);
  centerFaceMesh.position.z = folioThickness * 0.5 + 0.0012;
  centerFaceMesh.userData.birthdayInteract = 'letter';

  // Gold beveled outer edge trim + sculpted 3D corner filigree brackets
  const letterGoldEdgeGeo = new three.BoxGeometry(folioW + 0.014, folioH + 0.014, folioThickness * 0.65);
  const letterGoldEdgeMesh = new three.Mesh(letterGoldEdgeGeo, goldSilkMat);
  letterGoldEdgeMesh.position.z = -0.001;

  const cornerArmHGeo = new three.BoxGeometry(0.056, 0.011, 0.004);
  const cornerArmVGeo = new three.BoxGeometry(0.011, 0.056, 0.004);
  const cornerBracketsGroup = new three.Group();
  for (const [cx, cy] of [
    [-1, 1],
    [1, 1],
    [-1, -1],
    [1, -1],
  ] as const) {
    const hArm = new three.Mesh(cornerArmHGeo, goldSilkMat);
    hArm.position.set(cx * (folioW * 0.5 - 0.026), cy * (folioH * 0.5 - 0.004), folioThickness * 0.5 + 0.0025);
    const vArm = new three.Mesh(cornerArmVGeo, goldSilkMat);
    vArm.position.set(cx * (folioW * 0.5 - 0.004), cy * (folioH * 0.5 - 0.026), folioThickness * 0.5 + 0.0025);
    cornerBracketsGroup.add(hArm, vArm);
  }

  // Subtle crimson silk bookmark ribbon hanging below center folio
  const letterSilkRibbonGeo = new three.BoxGeometry(0.024, 0.088, 0.003);
  const letterSilkRibbonMat = new three.MeshStandardMaterial({
    color: 0x991326,
    roughness: 0.44,
    metalness: 0.14,
    emissive: 0x3b050d,
    emissiveIntensity: 0.25,
  });
  const letterSilkRibbonMesh = new three.Mesh(letterSilkRibbonGeo, letterSilkRibbonMat);
  letterSilkRibbonMesh.position.set(0.09, -folioH * 0.5 - 0.036, 0.001);

  // Left Wing Hinge (`leftWingPivot` at x = -folioW/2, swings open leftwards)
  const wingW = folioW * 0.5;
  const leftWingPivot = new three.Group();
  leftWingPivot.position.set(-folioW * 0.5, 0, folioThickness * 0.5 + 0.002);
  const wingGeo = new three.BoxGeometry(wingW, folioH, 0.005);
  const leftWingMesh = new three.Mesh(wingGeo, leftWingMat);
  leftWingMesh.position.x = wingW * 0.5;
  leftWingPivot.add(leftWingMesh);

  // Right Wing Hinge (`rightWingPivot` at x = +folioW/2, swings open rightwards)
  const rightWingPivot = new three.Group();
  rightWingPivot.position.set(folioW * 0.5, 0, folioThickness * 0.5 + 0.002);
  const rightWingMesh = new three.Mesh(wingGeo, rightWingMat);
  rightWingMesh.position.x = -wingW * 0.5;
  rightWingPivot.add(rightWingMesh);

  // Lower L-Fold Envelope Flap (`bottomFlapPivot` at bottom edge y = -folioH/2)
  const flapH = folioH * 0.4;
  const bottomFlapPivot = new three.Group();
  bottomFlapPivot.position.set(0, -folioH * 0.5, folioThickness * 0.5 + 0.009);
  const flapGeo = new three.BoxGeometry(folioW, flapH, 0.005);
  const bottomFlapMesh = new three.Mesh(flapGeo, flapMat);
  bottomFlapMesh.position.y = flapH * 0.5;
  bottomFlapMesh.userData.birthdayInteract = 'letter';

  // Sculpted 3D Liquid-Gold Satin Ribbon Bow + Ruby-Gold Heart Clasp ("رُخسار") + Orbiting Sparkles & Petals
  const folioRibbonGroup = new three.Group();
  const ribbonHGeo = new three.BoxGeometry(folioW + 0.016, 0.028, folioThickness + 0.032);
  const ribbonVGeo = new three.BoxGeometry(0.028, folioH + 0.016, folioThickness + 0.032);
  const ribbonHMesh = new three.Mesh(ribbonHGeo, goldSilkMat);
  ribbonHMesh.position.y = -0.036;
  const ribbonVMesh = new three.Mesh(ribbonVGeo, goldSilkMat);
  const bowLoopGeo = new three.TorusGeometry(0.032, 0.008, 8, 20);
  const bowLeftMesh = new three.Mesh(bowLoopGeo, goldSilkMat);
  bowLeftMesh.position.set(-0.036, 0.004, folioThickness * 0.5 + 0.022);
  bowLeftMesh.rotation.z = 0.45;
  bowLeftMesh.rotation.y = 0.35;
  const bowRightMesh = new three.Mesh(bowLoopGeo, goldSilkMat);
  bowRightMesh.position.set(0.036, 0.004, folioThickness * 0.5 + 0.022);
  bowRightMesh.rotation.z = -0.45;
  bowRightMesh.rotation.y = -0.35;
  folioRibbonGroup.position.set(0, -0.02, 0);
  folioRibbonGroup.add(ribbonHMesh, ribbonVMesh, bowLeftMesh, bowRightMesh);

  // Raised 3D Ruby-and-Gold Heart Clasp inscribed "رُخسار" on the closed keepsake folio
  const claspHeartGeo = createHeartGeometry(three, 0.11, 0.10, 0.012, 0.016, 0.004);
  const claspHeartMesh = new three.Mesh(claspHeartGeo, heroBalloonMat);
  claspHeartMesh.userData.birthdayInteract = 'letter';
  const claspBadgeGeo = new three.CircleGeometry(0.034, 24);
  const claspBadgeMesh = new three.Mesh(claspBadgeGeo, waxMat);
  claspBadgeMesh.position.set(0, 0.004, 0.014);
  claspBadgeMesh.userData.birthdayInteract = 'letter';

  const waxSealMesh = new three.Group();
  waxSealMesh.position.set(0, flapH, 0.018);
  waxSealMesh.add(claspHeartMesh, claspBadgeMesh);
  bottomFlapPivot.add(bottomFlapMesh, waxSealMesh);

  // Orbiting Golden Sparkles & Floating Crimson Rose Petals haloing the floating keepsake folio
  const ORBIT_SPARKLE_COUNT = 22;
  const orbitSparkleGeo = new three.OctahedronGeometry(0.011, 0);
  const orbitPetalGeo = new three.PlaneGeometry(0.026, 0.032);
  const orbitSparkleInst = new three.InstancedMesh(orbitSparkleGeo, sparkleMat, ORBIT_SPARKLE_COUNT);
  const orbitPetalInst = new three.InstancedMesh(orbitPetalGeo, heroBalloonMat, 10);
  orbitSparkleInst.frustumCulled = false;
  orbitPetalInst.frustumCulled = false;
  const orbitDummy = new three.Object3D();
  const folioOrbitGroup = new three.Group();
  folioOrbitGroup.add(orbitSparkleInst, orbitPetalInst);

  // Enlarged raycast hit proxy (1.5x+ padded bounds) around sealed floating keepsake
  const letterHitGeo = new three.BoxGeometry(0.76, 0.82, 0.32);
  const letterHitMesh = new three.Mesh(letterHitGeo, hitProxyMat);
  letterHitMesh.userData.birthdayInteract = 'letter';
  letterHitMesh.visible = false;

  letterRoot.add(
    letterGoldEdgeMesh,
    centerBackingMesh,
    centerFaceMesh,
    cornerBracketsGroup,
    letterSilkRibbonMesh,
    leftWingPivot,
    rightWingPivot,
    bottomFlapPivot,
    folioRibbonGroup,
    folioOrbitGroup,
    letterHitMesh
  );

  // Re-paint canvases once Noto Nastaliq Urdu font settles in browser
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    void document.fonts.ready.then(() => {
      if (labelCanvas) {
        drawHeroBalloonLabelCanvas(labelCanvas);
        labelTex.needsUpdate = true;
      }
      if (pageCanvas) {
        drawParchmentLetterPageCanvas(pageCanvas);
        pageTex.needsUpdate = true;
      }
      if (waxCanvas) {
        drawWaxSealCanvas(waxCanvas);
        waxTex.needsUpdate = true;
      }
    });
  }

  // Runtime flight/unfold vectors
  const letterStartPos = new three.Vector3();
  const letterFloatTargetPos = new three.Vector3();
  const letterCurrentPos = new three.Vector3();
  const targetQuatTmp = new three.Quaternion();
  const lookMatTmp = new three.Matrix4();
  const camWorldPosTmp = new three.Vector3();
  const camFwdTmp = new three.Vector3();
  const camUpTmp = new three.Vector3(0, 1, 0);
  const zAxisTmp = new three.Vector3();
  const xAxisTmp = new three.Vector3();
  const yAxisTmp = new three.Vector3();
  const desiredUnfoldPos = new three.Vector3();
  let unfoldedTargetScale = 1.0;

  function setStage(next: BirthdayMomentStage): void {
    if (currentStage === next) return;
    currentStage = next;
    stageElapsedSec = 0;
    onStageChange?.(next);
  }

  function applyFoldProgress(t: number): void {
    const u = clamp01(t);
    // Stage 0..0.38: untie & dissolve golden ribbon bow + heart clasp smoothly
    const ribbonFade = clamp01(1 - u / 0.32);
    folioRibbonGroup.visible = u < 0.34;
    folioRibbonGroup.scale.set(1 + (1 - ribbonFade) * 0.25, ribbonFade, 1);

    // Stage A (0..0.46): bottom L-fold flap swings open downward (+166 deg), ruby-gold heart clasp lifts clear
    const flapEase = easeInOutCubic(u / 0.46);
    bottomFlapPivot.rotation.x = flapEase * 2.9;
    waxSealMesh.scale.setScalar(Math.max(0.01, 1 - flapEase * 0.85));
    waxSealMesh.visible = u < 0.45;

    // Show orbiting sparkles & petals strictly while floating closed
    folioOrbitGroup.visible = u < 0.18;

    // Stage B (0.22..1.0): left & right book wings sweep outward from closed (0 rad) to open (+-164 deg)
    const wingEase = easeInOutCubic((u - 0.22) / 0.78);
    leftWingPivot.rotation.y = -wingEase * 2.86;
    rightWingPivot.rotation.y = wingEase * 2.86;
  }

  function triggerEntranceBalloon(): void {
    if (currentStage === 'balloon_ready' || currentStage === 'letter_floating' || currentStage === 'letter_unfolded') {
      return;
    }
    group.visible = true;
    balloonRig.visible = true;
    balloonRig.position.set(BALLOON_ANCHOR[0], 4.6, BALLOON_ANCHOR[2]);
    balloonRig.scale.setScalar(1);
    balloonHitMesh.visible = true;

    popGroup.visible = false;
    popBurstActive = false;

    letterRoot.visible = false;
    letterHitMesh.visible = false;
    unFoldAnimT = 0;
    foldingShut = false;
    applyFoldProgress(0);

    setStage('balloon_ready');
  }

  function seedPopBurst(origin: THREE.Vector3): void {
    popGroup.position.copy(origin);
    popGroup.visible = true;
    popBurstAge = 0;
    popBurstActive = true;
    shockRingMesh.scale.setScalar(0.2);
    shockRingMat.opacity = 0.9;

    for (let i = 0; i < POP_SPARKLE_COUNT; i += 1) {
      const i3 = i * 3;
      const r1 = fractSeed(i * 2.13 + 5.7);
      const r2 = fractSeed(i * 4.31 + 11.3);
      const r3 = fractSeed(i * 7.19 + 19.9);
      const theta = r1 * Math.PI * 2;
      const phi = Math.acos(2 * r2 - 1);
      const spd = 1.6 + r3 * 3.4;

      spPos[i3] = Math.sin(phi) * Math.cos(theta) * 0.14;
      spPos[i3 + 1] = Math.cos(phi) * 0.14;
      spPos[i3 + 2] = Math.sin(phi) * Math.sin(theta) * 0.14;

      spVel[i3] = Math.sin(phi) * Math.cos(theta) * spd;
      spVel[i3 + 1] = Math.cos(phi) * spd + 0.9;
      spVel[i3 + 2] = Math.sin(phi) * Math.sin(theta) * spd;

      spRot[i3] = r1 * Math.PI * 2;
      spRot[i3 + 1] = r2 * Math.PI * 2;
      spRot[i3 + 2] = r3 * Math.PI * 2;
    }
  }

  function handleBalloonTapped(camPos: THREE.Vector3, camForward: THREE.Vector3): boolean {
    if (currentStage !== 'balloon_ready') return false;

    const origin = balloonRig.position.clone();
    seedPopBurst(origin);
    balloonHitMesh.visible = false;

    // Release sealed letter toward floating eye-level 1.38m ahead of user's gaze
    letterStartPos.copy(origin);
    const horizFwdX = camForward.x;
    const horizFwdZ = camForward.z;
    const hLen = Math.max(0.01, Math.hypot(horizFwdX, horizFwdZ));
    letterFloatTargetPos.set(
      camPos.x + (horizFwdX / hLen) * 1.42,
      Math.max(1.48, Math.min(2.15, camPos.y - 0.03)),
      camPos.z + (horizFwdZ / hLen) * 1.42
    );
    letterCurrentPos.copy(letterStartPos);
    letterRoot.position.copy(letterCurrentPos);
    letterRoot.scale.setScalar(0.85);
    letterRoot.visible = true;
    letterHitMesh.visible = true;
    unFoldAnimT = 0;
    foldingShut = false;
    applyFoldProgress(0);

    setStage('popping');
    return true;
  }

  function computeUnfoldPlacement(camAspect: number, camFovDeg = 64): { dist: number; scale: number } {
    const dist = 0.56;
    const fovRad = (camFovDeg * Math.PI) / 180;
    const visibleH = 2 * dist * Math.tan(fovRad * 0.5);
    const visibleW = visibleH * Math.max(0.35, camAspect);
    const unfoldedWorldW = folioW * 2;
    const unfoldedWorldH = folioH + flapH;
    const widthTargetFraction = camAspect < 0.85 ? 0.86 : 0.56;
    const heightTargetFraction = camAspect < 0.85 ? 0.76 : 0.8;
    const scaleByWidth = (visibleW * widthTargetFraction) / unfoldedWorldW;
    const scaleByHeight = (visibleH * heightTargetFraction) / unfoldedWorldH;
    return {
      dist,
      scale: Math.max(0.28, Math.min(1.65, Math.min(scaleByWidth, scaleByHeight))),
    };
  }

  function handleLetterTapped(
    camPos: THREE.Vector3,
    camForward: THREE.Vector3,
    camAspect: number,
    camFovDeg = 64
  ): boolean {
    if (currentStage === 'popping' || currentStage === 'letter_floating') {
      foldingShut = false;
      letterHitMesh.visible = false;
      const placement = computeUnfoldPlacement(camAspect, camFovDeg);
      unfoldedTargetScale = placement.scale;
      desiredUnfoldPos.copy(camPos).addScaledVector(camForward, placement.dist);
      setStage('letter_unfolded');
      return true;
    }
    return false;
  }

  function closeLetter(): boolean {
    if (currentStage !== 'letter_unfolded') return false;
    foldingShut = true;
    return true;
  }

  function setWarmupVisible(visible: boolean): void {
    if (currentStage !== 'idle') return;
    group.visible = visible;
    balloonRig.visible = visible;
    popGroup.visible = visible;
    letterRoot.visible = visible;
    if (visible) {
      balloonRig.position.set(BALLOON_ANCHOR[0], 2.02, BALLOON_ANCHOR[2]);
      letterRoot.position.set(0, 1.62, -2.5);
      // Use u=0.10 so ribbon bow, ruby-gold heart clasp, orbit sparkles/petals, and open letter wings are ALL visible during shader warmup!
      applyFoldProgress(0.1);
      seedPopBurst(new three.Vector3(0, 2.02, -3.35));
      popBurstActive = false;
    }
  }

  function reset(): void {
    currentStage = 'idle';
    stageElapsedSec = 0;
    unFoldAnimT = 0;
    foldingShut = false;
    popBurstActive = false;
    group.visible = false;
    balloonRig.visible = false;
    balloonHitMesh.visible = false;
    popGroup.visible = false;
    letterRoot.visible = false;
    letterHitMesh.visible = false;
    applyFoldProgress(0);
    onStageChange?.('idle');
  }

  function update(
    dtSec: number,
    elapsedSec: number,
    camera?: THREE.PerspectiveCamera
  ): BirthdayMomentStage {
    if (currentStage === 'idle') return currentStage;
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    stageElapsedSec += dt;

    if (currentStage === 'balloon_ready') {
      const descendT = easeOutCubic(stageElapsedSec / 0.95);
      const bobY = Math.sin(elapsedSec * 2.1) * 0.055;
      balloonRig.position.set(
        BALLOON_ANCHOR[0] + Math.sin(elapsedSec * 0.9) * 0.04,
        4.6 + (BALLOON_ANCHOR[1] - 4.6) * descendT + bobY,
        BALLOON_ANCHOR[2]
      );
      balloonRig.rotation.y = Math.sin(elapsedSec * 0.75) * 0.09;
      heroRibbonMesh.rotation.z = Math.sin(elapsedSec * 2.6) * 0.08;
      haloRingMat.opacity = 0.55 + 0.3 * Math.sin(elapsedSec * 3.8);
      haloRingMesh.scale.setScalar(1.0 + 0.04 * Math.sin(elapsedSec * 3.8));
      accentMeshes.forEach((ag, idx) => {
        ag.position.y = accentSpecs[idx]!.pos[1] + Math.sin(elapsedSec * 2.4 + idx * 1.4) * 0.06;
      });
    }

    if (popBurstActive) {
      popBurstAge += dt;
      const shockT = clamp01(popBurstAge / 0.45);
      shockRingMesh.scale.setScalar(0.2 + shockT * 2.8);
      shockRingMat.opacity = Math.max(0, 0.85 * (1 - shockT));
      const drag = Math.exp(-dt * 2.4);
      const fade = popBurstAge <= 0.8 ? 1 : Math.max(0, 1 - (popBurstAge - 0.8) / 0.65);

      for (let i = 0; i < POP_SPARKLE_COUNT; i += 1) {
        const i3 = i * 3;
        spVel[i3]! *= drag;
        spVel[i3 + 1] = spVel[i3 + 1]! * drag - 3.6 * dt;
        spVel[i3 + 2]! *= drag;

        spPos[i3]! += spVel[i3]! * dt;
        spPos[i3 + 1]! += spVel[i3 + 1]! * dt;
        spPos[i3 + 2]! += spVel[i3 + 2]! * dt;

        spRot[i3]! += 8.0 * dt;
        spRot[i3 + 1]! += 10.0 * dt;

        spDummy.position.set(spPos[i3]!, spPos[i3 + 1]!, spPos[i3 + 2]!);
        spDummy.rotation.set(spRot[i3]!, spRot[i3 + 1]!, spRot[i3 + 2]!);
        spDummy.scale.setScalar(Math.max(0.0001, fade));
        spDummy.updateMatrix();
        popSparkles.setMatrixAt(i, spDummy.matrix);
      }
      popSparkles.instanceMatrix.needsUpdate = true;

      if (popBurstAge >= 1.45) {
        popBurstActive = false;
        popGroup.visible = false;
      }
    }

    if (currentStage === 'popping') {
      const popScaleT = clamp01(stageElapsedSec / 0.14);
      if (stageElapsedSec < 0.14) {
        balloonRig.scale.setScalar(1.0 + popScaleT * 0.28);
      } else {
        balloonRig.visible = false;
      }
      const glideT = easeInOutCubic(stageElapsedSec / 1.05);
      letterCurrentPos.lerpVectors(letterStartPos, letterFloatTargetPos, glideT);
      letterCurrentPos.x += Math.sin(glideT * Math.PI * 2) * 0.12 * (1 - glideT);
      letterCurrentPos.y += Math.sin(glideT * Math.PI) * 0.22;
      letterRoot.position.copy(letterCurrentPos);
      letterRoot.rotation.set(
        0.18 * (1 - glideT),
        Math.sin(elapsedSec * 1.4) * 0.14 + (1 - glideT) * Math.PI * 2,
        Math.sin(elapsedSec * 1.1) * 0.05
      );
      letterRoot.scale.setScalar(0.85 + 0.18 * glideT);

      if (stageElapsedSec >= 1.08) {
        setStage('letter_floating');
      }
    } else if (currentStage === 'letter_floating') {
      if (camera) {
        camera.getWorldPosition(camWorldPosTmp);
        camera.getWorldDirection(camFwdTmp);
        const hLen = Math.max(0.01, Math.hypot(camFwdTmp.x, camFwdTmp.z));
        const targetFloatX = camWorldPosTmp.x + (camFwdTmp.x / hLen) * 1.42;
        const targetFloatY = Math.max(1.48, Math.min(2.15, camWorldPosTmp.y - 0.03));
        const targetFloatZ = camWorldPosTmp.z + (camFwdTmp.z / hLen) * 1.42;
        const followLerp = 1 - Math.exp(-dt * 4.5);
        letterFloatTargetPos.x += (targetFloatX - letterFloatTargetPos.x) * followLerp;
        letterFloatTargetPos.y += (targetFloatY - letterFloatTargetPos.y) * followLerp;
        letterFloatTargetPos.z += (targetFloatZ - letterFloatTargetPos.z) * followLerp;
      }
      const floatY = Math.sin(elapsedSec * 2.2) * 0.036;
      letterRoot.position.set(
        letterFloatTargetPos.x,
        letterFloatTargetPos.y + floatY,
        letterFloatTargetPos.z
      );
      if (camera) {
        camera.getWorldPosition(camWorldPosTmp);
        const toCamYaw = Math.atan2(
          camWorldPosTmp.x - letterRoot.position.x,
          camWorldPosTmp.z - letterRoot.position.z
        );
        letterRoot.rotation.set(
          Math.sin(elapsedSec * 1.5) * 0.05,
          toCamYaw + Math.sin(elapsedSec * 1.3) * 0.14,
          Math.cos(elapsedSec * 1.2) * 0.03
        );
      }
      letterRoot.scale.setScalar(1.04 + 0.025 * Math.sin(elapsedSec * 3.0));
      // Animate orbiting golden sparkles & rose petals gently around closed royal folio
      for (let i = 0; i < ORBIT_SPARKLE_COUNT; i += 1) {
        const ang = (i / ORBIT_SPARKLE_COUNT) * Math.PI * 2 + elapsedSec * 1.15;
        const rad = 0.36 + 0.05 * Math.sin(elapsedSec * 2.1 + i * 1.3);
        orbitDummy.position.set(
          Math.cos(ang) * rad,
          Math.sin(ang * 1.3 + i) * 0.24,
          Math.sin(ang) * 0.14
        );
        orbitDummy.rotation.set(elapsedSec * 2.2 + i, elapsedSec * 1.7, 0);
        orbitDummy.scale.setScalar(0.75 + 0.45 * Math.abs(Math.sin(elapsedSec * 3.4 + i)));
        orbitDummy.updateMatrix();
        orbitSparkleInst.setMatrixAt(i, orbitDummy.matrix);
      }
      orbitSparkleInst.instanceMatrix.needsUpdate = true;
      for (let i = 0; i < 10; i += 1) {
        const ang = (i / 10) * Math.PI * 2 - elapsedSec * 0.75;
        orbitDummy.position.set(
          Math.cos(ang) * 0.42,
          Math.sin(elapsedSec * 1.4 + i * 0.9) * 0.28,
          Math.sin(ang) * 0.16
        );
        orbitDummy.rotation.set(elapsedSec * 1.4 + i, elapsedSec * 1.1, ang);
        orbitDummy.scale.setScalar(1.0);
        orbitDummy.updateMatrix();
        orbitPetalInst.setMatrixAt(i, orbitDummy.matrix);
      }
      orbitPetalInst.instanceMatrix.needsUpdate = true;
    } else if (currentStage === 'letter_unfolded') {
      if (foldingShut) {
        unFoldAnimT = Math.max(0, unFoldAnimT - dt / 0.52);
        applyFoldProgress(unFoldAnimT);
        if (unFoldAnimT <= 0.001) {
          letterRoot.visible = false;
          foldingShut = false;
          setStage('idle');
          return currentStage;
        }
      } else {
        unFoldAnimT = Math.min(1, unFoldAnimT + dt / 1.15);
        applyFoldProgress(unFoldAnimT);
      }

      if (camera) {
        camera.getWorldPosition(camWorldPosTmp);
        camera.getWorldDirection(camFwdTmp);
        const placement = computeUnfoldPlacement(camera.aspect, camera.fov);
        unfoldedTargetScale = placement.scale;
        desiredUnfoldPos.copy(camWorldPosTmp).addScaledVector(camFwdTmp, placement.dist);
        const posLerp = 1 - Math.exp(-dt * 12);
        letterRoot.position.lerp(desiredUnfoldPos, posLerp);

        // Face camera squarely using zero-GC right-handed orthonormal basis
        zAxisTmp.copy(camFwdTmp).negate().normalize();
        xAxisTmp.crossVectors(camUpTmp, zAxisTmp);
        if (xAxisTmp.lengthSq() < 1e-5) {
          xAxisTmp.set(1, 0, 0);
        } else {
          xAxisTmp.normalize();
        }
        yAxisTmp.crossVectors(zAxisTmp, xAxisTmp).normalize();
        lookMatTmp.makeBasis(xAxisTmp, yAxisTmp, zAxisTmp);
        targetQuatTmp.setFromRotationMatrix(lookMatTmp);
        letterRoot.quaternion.slerp(targetQuatTmp, 1 - Math.exp(-dt * 12));
        letterRoot.scale.setScalar(unfoldedTargetScale * (0.94 + 0.06 * easeOutCubic(unFoldAnimT)));
      }
    }

    return currentStage;
  }

  function dispose(): void {
    heroBalloonGeo.dispose();
    heroBalloonMat.dispose();
    labelTex.dispose();
    labelCapGeo.dispose();
    labelCapMat.dispose();
    collarGeo.dispose();
    goldSilkMat.dispose();
    ribbonGeo.dispose();
    haloRingGeo.dispose();
    haloRingMat.dispose();
    accentGeo.dispose();
    champagneBalloonMat.dispose();
    accentRibbonsGeo.dispose();
    balloonHitGeo.dispose();
    hitProxyMat.dispose();
    sparkleGeo.dispose();
    sparkleMat.dispose();
    shockRingGeo.dispose();
    shockRingMat.dispose();
    pageTex.dispose();
    leftWingTex.dispose();
    rightWingTex.dispose();
    flapTex.dispose();
    waxTex.dispose();
    parchmentBackMat.dispose();
    letterPageMat.dispose();
    leftWingMat.dispose();
    rightWingMat.dispose();
    flapMat.dispose();
    waxMat.dispose();
    centerBackingGeo.dispose();
    centerFaceGeo.dispose();
    letterGoldEdgeGeo.dispose();
    cornerArmHGeo.dispose();
    cornerArmVGeo.dispose();
    letterSilkRibbonGeo.dispose();
    letterSilkRibbonMat.dispose();
    wingGeo.dispose();
    flapGeo.dispose();
    ribbonHGeo.dispose();
    ribbonVGeo.dispose();
    bowLoopGeo.dispose();
    claspHeartGeo.dispose();
    claspBadgeGeo.dispose();
    orbitSparkleGeo.dispose();
    orbitPetalGeo.dispose();
    letterHitGeo.dispose();
  }

  return {
    group,
    getInteractiveHitMeshes: () => {
      if (currentStage === 'balloon_ready') {
        return [balloonHitMesh, heroBalloonMesh, labelCapMesh, labelCapBackMesh, haloRingMesh];
      }
      if (currentStage === 'popping' || currentStage === 'letter_floating') {
        return [
          letterHitMesh,
          centerBackingMesh,
          centerFaceMesh,
          bottomFlapMesh,
          claspHeartMesh,
          claspBadgeMesh,
        ];
      }
      return [];
    },
    getStage: () => currentStage,
    triggerEntranceBalloon,
    handleBalloonTapped,
    handleLetterTapped,
    closeLetter,
    setWarmupVisible,
    reset,
    update,
    dispose,
  };
}
