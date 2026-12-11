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

const PETAL_COUNT = 750;
const GLITTER_COUNT = 950;
const TOTAL_EFFECT_SEC = 9.5;

const FOYER_CANNONS: readonly (readonly [number, number, number])[] = [
  [-2.6, 5.2, -1.8],
  [2.6, 5.2, -1.8],
  [-2.2, 5.0, -4.4],
  [2.2, 5.0, -4.4],
] as const;

const PETAL_PALETTE = [
  0xb81d38, // Crimson rose
  0xe86b82, // Blush rose
  0xe59a24, // Marigold saffron
  0xf7ebd9, // Cream ivory blossom
] as const;

const GLITTER_PALETTE = [
  0xffd166, // Liquid gold foil
  0xf6e2a8, // Warm champagne
  0xe8998d, // Rose-gold shimmer
] as const;

function fractSeed(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function createCurvedPetalGeometry(three: ThreeNamespace): THREE.BufferGeometry {
  const geo = new three.PlaneGeometry(0.092, 0.128, 2, 3);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / 0.046;
    const ny = y / 0.064;
    // Taper base & tip like an organic rose petal + gentle cup curvature
    const taper = 1 - Math.pow(ny, 2) * 0.44;
    const cupZ = (nx * nx * 0.015) - (ny * ny * 0.013);
    pos.setXYZ(i, x * taper, y, cupZ);
  }
  geo.computeVertexNormals();
  return geo;
}

function createDiamondGlitterGeometry(three: ThreeNamespace): THREE.BufferGeometry {
  const geo = new three.CircleGeometry(0.019, 4);
  geo.scale(0.88, 1.22, 1);
  return geo;
}

/**
 * Celebratory entrance welcome burst & petal shower (`CelebrationBurstEffect`):
 * - Spawns automatically when the user takes one step inside the Grand Hall foyer.
 * - Combines `320` fluttering 3D curved rose/marigold/ivory petals (`InstancedMesh`)
 *   with `450` metallic foil gold/champagne/rose-gold glitter flakes (`InstancedMesh`).
 * - Total cost: strictly 2 GPU draw calls when active, 0 when idle, 0 per-frame allocations.
 */
export function createCelebrationBurstEffect(
  three: ThreeNamespace,
  emitterOrigin: readonly [number, number, number] = [0, 3.25, -2.6]
): CelebrationBurstHandle {
  const group = new three.Group();
  group.name = 'entrance-celebration-burst';
  group.visible = false;

  const petalGeo = createCurvedPetalGeometry(three);
  const petalMat = new three.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.42,
    metalness: 0.06,
    side: three.DoubleSide,
    envMapIntensity: 1.05,
  });

  const glitterGeo = createDiamondGlitterGeometry(three);
  const glitterMat = new three.MeshStandardMaterial({
    color: 0xfff5cc,
    metalness: 0.78,
    roughness: 0.1,
    side: three.DoubleSide,
    emissive: 0xe6b43a,
    emissiveIntensity: 1.05,
    envMapIntensity: 2.6,
  });

  const petalInstanced = new three.InstancedMesh(petalGeo, petalMat, PETAL_COUNT);
  petalInstanced.frustumCulled = false;

  const glitterInstanced = new three.InstancedMesh(glitterGeo, glitterMat, GLITTER_COUNT);
  glitterInstanced.frustumCulled = false;

  group.add(petalInstanced, glitterInstanced);

  const colorTmp = new three.Color();
  for (let i = 0; i < PETAL_COUNT; i += 1) {
    colorTmp.setHex(PETAL_PALETTE[i % PETAL_PALETTE.length]!);
    petalInstanced.setColorAt(i, colorTmp);
  }
  if (petalInstanced.instanceColor) petalInstanced.instanceColor.needsUpdate = true;

  for (let i = 0; i < GLITTER_COUNT; i += 1) {
    colorTmp.setHex(GLITTER_PALETTE[i % GLITTER_PALETTE.length]!);
    glitterInstanced.setColorAt(i, colorTmp);
  }
  if (glitterInstanced.instanceColor) glitterInstanced.instanceColor.needsUpdate = true;

  // Flat typed state buffers (zero GC allocation during animation ticks)
  const pPos = new Float32Array(PETAL_COUNT * 3);
  const pVel = new Float32Array(PETAL_COUNT * 3);
  const pRot = new Float32Array(PETAL_COUNT * 3);
  const pPhase = new Float32Array(PETAL_COUNT);
  const pScale = new Float32Array(PETAL_COUNT);

  const gPos = new Float32Array(GLITTER_COUNT * 3);
  const gVel = new Float32Array(GLITTER_COUNT * 3);
  const gRot = new Float32Array(GLITTER_COUNT * 3);
  const gSpin = new Float32Array(GLITTER_COUNT * 3);
  const gScale = new Float32Array(GLITTER_COUNT);

  const dummy = new three.Object3D();
  let active = false;
  let burstAgeSec = 0;

  function seedParticles(): void {
    const [ox, oy, oz] = emitterOrigin;
    for (let i = 0; i < PETAL_COUNT; i += 1) {
      const i3 = i * 3;
      const r1 = fractSeed(i * 1.13 + 3.1);
      const r2 = fractSeed(i * 2.71 + 7.9);
      const r3 = fractSeed(i * 4.37 + 13.7);
      const r4 = fractSeed(i * 6.19 + 21.3);

      const cannon = FOYER_CANNONS[i % FOYER_CANNONS.length]!;
      const fromCannon = i < 480;
      const cx = fromCannon ? cannon[0] : ox + (r1 - 0.5) * 10.5;
      const cy = fromCannon ? cannon[1] + (r2 - 0.5) * 0.9 : oy + 1.2 + r2 * 2.8;
      const cz = fromCannon ? cannon[2] : oz - 1.4 + (r3 - 0.5) * 8.2;

      pPos[i3] = cx;
      pPos[i3 + 1] = cy;
      pPos[i3 + 2] = cz;

      const inwardYaw = Math.atan2(-cx, oz - 1.5 - cz) + (r4 - 0.5) * 1.45;
      const radialSpeed = fromCannon ? 1.8 + r2 * 3.1 : 0.75 + r2 * 2.4;
      pVel[i3] = Math.cos(inwardYaw) * radialSpeed;
      pVel[i3 + 1] = fromCannon ? 1.1 + r3 * 2.2 : -0.25 + (r3 - 0.3) * 1.2;
      pVel[i3 + 2] = Math.sin(inwardYaw) * radialSpeed - 0.95;

      pRot[i3] = r1 * Math.PI * 2;
      pRot[i3 + 1] = r2 * Math.PI * 2;
      pRot[i3 + 2] = r3 * Math.PI * 2;
      pPhase[i] = r4 * Math.PI * 2;
      pScale[i] = 0.85 + r1 * 0.58;
    }

    for (let i = 0; i < GLITTER_COUNT; i += 1) {
      const i3 = i * 3;
      const r1 = fractSeed(i * 1.97 + 17.3);
      const r2 = fractSeed(i * 3.53 + 29.1);
      const r3 = fractSeed(i * 5.29 + 41.7);
      const r4 = fractSeed(i * 7.81 + 53.9);

      const cannon = FOYER_CANNONS[i % FOYER_CANNONS.length]!;
      gPos[i3] = cannon[0] + (r1 - 0.5) * 1.1;
      gPos[i3 + 1] = cannon[1] + (r2 - 0.5) * 0.9;
      gPos[i3 + 2] = cannon[2] + (r3 - 0.5) * 1.1;

      const az = r4 * Math.PI * 2;
      const burstSpd = 1.65 + r1 * 4.9;
      gVel[i3] = Math.cos(az) * burstSpd + -cannon[0] * 0.42;
      gVel[i3 + 1] = 0.65 + r2 * 2.45;
      gVel[i3 + 2] = Math.sin(az) * burstSpd - 1.2;

      gRot[i3] = r1 * Math.PI * 2;
      gRot[i3 + 1] = r2 * Math.PI * 2;
      gRot[i3 + 2] = r3 * Math.PI * 2;

      gSpin[i3] = (r1 - 0.5) * 18.0;
      gSpin[i3 + 1] = (r2 - 0.5) * 20.0;
      gSpin[i3 + 2] = (r3 - 0.5) * 16.0;
      gScale[i] = 0.88 + r4 * 0.95;
    }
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

  function update(dtSec: number, elapsedSec: number): void {
    if (!active) return;

    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    burstAgeSec += dt;
    if (burstAgeSec >= TOTAL_EFFECT_SEC) {
      reset();
      return;
    }

    const fadeOut =
      burstAgeSec <= 7.2
        ? 1.0
        : Math.max(0, 1 - (burstAgeSec - 7.2) / (TOTAL_EFFECT_SEC - 7.2));
    const petalDrag = Math.exp(-dt * 1.85);
    const glitterDrag = Math.exp(-dt * 2.25);

    for (let i = 0; i < PETAL_COUNT; i += 1) {
      const i3 = i * 3;
      let px = pPos[i3]!;
      let py = pPos[i3 + 1]!;
      let pz = pPos[i3 + 2]!;

      let vx = pVel[i3]! * petalDrag;
      let vy = pVel[i3 + 1]! * petalDrag - 1.15 * dt;
      let vz = pVel[i3 + 2]! * petalDrag;

      // Graceful horizontal flutter along air currents while falling
      const ph = pPhase[i]! + elapsedSec * 2.4;
      const flutterX = Math.sin(ph) * 0.62;
      const flutterZ = Math.cos(ph * 0.82) * 0.52;

      if (py > 0.04) {
        px += (vx + flutterX) * dt;
        py = Math.max(0.03, py + vy * dt);
        pz += (vz + flutterZ) * dt;
        pRot[i3]! += (1.8 + Math.sin(ph) * 1.1) * dt;
        pRot[i3 + 1]! += 2.3 * dt;
        pRot[i3 + 2]! += 1.4 * dt;
      } else {
        vx = 0;
        vy = 0;
        vz = 0;
      }

      pPos[i3] = px;
      pPos[i3 + 1] = py;
      pPos[i3 + 2] = pz;
      pVel[i3] = vx;
      pVel[i3 + 1] = Math.max(-1.45, vy);
      pVel[i3 + 2] = vz;

      const s = pScale[i]! * fadeOut;
      dummy.position.set(px, py, pz);
      dummy.rotation.set(pRot[i3]!, pRot[i3 + 1]!, pRot[i3 + 2]!);
      dummy.scale.setScalar(Math.max(0.0001, s));
      dummy.updateMatrix();
      petalInstanced.setMatrixAt(i, dummy.matrix);
    }
    petalInstanced.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < GLITTER_COUNT; i += 1) {
      const i3 = i * 3;
      let gx = gPos[i3]!;
      let gy = gPos[i3 + 1]!;
      let gz = gPos[i3 + 2]!;

      const vx = gVel[i3]! * glitterDrag;
      const vy = gVel[i3 + 1]! * glitterDrag - 1.68 * dt;
      const vz = gVel[i3 + 2]! * glitterDrag;

      if (gy > 0.03) {
        gx += vx * dt;
        gy = Math.max(0.025, gy + vy * dt);
        gz += vz * dt;
        gRot[i3]! += gSpin[i3]! * dt;
        gRot[i3 + 1]! += gSpin[i3 + 1]! * dt;
        gRot[i3 + 2]! += gSpin[i3 + 2]! * dt;
      }

      gPos[i3] = gx;
      gPos[i3 + 1] = gy;
      gPos[i3 + 2] = gz;
      gVel[i3] = vx;
      gVel[i3 + 1] = Math.max(-1.85, vy);
      gVel[i3 + 2] = vz;

      // Subtle diamond shimmer pulse while tumbling
      const glint = 0.78 + 0.38 * Math.abs(Math.sin(gRot[i3 + 1]! * 2.0));
      const s = gScale[i]! * glint * fadeOut;
      dummy.position.set(gx, gy, gz);
      dummy.rotation.set(gRot[i3]!, gRot[i3 + 1]!, gRot[i3 + 2]!);
      dummy.scale.setScalar(Math.max(0.0001, s));
      dummy.updateMatrix();
      glitterInstanced.setMatrixAt(i, dummy.matrix);
    }
    glitterInstanced.instanceMatrix.needsUpdate = true;
  }

  function dispose(): void {
    petalGeo.dispose();
    petalMat.dispose();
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
