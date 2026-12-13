import type * as THREE from 'three';
import type { ThreeNamespace } from '../loader';

export interface CelebrationBurstHandle {
  readonly group: THREE.Group;
  triggerBurst(): void;
  setWarmupVisible(visible: boolean): void;
  reset(): void;
  isActive(): boolean;
  update(dtSec: number, elapsedSec: number): void;
  dispose(): void;
}

const PETAL_COUNT = 1650;
const MINI_ROSE_COUNT = 450; // Combined Layer 1 roses = 2,100 instances
const FLOWER_COUNT = 950; // Layer 2 assorted marigold / jasmine / cherry blossoms
const LEAF_COUNT = 1350; // Layer 3 Mohabbatein golden-autumn Maple/Chinar leaves
const GLITTER_COUNT = 2100; // Layer 4 high-reflectance sparkling glitter & confetti (Total = 6,500)
const TOTAL_EFFECT_SEC = 25.0;
const CANOPY_EMIT_UNTIL_SEC = 23.0;

const FOYER_CANNONS: readonly (readonly [number, number, number])[] = [
  [-2.4, 4.9, -1.5],
  [2.4, 4.9, -1.5],
  [-2.2, 4.9, -4.4],
  [2.2, 4.9, -4.4],
] as const;

const ROSE_PALETTE = [
  0xc81d38, // Crimson red
  0xf4c430, // Canary yellow
  0xf06292, // Blush pink
  0xd81b60, // Magenta pink
  0xfffaf0, // Ivory white
  0xff8a65, // Warm peach-coral
] as const;

const FLOWER_PALETTE = [
  0xf39c12, // Golden marigold
  0xff7f11, // Saffron orange marigold
  0xfffdf7, // Pure white jasmine
  0xf8bbd0, // Soft pastel pink cherry blossom
] as const;

const MAPLE_PALETTE = [
  0xe69d24, // Sunlit golden-amber
  0xd95b26, // Warm burnt-orange
  0x9e2a2b, // Deep crimson-russet
] as const;

const GLITTER_PALETTE = [
  0xffd166, // Liquid gold
  0xe8998d, // Rose gold
  0xf5f0e6, // Champagne silver
] as const;

function fractSeed(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** Merges multiple indexed/non-indexed BufferGeometries into one static single-draw geometry. */
function mergeStaticGeometries(
  three: ThreeNamespace,
  parts: readonly THREE.BufferGeometry[]
): THREE.BufferGeometry {
  const nonIndexed = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (const g of nonIndexed) {
    totalVerts += g.getAttribute('position').count;
  }

  const posArr = new Float32Array(totalVerts * 3);
  const normArr = new Float32Array(totalVerts * 3);
  let cursor = 0;

  nonIndexed.forEach((g, idx) => {
    g.computeVertexNormals();
    const pos = g.getAttribute('position');
    const norm = g.getAttribute('normal');
    for (let i = 0; i < pos.count; i += 1) {
      const out = (cursor + i) * 3;
      posArr[out] = pos.getX(i);
      posArr[out + 1] = pos.getY(i);
      posArr[out + 2] = pos.getZ(i);
      normArr[out] = norm.getX(i);
      normArr[out + 1] = norm.getY(i);
      normArr[out + 2] = norm.getZ(i);
    }
    cursor += pos.count;
    if (g !== parts[idx]) {
      g.dispose();
    }
    parts[idx]?.dispose();
  });

  const merged = new three.BufferGeometry();
  merged.setAttribute('position', new three.BufferAttribute(posArr, 3));
  merged.setAttribute('normal', new three.BufferAttribute(normArr, 3));
  return merged;
}

function createCurvedPetalGeometry(three: ThreeNamespace): THREE.BufferGeometry {
  const geo = new three.PlaneGeometry(0.098, 0.136, 2, 3);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / 0.049;
    const ny = y / 0.068;
    const taper = 1 - Math.pow(ny, 2) * 0.44;
    const cupZ = nx * nx * 0.017 - ny * ny * 0.014;
    pos.setXYZ(i, x * taper, y, cupZ);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Sculpted miniature 3D layered rose bloom (inner bud + 2 petal whorls). */
function createMiniRoseBloomGeometry(three: ThreeNamespace): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const centerBud = new three.ConeGeometry(0.022, 0.044, 6);
  centerBud.rotateX(Math.PI);
  centerBud.translate(0, 0.012, 0);
  parts.push(centerBud);

  for (let ring = 0; ring < 2; ring += 1) {
    const count = ring === 0 ? 5 : 6;
    const radius = ring === 0 ? 0.024 : 0.044;
    const tilt = ring === 0 ? 0.48 : 0.92;
    const petalW = ring === 0 ? 0.036 : 0.052;
    const petalH = ring === 0 ? 0.042 : 0.056;
    for (let k = 0; k < count; k += 1) {
      const ang = (k / count) * Math.PI * 2 + ring * 0.35;
      const p = new three.PlaneGeometry(petalW, petalH, 1, 2);
      p.translate(0, petalH * 0.45, 0);
      p.rotateX(tilt);
      p.translate(0, 0, radius);
      p.rotateY(ang);
      parts.push(p);
    }
  }
  return mergeStaticGeometries(three, parts);
}

/** 6-petal cupped blossom with center dome (marigold / jasmine / cherry blossom). */
function createAssortedFlowerGeometry(three: ThreeNamespace): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const core = new three.CylinderGeometry(0.014, 0.01, 0.014, 6);
  parts.push(core);

  for (let k = 0; k < 6; k += 1) {
    const ang = (k / 6) * Math.PI * 2;
    const petal = new three.CircleGeometry(0.026, 5);
    petal.scale(0.74, 1.28, 1);
    petal.rotateX(-Math.PI * 0.42);
    petal.translate(0, 0.004, 0.03);
    petal.rotateY(ang);
    parts.push(petal);
  }
  return mergeStaticGeometries(three, parts);
}

/** Iconic 5-lobed serrated palmate Maple / Chinar leaf with delicate stem & subtle 3D arch. */
function createMohabbateinMapleGeometry(three: ThreeNamespace): THREE.BufferGeometry {
  const shape = new three.Shape();
  shape.moveTo(0, -0.095);
  shape.lineTo(0.006, -0.095);
  shape.lineTo(0.007, -0.042);
  // Lower right lobe
  shape.lineTo(0.056, -0.052);
  shape.lineTo(0.044, -0.022);
  shape.lineTo(0.032, -0.016);
  // Middle right serrated lobe
  shape.lineTo(0.096, 0.016);
  shape.lineTo(0.072, 0.032);
  shape.lineTo(0.082, 0.052);
  shape.lineTo(0.038, 0.038);
  // Central crown lobe
  shape.lineTo(0.024, 0.072);
  shape.lineTo(0.012, 0.068);
  shape.lineTo(0, 0.105);
  shape.lineTo(-0.012, 0.068);
  shape.lineTo(-0.024, 0.072);
  // Middle left serrated lobe
  shape.lineTo(-0.038, 0.038);
  shape.lineTo(-0.082, 0.052);
  shape.lineTo(-0.072, 0.032);
  shape.lineTo(-0.096, 0.016);
  // Lower left lobe
  shape.lineTo(-0.032, -0.016);
  shape.lineTo(-0.044, -0.022);
  shape.lineTo(-0.056, -0.052);
  shape.lineTo(-0.007, -0.042);
  shape.lineTo(-0.006, -0.095);
  shape.closePath();

  const geo = new three.ShapeGeometry(shape, 1);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const archZ = -0.014 * (x * x * 100) + 0.008 * Math.sin(y * 16);
    pos.setZ(i, archZ * 0.16);
  }
  geo.computeVertexNormals();
  return geo;
}

function createDiamondGlitterGeometry(three: ThreeNamespace): THREE.BufferGeometry {
  const geo = new three.CircleGeometry(0.022, 4);
  geo.scale(0.88, 1.24, 1);
  return geo;
}

interface ParticleSimState {
  readonly count: number;
  readonly pos: Float32Array;
  readonly vel: Float32Array;
  readonly rot: Float32Array;
  readonly phase: Float32Array;
  readonly scale: Float32Array;
  readonly mesh: THREE.InstancedMesh;
}

/**
 * 18-Second Celebratory Grand Hall Canopy & Foyer Shower (`CelebrationBurstEffect`):
 * - 3,200 instanced botanical & metallic particles across strictly 5 GPU draw calls:
 *   1) Multi-color Velvet Rose Petals (`820`) + 3D Miniature Rose Blooms (`230`) = `1,050` roses
 *   2) Assorted Marigold, Jasmine & Cherry Blossoms (`450`)
 *   3) Iconic "Mohabbatein" Golden-Autumn Palmate Maple/Chinar Leaves (`650`)
 *   4) Sparkling Metallic Gold/Rose-Gold/Champagne Glitter & Confetti (`1,050`)
 * - Fires an immediate multi-cannon entrance burst + 18s continuous hall overhead canopy rain.
 */
export function createCelebrationBurstEffect(
  three: ThreeNamespace,
  emitterOrigin: readonly [number, number, number] = [0, 3.25, -2.6]
): CelebrationBurstHandle {
  const group = new three.Group();
  group.name = 'entrance-celebration-burst';
  group.visible = false;

  const petalGeo = createCurvedPetalGeometry(three);
  const roseGeo = createMiniRoseBloomGeometry(three);
  const flowerGeo = createAssortedFlowerGeometry(three);
  const leafGeo = createMohabbateinMapleGeometry(three);
  const glitterGeo = createDiamondGlitterGeometry(three);

  const petalMat = new three.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.44,
    metalness: 0.05,
    side: three.DoubleSide,
    envMapIntensity: 1.0,
  });

  const botanicalMat = new three.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.48,
    metalness: 0.04,
    side: three.DoubleSide,
    envMapIntensity: 0.95,
  });

  const leafMat = new three.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.46,
    metalness: 0.08,
    side: three.DoubleSide,
    emissive: 0x3b1b04,
    emissiveIntensity: 0.25,
    envMapIntensity: 1.15,
  });

  const glitterMat = new three.MeshStandardMaterial({
    color: 0xfff6d2,
    metalness: 0.94,
    roughness: 0.12,
    side: three.DoubleSide,
    emissive: 0xe6b43a,
    emissiveIntensity: 1.15,
    envMapIntensity: 2.6,
  });

  function makeLayer(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    count: number,
    palette: readonly number[],
    seedSalt: number
  ): ParticleSimState {
    const mesh = new three.InstancedMesh(geo, mat, count);
    mesh.frustumCulled = false;
    const colorTmp = new three.Color();
    for (let i = 0; i < count; i += 1) {
      const idx = Math.floor(fractSeed(i * 3.19 + seedSalt) * palette.length) % palette.length;
      colorTmp.setHex(palette[idx]!);
      mesh.setColorAt(i, colorTmp);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);

    return {
      count,
      pos: new Float32Array(count * 3),
      vel: new Float32Array(count * 3),
      rot: new Float32Array(count * 3),
      phase: new Float32Array(count),
      scale: new Float32Array(count),
      mesh,
    };
  }

  const petalLayer = makeLayer(petalGeo, petalMat, PETAL_COUNT, ROSE_PALETTE, 1.7);
  const roseLayer = makeLayer(roseGeo, botanicalMat, MINI_ROSE_COUNT, ROSE_PALETTE, 5.3);
  const flowerLayer = makeLayer(flowerGeo, botanicalMat, FLOWER_COUNT, FLOWER_PALETTE, 9.1);
  const leafLayer = makeLayer(leafGeo, leafMat, LEAF_COUNT, MAPLE_PALETTE, 14.7);
  const glitterLayer = makeLayer(glitterGeo, glitterMat, GLITTER_COUNT, GLITTER_PALETTE, 21.9);

  const dummy = new three.Object3D();
  let active = false;
  let burstAgeSec = 0;

  function spawnInCanopy(
    layer: ParticleSimState,
    index: number,
    seedBase: number,
    initialCannonRatio: number,
    scaleMin: number,
    scaleSpan: number,
    isLeaf: boolean,
    isGlitter: boolean
  ): void {
    const i3 = index * 3;
    const r1 = fractSeed(seedBase + index * 1.17);
    const r2 = fractSeed(seedBase + index * 2.83);
    const r3 = fractSeed(seedBase + index * 4.61);
    const r4 = fractSeed(seedBase + index * 7.39);
    const useCannon = r4 < initialCannonRatio;

    const [ox, , oz] = emitterOrigin;
    const entranceZ = oz + 3.1; // ~+0.5m at compact entrance foyer extending 14m into central hall (-13.5m)

    if (useCannon) {
      const cannon = FOYER_CANNONS[index % FOYER_CANNONS.length]!;
      layer.pos[i3] = cannon[0] + (r1 - 0.5) * 1.1;
      layer.pos[i3 + 1] = cannon[1] + (r2 - 0.5) * 0.85;
      layer.pos[i3 + 2] = cannon[2] + (r3 - 0.5) * 1.1;

      const yaw = Math.atan2(-cannon[0], oz - 2.0 - cannon[2]) + (r4 - 0.5) * 1.6;
      const spd = (isGlitter ? 2.1 : 1.5) + r2 * (isGlitter ? 4.4 : 2.8);
      layer.vel[i3] = Math.cos(yaw) * spd;
      layer.vel[i3 + 1] = (isLeaf ? 0.4 : 0.95) + r3 * 2.1;
      layer.vel[i3 + 2] = Math.sin(yaw) * spd - 0.85;
    } else {
      layer.pos[i3] = ox + (r1 - 0.5) * 13.0;
      layer.pos[i3 + 1] = 4.6 + r2 * 1.6;
      layer.pos[i3 + 2] = entranceZ - r3 * 14.0;

      layer.vel[i3] = (r4 - 0.5) * (isLeaf ? 1.15 : 0.75);
      layer.vel[i3 + 1] = isLeaf ? -0.25 - r2 * 0.4 : -0.4 - r2 * 0.7;
      layer.vel[i3 + 2] = (r1 - 0.5) * (isLeaf ? 1.15 : 0.75);
    }

    layer.rot[i3] = r1 * Math.PI * 2;
    layer.rot[i3 + 1] = r2 * Math.PI * 2;
    layer.rot[i3 + 2] = r3 * Math.PI * 2;
    layer.phase[index] = r4 * Math.PI * 2;
    layer.scale[index] = scaleMin + r1 * scaleSpan;
  }

  function seedParticles(): void {
    const seedLayer = (
      layer: ParticleSimState,
      seedBase: number,
      cannonRatio: number,
      sMin: number,
      sSpan: number,
      isLeaf: boolean,
      isGlitter: boolean
    ) => {
      for (let i = 0; i < layer.count; i += 1) {
        spawnInCanopy(layer, i, seedBase, cannonRatio, sMin, sSpan, isLeaf, isGlitter);
        // Spread initial overhead canopy vertically between y=3.6..6.8 so rain fills frame right away
        if (fractSeed(seedBase + i * 7.39) >= cannonRatio) {
          layer.pos[i * 3 + 1] = 3.6 + fractSeed(seedBase + i * 9.73) * 3.2;
        }
      }
    };

    seedLayer(petalLayer, 10.1, 0.36, 0.88, 0.58, false, false);
    seedLayer(roseLayer, 44.3, 0.34, 0.85, 0.55, false, false);
    seedLayer(flowerLayer, 77.7, 0.3, 0.9, 0.55, false, false);
    seedLayer(leafLayer, 112.9, 0.25, 0.92, 0.56, true, false);
    seedLayer(glitterLayer, 155.5, 0.42, 0.9, 0.95, false, true);
  }

  function triggerBurst(): void {
    seedParticles();
    burstAgeSec = 0;
    active = true;
    group.visible = true;
    update(0.016, 0);
  }

  function reset(): void {
    active = false;
    burstAgeSec = 0;
    group.visible = false;
  }

  function stepLayer(
    layer: ParticleSimState,
    dt: number,
    elapsedSec: number,
    fadeOut: number,
    dragFactor: number,
    gravityAccel: number,
    terminalVy: number,
    swayAmpX: number,
    swayAmpZ: number,
    swayFreq: number,
    spinRate: number,
    respawnSeedBase: number,
    isLeaf: boolean,
    isGlitter: boolean
  ): void {
    const canRespawn = burstAgeSec < CANOPY_EMIT_UNTIL_SEC;

    for (let i = 0; i < layer.count; i += 1) {
      const i3 = i * 3;
      let px = layer.pos[i3]!;
      let py = layer.pos[i3 + 1]!;
      let pz = layer.pos[i3 + 2]!;

      let vx = layer.vel[i3]! * dragFactor;
      let vy = Math.max(terminalVy, layer.vel[i3 + 1]! * dragFactor - gravityAccel * dt);
      let vz = layer.vel[i3 + 2]! * dragFactor;

      const ph = layer.phase[i]! + elapsedSec * swayFreq;
      const swayX = Math.sin(ph) * swayAmpX;
      const swayZ = Math.cos(ph * 0.78) * swayAmpZ;

      if (py > 0.04) {
        px += (vx + swayX) * dt;
        py = Math.max(0.03, py + vy * dt);
        pz += (vz + swayZ) * dt;
        layer.rot[i3]! += (spinRate * 0.75 + Math.sin(ph) * spinRate * 0.55) * dt;
        layer.rot[i3 + 1]! += spinRate * dt;
        layer.rot[i3 + 2]! += spinRate * 0.62 * dt;
      } else if (canRespawn && i % 8 !== 0) {
        // Keep ~88% continuously showering from hall ceiling canopy for the full 23s emission window
        spawnInCanopy(
          layer,
          i,
          respawnSeedBase + Math.floor(burstAgeSec * 13),
          0,
          0.88,
          isGlitter ? 0.9 : 0.56,
          isLeaf,
          isGlitter
        );
        px = layer.pos[i3]!;
        py = layer.pos[i3 + 1]!;
        pz = layer.pos[i3 + 2]!;
        vx = layer.vel[i3]!;
        vy = layer.vel[i3 + 1]!;
        vz = layer.vel[i3 + 2]!;
      } else {
        vx = 0;
        vy = 0;
        vz = 0;
      }

      layer.pos[i3] = px;
      layer.pos[i3 + 1] = py;
      layer.pos[i3 + 2] = pz;
      layer.vel[i3] = vx;
      layer.vel[i3 + 1] = vy;
      layer.vel[i3 + 2] = vz;

      const glint = isGlitter ? 0.8 + 0.36 * Math.abs(Math.sin(layer.rot[i3 + 1]! * 2.0)) : 1.0;
      const s = layer.scale[i]! * glint * fadeOut;
      dummy.position.set(px, py, pz);
      dummy.rotation.set(layer.rot[i3]!, layer.rot[i3 + 1]!, layer.rot[i3 + 2]!);
      dummy.scale.setScalar(Math.max(0.0001, s));
      dummy.updateMatrix();
      layer.mesh.setMatrixAt(i, dummy.matrix);
    }
    layer.mesh.instanceMatrix.needsUpdate = true;
  }

  function update(dtSec: number, elapsedSec: number): void {
    if (!active) return;

    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    burstAgeSec += dt;
    if (burstAgeSec >= TOTAL_EFFECT_SEC) {
      reset();
      return;
    }

    const fadeOut =
      burstAgeSec <= CANOPY_EMIT_UNTIL_SEC
        ? 1.0
        : Math.max(0, 1 - (burstAgeSec - CANOPY_EMIT_UNTIL_SEC) / (TOTAL_EFFECT_SEC - CANOPY_EMIT_UNTIL_SEC));

    const petalDrag = Math.exp(-dt * 1.75);
    const leafDrag = Math.exp(-dt * 1.35);
    const glitterDrag = Math.exp(-dt * 2.15);

    stepLayer(petalLayer, dt, elapsedSec, fadeOut, petalDrag, 1.02, -1.25, 0.72, 0.58, 2.4, 2.2, 310, false, false);
    stepLayer(roseLayer, dt, elapsedSec, fadeOut, petalDrag, 1.28, -1.48, 0.45, 0.38, 1.9, 1.8, 520, false, false);
    stepLayer(flowerLayer, dt, elapsedSec, fadeOut, petalDrag, 1.18, -1.36, 0.56, 0.46, 2.1, 2.1, 740, false, false);
    stepLayer(leafLayer, dt, elapsedSec, fadeOut, leafDrag, 0.74, -0.82, 1.38, 1.18, 1.45, 1.55, 960, true, false);
    stepLayer(glitterLayer, dt, elapsedSec, fadeOut, glitterDrag, 1.45, -1.65, 0.42, 0.42, 3.2, 9.5, 1180, false, true);
  }

  function dispose(): void {
    petalGeo.dispose();
    petalMat.dispose();
    roseGeo.dispose();
    botanicalMat.dispose();
    flowerGeo.dispose();
    leafGeo.dispose();
    leafMat.dispose();
    glitterGeo.dispose();
    glitterMat.dispose();
  }

  function setWarmupVisible(visible: boolean): void {
    if (active) return;
    if (visible) {
      seedParticles();
      active = true;
      group.visible = true;
      update(0.016, 0.1);
      active = false;
    } else {
      group.visible = false;
    }
  }

  return {
    group,
    triggerBurst,
    setWarmupVisible,
    reset,
    isActive: () => active,
    update,
    dispose,
  };
}
