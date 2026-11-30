import type * as THREE from 'three';
import type { ThreeNamespace } from './loader';

export interface InstancedArchBatchOptions {
  readonly archCount?: number;
  readonly ringRadius?: number;
  readonly tubeRadius?: number;
  readonly radialSegments?: number;
  readonly tubularSegments?: number;
  readonly spacingZ?: number;
}

export interface InstancedArchBatch {
  readonly mesh: THREE.InstancedMesh;
  readonly triangleCount: number;
  readonly archCount: number;
}

export interface InstancedParticleField {
  readonly mesh: THREE.InstancedMesh;
  readonly maxCount: number;
  readonly triangleCount: number;
  update(elapsedSec: number, activeRatio: number): void;
}

/** Creates a procedural geometric brass roughness/bump DataTexture with zero network fetches. */
export function createBrassMicroSurfaceTexture(
  three: ThreeNamespace,
  size = 64
): THREE.DataTexture {
  const pixelCount = size * size;
  const data = new Uint8Array(pixelCount * 4);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const lattice =
        Math.sin((x / size) * Math.PI * 8) * Math.cos((y / size) * Math.PI * 8);
      const value = Math.round(145 + lattice * 55);
      data[idx] = value;
      data[idx + 1] = Math.round(value * 0.92);
      data[idx + 2] = Math.round(value * 0.72);
      data[idx + 3] = 255;
    }
  }

  const texture = new three.DataTexture(data, size, size, three.RGBAFormat);
  texture.wrapS = three.RepeatWrapping;
  texture.wrapT = three.RepeatWrapping;
  texture.repeat.set(6, 2);
  texture.needsUpdate = true;
  return texture;
}

/** Builds a metallic PBR gold/brass material backed by procedural GPU micro-surface maps. */
export function createPbrGoldMaterial(
  three: ThreeNamespace,
  surfaceTexture?: THREE.DataTexture
): THREE.MeshStandardMaterial {
  const texture = surfaceTexture ?? createBrassMicroSurfaceTexture(three);
  return new three.MeshStandardMaterial({
    color: 0xd4af37,
    metalness: 0.88,
    roughness: 0.28,
    roughnessMap: texture,
    bumpMap: texture,
    bumpScale: 0.035,
  });
}

/** Creates a custom GLSL geometric lattice ShaderMaterial for vaulted core rings. */
export function createHolographicShaderMaterial(three: ThreeNamespace): THREE.ShaderMaterial {
  return new three.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: three.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0.85 },
      uColorA: { value: new three.Color(0x5eead4) },
      uColorB: { value: new three.Color(0xfbbf24) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalDir;
      uniform float uTime;

      void main() {
        vUv = uv;
        vNormalDir = normalize(normalMatrix * normal);
        vec3 displaced = position + normal * (0.015 * sin(uv.x * 18.0 + uTime * 2.0));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vNormalDir;
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uColorA;
      uniform vec3 uColorB;

      void main() {
        float wave = 0.5 + 0.5 * sin(vUv.x * 25.1327 + uTime * 1.4);
        float grid = abs(sin(vUv.y * 12.5663 - uTime * 0.9));
        float fresnel = pow(1.0 - abs(vNormalDir.z), 1.6);
        vec3 color = mix(uColorA, uColorB, wave);
        float alpha = clamp((0.25 + 0.55 * grid) * (0.4 + fresnel) * uIntensity, 0.0, 0.9);
        gl_FragColor = vec4(color, alpha);
      }
    `,
  });
}

/** Instantiates a deep colonnade of architectural arches in a single GPU draw call (100k+ tris). */
export function createInstancedArchBatch(
  three: ThreeNamespace,
  material: THREE.Material,
  options: InstancedArchBatchOptions = {}
): InstancedArchBatch {
  const archCount = options.archCount ?? 72;
  const ringRadius = options.ringRadius ?? 2.35;
  const tubeRadius = options.tubeRadius ?? 0.14;
  const radialSegments = options.radialSegments ?? 16;
  const tubularSegments = options.tubularSegments ?? 48;
  const spacingZ = options.spacingZ ?? 0.95;

  // TorusGeometry has 2 * radialSegments * tubularSegments triangles = 1,536/arch -> 110,592 tris at 72 arches.
  const geometry = new three.TorusGeometry(
    ringRadius,
    tubeRadius,
    radialSegments,
    tubularSegments,
    Math.PI * 1.35
  );
  const mesh = new three.InstancedMesh(geometry, material, archCount);
  mesh.frustumCulled = false;

  const dummy = new three.Object3D();
  for (let i = 0; i < archCount; i += 1) {
    const t = i / Math.max(1, archCount - 1);
    dummy.position.set(Math.sin(t * Math.PI * 2) * 0.22, -0.3, -i * spacingZ);
    dummy.rotation.set(0, 0, Math.PI * -0.175 + Math.sin(i * 0.35) * 0.04);
    const scale = 1 - t * 0.18;
    dummy.scale.set(scale, scale * 1.12, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;

  const trianglesPerInstance = 2 * radialSegments * tubularSegments;
  return {
    mesh,
    archCount,
    triangleCount: trianglesPerInstance * archCount,
  };
}

/** Instantiates an animated dust/star motes field rendered in a single GPU draw call. */
export function createInstancedParticleField(
  three: ThreeNamespace,
  maxCount = 900,
  spread = 8
): InstancedParticleField {
  const geometry = new three.OctahedronGeometry(0.045, 1);
  const material = new three.MeshBasicMaterial({
    color: 0xfde68a,
    transparent: true,
    opacity: 0.72,
  });
  const mesh = new three.InstancedMesh(geometry, material, maxCount);
  mesh.frustumCulled = false;

  const dummy = new three.Object3D();
  const baseCoords = new Float32Array(maxCount * 3);
  for (let i = 0; i < maxCount; i += 1) {
    // Deterministic golden-angle cylindrical distribution (no Math.random SSR skew).
    const angle = i * 2.39996323;
    const radius = 0.6 + ((i % 29) / 29) * (spread * 0.48);
    baseCoords[i * 3] = Math.cos(angle) * radius;
    baseCoords[i * 3 + 1] = ((i % 19) / 19 - 0.5) * spread * 0.65;
    baseCoords[i * 3 + 2] = -((i % maxCount) / maxCount) * (spread * 6.5);
  }

  function update(elapsedSec: number, activeRatio: number): void {
    const clampedRatio = Math.max(0.15, Math.min(1, activeRatio));
    const activeCount = Math.max(1, Math.floor(maxCount * clampedRatio));
    mesh.count = activeCount;

    for (let i = 0; i < activeCount; i += 1) {
      const bx = baseCoords[i * 3] ?? 0;
      const by = baseCoords[i * 3 + 1] ?? 0;
      const bz = baseCoords[i * 3 + 2] ?? 0;
      const phase = elapsedSec * 0.7 + i * 0.13;
      dummy.position.set(
        bx + Math.sin(phase) * 0.16,
        by + Math.cos(phase * 0.85) * 0.18,
        bz
      );
      const pulse = 0.65 + 0.45 * Math.sin(phase * 1.3);
      dummy.scale.setScalar(pulse);
      dummy.rotation.set(phase * 0.4, phase * 0.6, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  update(0, 1);

  return {
    mesh,
    maxCount,
    // OctahedronGeometry detail=1 => 32 faces.
    triangleCount: 32 * maxCount,
    update,
  };
}
