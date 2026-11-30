import type * as THREE from 'three';
import type { ThreeQualityTier } from '@core/contracts/three-stage';
import type { ThreeNamespace } from '../loader';
import { createPalaceMaterials, type PalaceMaterialBundle } from '../materials/palace-materials';
import { mergeStaticGeometries, type MergeGeometryPart } from '../utils/geometry-merge';
import {
  buildHolographicSeal3D,
  type HolographicSeal3DHandle,
} from './holographic-seal-builder';

export interface SadarDarwazaSceneHandle {
  readonly scene: THREE.Scene;
  readonly materials: PalaceMaterialBundle;
  readonly seal3D: HolographicSeal3DHandle;
  readonly skyDomeGroup: THREE.Group;
  readonly portalArchGroup: THREE.Group;
  readonly minaretsGroup: THREE.Group;
  readonly leftMinaret: THREE.Group;
  readonly rightMinaret: THREE.Group;
  readonly leftDoorGroup: THREE.Group;
  readonly rightDoorGroup: THREE.Group;
  readonly innerCourtyardLight: THREE.PointLight;
  setDoorOpenProgress(progress: number): void;
  update(
    elapsedSec: number,
    dtSec: number,
    pixelRatio: number,
    parallaxX?: number,
    parallaxY?: number,
    sealScale?: number,
    chargeProgress?: number
  ): void;
}

interface TierDetailConfig {
  readonly curveSegments: number;
  readonly starCount: number;
  readonly vaultRibCount: number;
  readonly radialSegs: number;
}

const TIER_DETAIL_MAP: Readonly<Record<ThreeQualityTier, TierDetailConfig>> = {
  ultra: { curveSegments: 24, starCount: 1400, vaultRibCount: 16, radialSegs: 22 },
  balanced: { curveSegments: 20, starCount: 1000, vaultRibCount: 14, radialSegs: 18 },
  performance: { curveSegments: 16, starCount: 650, vaultRibCount: 10, radialSegs: 14 },
};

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
    apexY - 0.12,
    0,
    apexY
  );
  path.bezierCurveTo(
    halfSpan * 0.42,
    apexY - 0.12,
    halfSpan,
    springY + (apexY - springY) * 0.56,
    halfSpan,
    springY
  );
  path.lineTo(halfSpan, baseY);
  path.closePath();
  return path;
}

function createStarDome(
  three: ThreeNamespace,
  starCount: number
): {
  readonly skyMesh: THREE.Mesh;
  readonly stars: THREE.Points;
  readonly skyUniforms: { uTime: { value: number } };
  readonly starUniforms: { uTime: { value: number }; uPixelRatio: { value: number } };
} {
  const skyUniforms = { uTime: { value: 0 } };
  const skyMat = new three.ShaderMaterial({
    side: three.BackSide,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vWorldDir;
      uniform float uTime;
      void main() {
        float h = clamp(vWorldDir.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 zenith = vec3(0.012, 0.028, 0.036);
        vec3 midSky = vec3(0.031, 0.094, 0.110);
        vec3 horizon = vec3(0.068, 0.195, 0.228);
        vec3 col = mix(horizon, midSky, smoothstep(0.32, 0.62, h));
        col = mix(col, zenith, smoothstep(0.55, 0.95, h));
        float aurora = 0.025 * sin(vWorldDir.x * 4.0 + uTime * 0.15) * smoothstep(0.35, 0.72, h);
        col += vec3(0.04, 0.15, 0.16) * max(0.0, aurora);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const skyGeo = new three.SphereGeometry(78, 28, 18);
  const skyMesh = new three.Mesh(skyGeo, skyMat);

  const positions = new Float32Array(starCount * 3);
  const phases = new Float32Array(starCount);
  const sizes = new Float32Array(starCount);
  const tints = new Float32Array(starCount);

  for (let i = 0; i < starCount; i += 1) {
    const t = (i + 0.5) / starCount;
    const theta = i * 2.39996323;
    const y = 0.04 + t * 0.96;
    const ring = Math.sqrt(Math.max(0, 1 - y * y));
    const radius = 56 + ((i % 13) / 13) * 12;

    positions[i * 3] = Math.cos(theta) * ring * radius;
    positions[i * 3 + 1] = y * radius - 2;
    positions[i * 3 + 2] = Math.sin(theta) * ring * radius;
    phases[i] = (i * 0.73) % (Math.PI * 2);
    sizes[i] = i % 11 === 0 ? 3.1 : i % 3 === 0 ? 2.1 : 1.3;
    tints[i] = i % 5 === 0 ? 1.0 : 0.0;
  }

  const starGeo = new three.BufferGeometry();
  starGeo.setAttribute('position', new three.BufferAttribute(positions, 3));
  starGeo.setAttribute('aPhase', new three.BufferAttribute(phases, 1));
  starGeo.setAttribute('aSize', new three.BufferAttribute(sizes, 1));
  starGeo.setAttribute('aTint', new three.BufferAttribute(tints, 1));

  const starUniforms = {
    uTime: { value: 0 },
    uPixelRatio: { value: 1 },
  };

  const starMat = new three.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: three.AdditiveBlending,
    uniforms: starUniforms,
    vertexShader: `
      attribute float aPhase;
      attribute float aSize;
      attribute float aTint;
      varying float vAlpha;
      varying float vTint;
      uniform float uTime;
      uniform float uPixelRatio;

      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float twinkle = 0.55 + 0.45 * sin(uTime * 1.45 + aPhase);
        vAlpha = twinkle;
        vTint = aTint;
        gl_PointSize = aSize * uPixelRatio * (1.2 + 0.35 * twinkle);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      varying float vTint;
      void main() {
        vec2 c = gl_PointCoord - vec2(0.5);
        float d = length(c);
        if (d > 0.5) discard;
        float core = smoothstep(0.5, 0.04, d);
        vec3 ivory = vec3(0.96, 0.94, 0.89);
        vec3 gold = vec3(0.96, 0.84, 0.52);
        vec3 color = mix(ivory, gold, vTint);
        gl_FragColor = vec4(color, core * vAlpha * 0.9);
      }
    `,
  });

  const stars = new three.Points(starGeo, starMat);
  return { skyMesh, stars, skyUniforms, starUniforms };
}

function createOctagramStarShape(three: ThreeNamespace, outerRadius: number): THREE.Shape {
  const shape = new three.Shape();
  const points = 16;
  const innerRadius = outerRadius * 0.62;
  for (let i = 0; i < points; i += 1) {
    const angle = (i * Math.PI) / 8;
    const radius = i % 2 === 0 ? outerRadius : innerRadius;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function createDoorLeaf(
  three: ThreeNamespace,
  materials: PalaceMaterialBundle,
  side: 'left' | 'right'
): THREE.Group {
  const leafGroup = new three.Group();
  const sign = side === 'left' ? 1 : -1;
  const leafWidth = 1.76;
  const leafHeight = 4.65;
  const pivotOffsetX = sign * (leafWidth * 0.5);

  const leafParts: MergeGeometryPart[] = [
    {
      geometry: new three.BoxGeometry(leafWidth - 0.03, leafHeight, 0.16),
      matrix: makeTransform(three, pivotOffsetX, leafHeight * 0.5 - 2.0, 0),
    },
    {
      geometry: new three.BoxGeometry(leafWidth - 0.34, leafHeight - 0.46, 0.19),
      matrix: makeTransform(three, pivotOffsetX, leafHeight * 0.5 - 2.0, 0.015),
    },
  ];
  const carvedLeafMesh = new three.Mesh(
    mergeStaticGeometries(three, leafParts),
    materials.emeraldMarble
  );
  leafGroup.add(carvedLeafMesh);

  const starGeo = new three.ExtrudeGeometry(createOctagramStarShape(three, 0.48), {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 1,
  });
  const starMesh = new three.Mesh(starGeo, materials.girihTrim);
  starMesh.position.set(pivotOffsetX, 0.42, 0.09);
  leafGroup.add(starMesh);

  return leafGroup;
}

function makeTransform(
  three: ThreeNamespace,
  x: number,
  y: number,
  z: number,
  sx = 1,
  sy = 1,
  sz = 1
): THREE.Matrix4 {
  const m = new three.Matrix4();
  m.compose(
    new three.Vector3(x, y, z),
    new three.Quaternion(),
    new three.Vector3(sx, sy, sz)
  );
  return m;
}

/**
 * Builds the procedural 3D Sadar Darwaza entrance with merged static architectural stonework
 * (trimmed polygon & draw-call budget) so the opening double doors directly unveil Markazi Sehan.
 */
export function buildSadarDarwazaScene(
  three: ThreeNamespace,
  qualityTier: ThreeQualityTier
): SadarDarwazaSceneHandle {
  const detail = TIER_DETAIL_MAP[qualityTier];
  const scene = new three.Scene();
  scene.background = new three.Color(0x040809);
  scene.fog = new three.FogExp2(0x06161a, 0.011);

  const materials = createPalaceMaterials(three, qualityTier);
  const skyDomeGroup = new three.Group();
  skyDomeGroup.name = 'sadar-sky-dome-group';
  const portalArchGroup = new three.Group();
  portalArchGroup.name = 'sadar-portal-arch-group';
  const minaretsGroup = new three.Group();
  minaretsGroup.name = 'sadar-minarets-group';
  scene.add(skyDomeGroup, portalArchGroup, minaretsGroup);

  const { skyMesh, stars, skyUniforms, starUniforms } = createStarDome(three, detail.starCount);
  skyDomeGroup.add(skyMesh, stars);

  // Nocturnal emerald atmospheric lighting + foreground braziers + interior mansion core light
  const hemiLight = new three.HemisphereLight(0x2d8492, 0x0a242b, 1.55);
  const rimLight = new three.DirectionalLight(0x88e6df, 0.85);
  rimLight.position.set(6.5, 9.0, 8.5);
  const leftBrazierLight = new three.PointLight(0xf6c55c, 14, 19, 1.55);
  leftBrazierLight.position.set(-2.95, -0.75, 1.85);
  const rightBrazierLight = new three.PointLight(0xf6c55c, 14, 19, 1.55);
  rightBrazierLight.position.set(2.95, -0.75, 1.85);
  const innerCourtyardLight = new three.PointLight(0xf5cf88, 16, 42, 1.05);
  innerCourtyardLight.position.set(0, 6.2, -13.5);
  scene.add(hemiLight, rimLight, leftBrazierLight, rightBrazierLight, innerCourtyardLight);

  // Exterior reflective dark greenish-blue marble forecourt ending strictly at the z = -2.2 gate threshold
  const floorGeo = new three.PlaneGeometry(42, 16, 4, 4);
  const floorMesh = new three.Mesh(floorGeo, materials.courtyardFloor);
  floorMesh.rotation.x = -Math.PI * 0.5;
  floorMesh.position.set(0, -2.4, 5.8);
  portalArchGroup.add(floorMesh);

  // Merge static Emerald Marble geometry across steps, pishtaq, engaged columns & flanking wings -> 1 draw call
  const emeraldParts: MergeGeometryPart[] = [];
  for (let i = 0; i < 3; i += 1) {
    emeraldParts.push({
      geometry: new three.BoxGeometry(9.4 - i * 0.6, 0.14, 0.68),
      matrix: makeTransform(three, 0, -2.33 + i * 0.14, 1.8 - i * 0.55),
    });
  }
  for (const bx of [-3.85, 3.85]) {
    emeraldParts.push({
      geometry: new three.BoxGeometry(0.65, 0.72, 2.6),
      matrix: makeTransform(three, bx, -2.02, 1.25),
    });
  }

  const pishtaqShape = new three.Shape();
  pishtaqShape.moveTo(-3.45, -2.0);
  pishtaqShape.lineTo(3.45, -2.0);
  pishtaqShape.lineTo(3.45, 5.35);
  pishtaqShape.lineTo(-3.45, 5.35);
  pishtaqShape.closePath();
  pishtaqShape.holes.push(createPointedArchPath(three, 2.18, 2.45, 4.45, -2.0));
  emeraldParts.push({
    geometry: new three.ExtrudeGeometry(pishtaqShape, {
      depth: 1.55,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.11,
      bevelSegments: 3,
      curveSegments: detail.curveSegments,
    }),
    matrix: makeTransform(three, 0, 0, -0.78),
  });

  const colSpecs: readonly (readonly [number, number, number, number])[] = [
    [-3.18, 0.72, 1.1, 1.1],
    [3.18, 0.72, 1.1, 1.1],
    [-2.05, 0.45, 0.78, 0.92],
    [2.05, 0.45, 0.78, 0.92],
  ];
  for (const [cx, cz, sx, sy] of colSpecs) {
    emeraldParts.push({
      geometry: new three.CylinderGeometry(0.22, 0.26, 6.2, detail.radialSegs, 4),
      matrix: makeTransform(three, cx, 1.1, cz, sx, sy, sx),
    });
  }

  for (let i = 0; i < 12; i += 1) {
    const isLeft = i < 6;
    const rank = i % 6;
    const xPos = (isLeft ? -1 : 1) * (6.7 + rank * 2.15);
    emeraldParts.push({
      geometry: new three.TorusGeometry(0.95, 0.14, 10, detail.radialSegs, Math.PI),
      matrix: makeTransform(three, xPos, 0.85, -1.65, 1, 1.35, 1),
    });
  }

  const staticEmeraldMesh = new three.Mesh(
    mergeStaticGeometries(three, emeraldParts),
    materials.emeraldMarble
  );
  portalArchGroup.add(staticEmeraldMesh);

  // Merge static Obsidian Stonework (portal reveal + flanking colonnade piers) -> 1 draw call
  const obsidianParts: MergeGeometryPart[] = [];
  const innerRevealShape = new three.Shape();
  innerRevealShape.moveTo(-2.3, -2.0);
  innerRevealShape.lineTo(2.3, -2.0);
  innerRevealShape.lineTo(2.3, 4.75);
  innerRevealShape.lineTo(-2.3, 4.75);
  innerRevealShape.closePath();
  innerRevealShape.holes.push(createPointedArchPath(three, 1.78, 2.15, 3.92, -2.0));
  obsidianParts.push({
    geometry: new three.ExtrudeGeometry(innerRevealShape, {
      depth: 1.25,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 2,
      curveSegments: detail.curveSegments,
    }),
    matrix: makeTransform(three, 0, 0, -1.05),
  });

  for (let i = 0; i < 12; i += 1) {
    const isLeft = i < 6;
    const rank = i % 6;
    const xPos = (isLeft ? -1 : 1) * (6.7 + rank * 2.15);
    obsidianParts.push({
      geometry: new three.BoxGeometry(0.45, 4.2, 0.75),
      matrix: makeTransform(three, xPos + (isLeft ? -1.08 : 1.08), -0.25, -1.65),
    });
  }
  for (const px of [-5.65, 5.65]) {
    obsidianParts.push({
      geometry: new three.BoxGeometry(0.45, 4.2, 0.75),
      matrix: makeTransform(three, px, -0.25, -1.65),
    });
  }

  const staticObsidianMesh = new three.Mesh(
    mergeStaticGeometries(three, obsidianParts),
    materials.obsidianStone
  );
  portalArchGroup.add(staticObsidianMesh);

  // Merge static Liquid Gold cornice & braziers -> 1 draw call
  const brazierUrnProfile = [
    new three.Vector2(0.0, 0.0),
    new three.Vector2(0.32, 0.04),
    new three.Vector2(0.18, 0.35),
    new three.Vector2(0.44, 0.72),
    new three.Vector2(0.38, 0.86),
    new three.Vector2(0.0, 0.78),
  ];
  const goldParts: MergeGeometryPart[] = [
    {
      geometry: new three.BoxGeometry(7.35, 0.28, 1.85),
      matrix: makeTransform(three, 0, 5.45, 0),
    },
    {
      geometry: new three.LatheGeometry(brazierUrnProfile, 16),
      matrix: makeTransform(three, -2.95, -1.62, 1.75),
    },
    {
      geometry: new three.LatheGeometry(brazierUrnProfile, 16),
      matrix: makeTransform(three, 2.95, -1.62, 1.75),
    },
  ];
  const staticGoldMesh = new three.Mesh(
    mergeStaticGeometries(three, goldParts),
    materials.liquidGold
  );
  portalArchGroup.add(staticGoldMesh);

  // Vaulted Muqarnas Arch Ribs (InstancedMesh -> 1 draw call, lean triangle count)
  const dummy = new three.Object3D();
  const vaultRibGeo = new three.TorusGeometry(
    1.95,
    0.075,
    10,
    detail.radialSegs + 14,
    Math.PI
  );
  const vaultRibs = new three.InstancedMesh(
    vaultRibGeo,
    materials.girihTrim,
    detail.vaultRibCount
  );
  vaultRibs.frustumCulled = false;
  for (let i = 0; i < detail.vaultRibCount; i += 1) {
    const t = i / Math.max(1, detail.vaultRibCount - 1);
    const scale = 1.0 - t * 0.24;
    dummy.position.set(0, 2.15 + Math.sin(t * Math.PI) * 0.14, 0.55 - t * 1.45);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(scale, scale * 1.08, 1);
    dummy.updateMatrix();
    vaultRibs.setMatrixAt(i, dummy.matrix);
  }
  vaultRibs.instanceMatrix.needsUpdate = true;
  portalArchGroup.add(vaultRibs);

  // Twin foreground glowing brazier ember bulbs (1 instanced draw call)
  const emberGeo = new three.SphereGeometry(0.24, 12, 10);
  const embers = new three.InstancedMesh(emberGeo, materials.emberGlow, 2);
  [-2.95, 2.95].forEach((bx, idx) => {
    dummy.position.set(bx, -0.78, 1.75);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1.25, 1);
    dummy.updateMatrix();
    embers.setMatrixAt(idx, dummy.matrix);
  });
  embers.instanceMatrix.needsUpdate = true;
  portalArchGroup.add(embers);

  // Twin flanking 3D Minarets inside parallax minaretsGroup (4 instanced draw calls)
  const leftMinaret = new three.Group();
  const rightMinaret = new three.Group();
  leftMinaret.position.set(-4.65, -2.0, -0.35);
  rightMinaret.position.set(4.65, -2.0, -0.35);
  minaretsGroup.add(leftMinaret, rightMinaret);

  const minarShaftGeo = new three.CylinderGeometry(0.46, 0.62, 8.2, detail.radialSegs, 4);
  const minarShafts = new three.InstancedMesh(minarShaftGeo, materials.obsidianStone, 2);
  [-4.65, 4.65].forEach((mx, idx) => {
    dummy.position.set(mx, 2.1, -0.35);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    minarShafts.setMatrixAt(idx, dummy.matrix);
  });
  minarShafts.instanceMatrix.needsUpdate = true;
  minaretsGroup.add(minarShafts);

  const minaretGoldParts: MergeGeometryPart[] = [];
  for (const mx of [-4.65, 4.65]) {
    minaretGoldParts.push({
      geometry: new three.CylinderGeometry(0.76, 0.56, 0.34, 14, 2),
      matrix: makeTransform(three, mx, 3.85, -0.35),
    });
    minaretGoldParts.push({
      geometry: new three.CylinderGeometry(0.65, 0.48, 0.34, 14, 2),
      matrix: makeTransform(three, mx, 6.15, -0.35),
    });
    minaretGoldParts.push({
      geometry: new three.ConeGeometry(0.075, 0.92, 12, 2),
      matrix: makeTransform(three, mx, 8.15, -0.35),
    });
  }
  const minaretGoldMesh = new three.Mesh(
    mergeStaticGeometries(three, minaretGoldParts),
    materials.liquidGold
  );
  minaretsGroup.add(minaretGoldMesh);

  const cupolaProfile = [
    new three.Vector2(0.0, 0.0),
    new three.Vector2(0.54, 0.05),
    new three.Vector2(0.68, 0.42),
    new three.Vector2(0.55, 0.82),
    new three.Vector2(0.24, 1.18),
    new three.Vector2(0.04, 1.48),
    new three.Vector2(0.0, 1.62),
  ];
  const cupolaGeo = new three.LatheGeometry(cupolaProfile, detail.radialSegs);
  const cupolas = new three.InstancedMesh(cupolaGeo, materials.emeraldMarble, 2);
  [-4.65, 4.65].forEach((mx, idx) => {
    dummy.position.set(mx, 6.28, -0.35);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    cupolas.setMatrixAt(idx, dummy.matrix);
  });
  cupolas.instanceMatrix.needsUpdate = true;
  minaretsGroup.add(cupolas);

  // Articulated 3D Double Doors seated cleanly inside the threshold recess (open inward directly into Markazi Sehan)
  const leftDoorGroup = createDoorLeaf(three, materials, 'left');
  leftDoorGroup.position.set(-1.76, 0, -0.22);
  const rightDoorGroup = createDoorLeaf(three, materials, 'right');
  rightDoorGroup.position.set(1.76, 0, -0.22);
  portalArchGroup.add(leftDoorGroup, rightDoorGroup);

  // Floating 3D Holographic Liquid-Gold Astrolabe Seal at focal portal eye level
  const seal3D = buildHolographicSeal3D(three, materials);
  seal3D.group.position.set(0, 1.38, 0.58);
  scene.add(seal3D.group);

  let currentDoorOpen = 0;

  function setDoorOpenProgress(progress: number): void {
    currentDoorOpen = Math.max(0, Math.min(1, progress));
    // Swing both obsidian leaves smoothly inward (-Z) along the portal reveals (0 -> +-1.52 rad)
    const swingAngle = currentDoorOpen * 1.52;
    leftDoorGroup.rotation.y = swingAngle;
    rightDoorGroup.rotation.y = -swingAngle;
    innerCourtyardLight.intensity = 16 + currentDoorOpen * 16;
  }

  function update(
    elapsedSec: number,
    dtSec: number,
    pixelRatio: number,
    parallaxX = 0,
    parallaxY = 0,
    sealScale = 1,
    chargeProgress = 0
  ): void {
    skyUniforms.uTime.value = elapsedSec;
    starUniforms.uTime.value = elapsedSec;
    starUniforms.uPixelRatio.value = pixelRatio;

    const chargeBoost = 1 + chargeProgress * 0.45;
    const flicker = Math.sin(elapsedSec * 3.8) * 1.1 + Math.cos(elapsedSec * 6.2) * 0.6;
    leftBrazierLight.intensity = (14 + flicker) * chargeBoost;
    rightBrazierLight.intensity = (14 - flicker * 0.7) * chargeBoost;
    innerCourtyardLight.intensity = 16 + chargeProgress * 6 + currentDoorOpen * 16;

    seal3D.update(elapsedSec, dtSec, parallaxX, parallaxY, sealScale);
  }

  return {
    scene,
    materials,
    seal3D,
    skyDomeGroup,
    portalArchGroup,
    minaretsGroup,
    leftMinaret,
    rightMinaret,
    leftDoorGroup,
    rightDoorGroup,
    innerCourtyardLight,
    setDoorOpenProgress,
    update,
  };
}
