import type * as THREE from 'three';
import type { ThreeNamespace } from '../loader';

export interface AtmosphereEffectsUpdateInput {
  readonly elapsedSec: number;
  readonly chargeProgress: number;
  readonly pulseIntensity?: number;
  readonly burstProgress?: number;
  readonly particleMultiplier: number;
  readonly pixelRatio: number;
  readonly parallaxX: number;
  readonly parallaxY: number;
}

export interface AtmosphereEffectsHandle {
  readonly group: THREE.Group;
  readonly maxParticles: number;
  getActiveParticleCount(): number;
  update(input: AtmosphereEffectsUpdateInput): void;
  dispose(): void;
}

const MAX_PARTICLES = 2500;
const SEAL_CENTER_Y = 1.38;
const SEAL_CENTER_Z = 0.58;

interface BeamQuadSpec {
  readonly topCenter: readonly [number, number, number];
  readonly bottomCenter: readonly [number, number, number];
  readonly topHalfWidth: number;
  readonly bottomHalfWidth: number;
  readonly rotY: number;
  readonly phase: number;
}

function buildMergedLightShaftGeometry(three: ThreeNamespace): THREE.BufferGeometry {
  const specs: readonly BeamQuadSpec[] = [
    // Three diagonal volumetric shafts streaming down from the Mihrab crown
    {
      topCenter: [-0.85, 4.35, -0.15],
      bottomCenter: [-2.05, -1.85, 1.35],
      topHalfWidth: 0.65,
      bottomHalfWidth: 1.55,
      rotY: 0.14,
      phase: 0.2,
    },
    {
      topCenter: [0.0, 4.55, -0.05],
      bottomCenter: [0.0, -1.82, 1.55],
      topHalfWidth: 0.85,
      bottomHalfWidth: 1.95,
      rotY: 0.0,
      phase: 1.4,
    },
    {
      topCenter: [0.85, 4.35, -0.15],
      bottomCenter: [2.05, -1.85, 1.35],
      topHalfWidth: 0.65,
      bottomHalfWidth: 1.55,
      rotY: -0.14,
      phase: 2.7,
    },
    // Two soft diagonal scatter shafts radiating behind the floating Holographic Seal
    {
      topCenter: [-0.35, 3.05, 0.22],
      bottomCenter: [-1.45, -1.35, 0.95],
      topHalfWidth: 0.72,
      bottomHalfWidth: 1.45,
      rotY: 0.28,
      phase: 3.9,
    },
    {
      topCenter: [0.35, 3.05, 0.22],
      bottomCenter: [1.45, -1.35, 0.95],
      topHalfWidth: 0.72,
      bottomHalfWidth: 1.45,
      rotY: -0.28,
      phase: 5.1,
    },
  ];

  const vertsPerQuad = 6;
  const totalVerts = specs.length * vertsPerQuad;
  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const phases = new Float32Array(totalVerts);

  let vOffset = 0;
  for (const b of specs) {
    const cosY = Math.cos(b.rotY);
    const sinY = Math.sin(b.rotY);

    const tl: readonly [number, number, number] = [
      b.topCenter[0] - b.topHalfWidth * cosY,
      b.topCenter[1],
      b.topCenter[2] + b.topHalfWidth * sinY,
    ];
    const tr: readonly [number, number, number] = [
      b.topCenter[0] + b.topHalfWidth * cosY,
      b.topCenter[1],
      b.topCenter[2] - b.topHalfWidth * sinY,
    ];
    const bl: readonly [number, number, number] = [
      b.bottomCenter[0] - b.bottomHalfWidth * cosY,
      b.bottomCenter[1],
      b.bottomCenter[2] + b.bottomHalfWidth * sinY,
    ];
    const br: readonly [number, number, number] = [
      b.bottomCenter[0] + b.bottomHalfWidth * cosY,
      b.bottomCenter[1],
      b.bottomCenter[2] - b.bottomHalfWidth * sinY,
    ];

    const quadVerts = [tl, tr, br, tl, br, bl] as const;
    const quadUvs = [
      [0, 1],
      [1, 1],
      [1, 0],
      [0, 1],
      [1, 0],
      [0, 0],
    ] as const;

    for (let k = 0; k < 6; k += 1) {
      const p = quadVerts[k]!;
      const uv = quadUvs[k]!;
      positions[vOffset * 3] = p[0];
      positions[vOffset * 3 + 1] = p[1];
      positions[vOffset * 3 + 2] = p[2];
      uvs[vOffset * 2] = uv[0];
      uvs[vOffset * 2 + 1] = uv[1];
      phases[vOffset] = b.phase;
      vOffset += 1;
    }
  }

  const geo = new three.BufferGeometry();
  geo.setAttribute('position', new three.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new three.BufferAttribute(uvs, 2));
  geo.setAttribute('aPhase', new three.BufferAttribute(phases, 1));
  return geo;
}

function buildMergedBrazierFlameGeometry(three: ThreeNamespace): THREE.BufferGeometry {
  // Four crossed flame quads (2 per brazier at x = -2.95 and +2.95, y = -0.68, z = 1.75)
  const specs = [
    { x: -2.95, y: -0.68, z: 1.75, rotY: 0.35, phase: 0.0 },
    { x: -2.95, y: -0.68, z: 1.75, rotY: 1.92, phase: 1.7 },
    { x: 2.95, y: -0.68, z: 1.75, rotY: -0.35, phase: 3.1 },
    { x: 2.95, y: -0.68, z: 1.75, rotY: 1.22, phase: 4.8 },
  ] as const;

  const w = 0.28;
  const h = 0.72;
  const totalVerts = specs.length * 6;
  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const phases = new Float32Array(totalVerts);

  let vOffset = 0;
  for (const f of specs) {
    const dx = Math.cos(f.rotY) * w;
    const dz = Math.sin(f.rotY) * w;
    const tl: readonly [number, number, number] = [f.x - dx, f.y + h, f.z - dz];
    const tr: readonly [number, number, number] = [f.x + dx, f.y + h, f.z + dz];
    const bl: readonly [number, number, number] = [f.x - dx, f.y, f.z - dz];
    const br: readonly [number, number, number] = [f.x + dx, f.y, f.z + dz];

    const quadVerts = [tl, tr, br, tl, br, bl] as const;
    const quadUvs = [
      [0, 1],
      [1, 1],
      [1, 0],
      [0, 1],
      [1, 0],
      [0, 0],
    ] as const;

    for (let k = 0; k < 6; k += 1) {
      const p = quadVerts[k]!;
      const uv = quadUvs[k]!;
      positions[vOffset * 3] = p[0];
      positions[vOffset * 3 + 1] = p[1];
      positions[vOffset * 3 + 2] = p[2];
      uvs[vOffset * 2] = uv[0];
      uvs[vOffset * 2 + 1] = uv[1];
      phases[vOffset] = f.phase;
      vOffset += 1;
    }
  }

  const geo = new three.BufferGeometry();
  geo.setAttribute('position', new three.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new three.BufferAttribute(uvs, 2));
  geo.setAttribute('aPhase', new three.BufferAttribute(phases, 1));
  return geo;
}

function buildParticleBufferGeometry(three: ThreeNamespace): THREE.BufferGeometry {
  const positions = new Float32Array(MAX_PARTICLES * 3);
  const seeds = new Float32Array(MAX_PARTICLES);
  const scales = new Float32Array(MAX_PARTICLES);
  const layers = new Float32Array(MAX_PARTICLES);

  for (let i = 0; i < MAX_PARTICLES; i += 1) {
    // Interleave 75% ambient gold dust + 25% brazier embers so setDrawRange preserves exact ratio.
    const isEmber = i % 4 === 3;
    const s1 = ((i * 0.6180339887) % 1 + 1) % 1;
    const s2 = ((i * 0.3819660113) % 1 + 1) % 1;
    const s3 = ((i * 0.7548776662) % 1 + 1) % 1;

    if (isEmber) {
      const side = i % 8 === 7 ? 1 : -1;
      positions[i * 3] = side * 2.95 + (s1 - 0.5) * 0.36;
      positions[i * 3 + 1] = -0.82;
      positions[i * 3 + 2] = 1.75 + (s2 - 0.5) * 0.36;
      layers[i] = 1;
      scales[i] = 2.0 + s3 * 2.2;
    } else {
      positions[i * 3] = (s1 - 0.5) * 9.8;
      positions[i * 3 + 1] = -1.6 + s2 * 6.4;
      positions[i * 3 + 2] = -0.6 + s3 * 4.8;
      layers[i] = 0;
      scales[i] = 1.4 + s2 * 2.4;
    }
    seeds[i] = s1 * 6.2831853 + s3 * 3.14159;
  }

  const geo = new three.BufferGeometry();
  geo.setAttribute('position', new three.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new three.BufferAttribute(seeds, 1));
  geo.setAttribute('aScale', new three.BufferAttribute(scales, 1));
  geo.setAttribute('aLayer', new three.BufferAttribute(layers, 1));
  geo.setDrawRange(0, MAX_PARTICLES);
  return geo;
}

function resolveParticleCount(multiplier: number): number {
  if (multiplier >= 0.9) return 2500;
  if (multiplier >= 0.5) return 1500;
  return 750;
}

/**
 * Builds custom GLSL volumetric Mihrab light shafts, an adaptive 2,500-particle gold dust
 * & brazier ember field (single draw call), and animated brazier flame wisps (<= 3 draw calls).
 */
export function createAtmosphereEffects(three: ThreeNamespace): AtmosphereEffectsHandle {
  const group = new three.Group();
  group.name = 'sadar-atmosphere-effects';

  let activeParticleCount = MAX_PARTICLES;

  // 1. Volumetric Portal Light Shafts (1 draw call)
  const shaftUniforms = {
    uTime: { value: 0 },
    uChargeProgress: { value: 0 },
    uPulse: { value: 0 },
    uBurstProgress: { value: 0 },
    uParallax: { value: new three.Vector2(0, 0) },
  };
  const shaftGeo = buildMergedLightShaftGeometry(three);
  const shaftMat = new three.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: three.AdditiveBlending,
    side: three.DoubleSide,
    uniforms: shaftUniforms,
    vertexShader: `
      attribute float aPhase;
      varying vec2 vUv;
      varying float vPhase;
      uniform float uTime;
      uniform vec2 uParallax;

      void main() {
        vUv = uv;
        vPhase = aPhase;
        vec3 pos = position;
        float lowerWeight = 1.0 - uv.y;
        pos.x += sin(uTime * 0.48 + aPhase) * lowerWeight * 0.12 - uParallax.x * lowerWeight * 0.25;
        pos.y += uParallax.y * lowerWeight * 0.08;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying float vPhase;
      uniform float uTime;
      uniform float uChargeProgress;
      uniform float uPulse;
      uniform float uBurstProgress;

      void main() {
        float lateral = pow(sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265), 2.4);
        float vertical = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.22, vUv.y);
        float shimmer = 0.78 + 0.22 * sin(vUv.y * 8.0 - uTime * 1.15 + vPhase);

        vec3 emeraldScatter = vec3(0.11, 0.345, 0.388);
        vec3 goldBeam = vec3(0.96, 0.84, 0.52);
        vec3 color = mix(emeraldScatter, goldBeam, 0.52 + 0.36 * vUv.y + uChargeProgress * 0.22 + uBurstProgress * 0.25);

        float alpha = lateral * vertical * shimmer * (0.14 + uChargeProgress * 0.16 + uPulse * 0.08 + uBurstProgress * 0.16);
        if (alpha < 0.002) discard;
        gl_FragColor = vec4(color, alpha);
      }
    `,
  });
  const shaftMesh = new three.Mesh(shaftGeo, shaftMat);
  shaftMesh.frustumCulled = false;
  group.add(shaftMesh);

  // 2. Adaptive 2,500-Particle Luminous Gold Dust & Brazier Ember System (1 draw call)
  const particleUniforms = {
    uTime: { value: 0 },
    uPixelRatio: { value: 1 },
    uChargeProgress: { value: 0 },
    uPulse: { value: 0 },
    uBurstProgress: { value: 0 },
    uParallax: { value: new three.Vector2(0, 0) },
  };
  const particleGeo = buildParticleBufferGeometry(three);
  const particleMat = new three.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: three.AdditiveBlending,
    uniforms: particleUniforms,
    vertexShader: `
      attribute float aSeed;
      attribute float aScale;
      attribute float aLayer;
      varying float vAlpha;
      varying float vLayer;
      varying float vTwinkle;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uChargeProgress;
      uniform float uPulse;
      uniform float uBurstProgress;
      uniform vec2 uParallax;

      void main() {
        vLayer = aLayer;
        vec3 pos = position;

        if (aLayer < 0.5) {
          // Layer A (75%): Slow helical floating gold dust inside the Mihrab portal
          float driftT = uTime * 0.35 + aSeed;
          pos.x += sin(driftT) * 0.38 + uParallax.x * 0.18;
          pos.y += mod(uTime * 0.12 + aSeed * 0.5, 6.4) - 3.2;
          if (pos.y < -1.6) pos.y += 6.4;
          pos.z += cos(driftT * 0.8) * 0.34;
          vAlpha = 0.42 + 0.34 * sin(uTime * 1.4 + aSeed * 2.0);
        } else {
          // Layer B (25%): Rising amber embers spiraling softly from foreground braziers
          float cycle = fract(uTime * 0.26 + aSeed * 0.15915);
          pos.y += cycle * 3.45;
          pos.x += sin(cycle * 9.0 + aSeed) * 0.24;
          pos.z += cos(cycle * 7.5 + aSeed) * 0.22;
          vAlpha = smoothstep(0.0, 0.14, cycle) * smoothstep(1.0, 0.22, cycle) * 0.85;
        }

        // Interactive magnetic vortex pull toward the "رُخسار" seal as charge climbs 0 -> 1
        if (uChargeProgress > 0.001 && uBurstProgress < 0.001) {
          vec3 sealTarget = vec3(0.0, ${SEAL_CENTER_Y.toFixed(2)}, ${SEAL_CENTER_Z.toFixed(2)});
          vec3 offset = pos - sealTarget;
          float swirlAngle = uChargeProgress * (3.4 + (1.0 - aLayer) * 1.8);
          float c = cos(swirlAngle);
          float s = sin(swirlAngle);
          vec2 spun = vec2(offset.x * c - offset.y * s, offset.x * s + offset.y * c);
          float radialTighten = mix(1.0, 0.36, clamp(uChargeProgress * 1.1, 0.0, 1.0));
          offset.xy = mix(offset.xy, spun * radialTighten, uChargeProgress * 0.78);
          offset.z *= mix(1.0, 0.32, uChargeProgress);
          pos = sealTarget + offset;
          vAlpha = mix(vAlpha, min(1.0, vAlpha + 0.38), uChargeProgress);
        }

        // Radial shockwave burst outward from seal center on unlock (uBurstProgress 0 -> 1)
        if (uBurstProgress > 0.001) {
          vec3 sealTarget = vec3(0.0, ${SEAL_CENTER_Y.toFixed(2)}, ${SEAL_CENTER_Z.toFixed(2)});
          vec3 offset = pos - sealTarget;
          float radialDist = length(offset);
          vec3 radialDir = radialDist > 0.01 ? offset / radialDist : normalize(vec3(sin(aSeed), cos(aSeed), 0.35));
          float proximity = exp(-radialDist * 0.32);
          float shockwave = smoothstep(0.0, 0.35, uBurstProgress) * (1.0 + 1.85 * proximity);
          pos += radialDir * shockwave * 3.4;
          pos.z += sin(uBurstProgress * 3.14159265) * 0.85 * proximity;
          vAlpha = clamp(vAlpha + (1.0 - smoothstep(0.35, 1.0, uBurstProgress)) * 0.48 * proximity, 0.0, 1.0);
        }

        vTwinkle = (0.65 + 0.35 * sin(uTime * 2.6 + aSeed * 3.0)) * (1.0 + uPulse * 0.55 + uBurstProgress * 0.45);
        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        // Smoothly cull particles once they pass close behind the flying camera lens to avoid mobile overdraw
        float nearFade = smoothstep(-0.45, -1.75, mvPosition.z);
        vAlpha *= nearFade;
        float distScale = clamp(12.0 / max(1.6, -mvPosition.z), 0.75, 2.0);
        float burstSparkle = smoothstep(0.0, 0.3, uBurstProgress) * (1.0 - uBurstProgress * 0.6) * 0.48;
        gl_PointSize = nearFade > 0.01
          ? aScale * uPixelRatio * distScale * (1.0 + uChargeProgress * 0.52 + uPulse * 0.28 + burstSparkle)
          : 0.0;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      varying float vLayer;
      varying float vTwinkle;
      uniform float uChargeProgress;
      uniform float uBurstProgress;

      void main() {
        vec2 coord = gl_PointCoord - vec2(0.5);
        float d = length(coord);
        if (d > 0.5) discard;

        float bokeh = smoothstep(0.5, 0.06, d);
        vec3 dustGold = vec3(0.96, 0.84, 0.52);
        vec3 sparkWhiteGold = vec3(1.0, 0.98, 0.88);
        vec3 emberAmber = vec3(1.0, 0.72, 0.28);
        vec3 baseCol = mix(dustGold, emberAmber, vLayer * (1.0 - uChargeProgress * 0.5));
        vec3 col = mix(baseCol, sparkWhiteGold, smoothstep(0.0, 0.35, uBurstProgress) * 0.68);

        float alpha = bokeh * vAlpha * vTwinkle * (0.72 + uChargeProgress * 0.28 + uBurstProgress * 0.22);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const particlePoints = new three.Points(particleGeo, particleMat);
  particlePoints.frustumCulled = false;
  group.add(particlePoints);

  // 3. Twin Brazier Flame Wisps (1 draw call)
  const flameUniforms = {
    uTime: { value: 0 },
    uChargeProgress: { value: 0 },
  };
  const flameGeo = buildMergedBrazierFlameGeometry(three);
  const flameMat = new three.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: three.AdditiveBlending,
    side: three.DoubleSide,
    uniforms: flameUniforms,
    vertexShader: `
      attribute float aPhase;
      varying vec2 vUv;
      varying float vPhase;
      uniform float uTime;

      void main() {
        vUv = uv;
        vPhase = aPhase;
        vec3 pos = position;
        float sway = sin(uTime * 5.2 + uv.y * 5.5 + aPhase) * uv.y * 0.065;
        pos.x += sway;
        pos.z += cos(uTime * 4.4 + uv.y * 4.0 + aPhase) * uv.y * 0.05;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying float vPhase;
      uniform float uTime;
      uniform float uChargeProgress;

      void main() {
        float xDist = abs(vUv.x - 0.5) * 2.0;
        float taper = mix(0.95, 0.12, pow(vUv.y, 0.85));
        float shape = smoothstep(taper, 0.0, xDist) * smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
        float flicker = 0.82 + 0.18 * sin(uTime * 7.5 + vUv.y * 9.0 + vPhase);

        vec3 core = vec3(1.0, 0.95, 0.76);
        vec3 outer = vec3(0.96, 0.62, 0.18);
        vec3 col = mix(outer, core, (1.0 - vUv.y) * (1.0 - xDist));

        float alpha = shape * flicker * (0.76 + uChargeProgress * 0.22);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const flameMesh = new three.Mesh(flameGeo, flameMat);
  flameMesh.frustumCulled = false;
  group.add(flameMesh);

  function update(input: AtmosphereEffectsUpdateInput): void {
    const nextCount = resolveParticleCount(input.particleMultiplier);
    if (nextCount !== activeParticleCount) {
      activeParticleCount = nextCount;
      particleGeo.setDrawRange(0, activeParticleCount);
    }

    const pulse = input.pulseIntensity ?? 0;
    const burst = input.burstProgress ?? 0;
    shaftUniforms.uTime.value = input.elapsedSec;
    shaftUniforms.uChargeProgress.value = input.chargeProgress;
    shaftUniforms.uPulse.value = pulse;
    shaftUniforms.uBurstProgress.value = burst;
    shaftUniforms.uParallax.value.set(input.parallaxX, input.parallaxY);

    particleUniforms.uTime.value = input.elapsedSec;
    particleUniforms.uPixelRatio.value = input.pixelRatio;
    particleUniforms.uChargeProgress.value = input.chargeProgress;
    particleUniforms.uPulse.value = pulse;
    particleUniforms.uBurstProgress.value = burst;
    particleUniforms.uParallax.value.set(input.parallaxX, input.parallaxY);

    flameUniforms.uTime.value = input.elapsedSec;
    flameUniforms.uChargeProgress.value = input.chargeProgress;
  }

  function dispose(): void {
    shaftGeo.dispose();
    shaftMat.dispose();
    particleGeo.dispose();
    particleMat.dispose();
    flameGeo.dispose();
    flameMat.dispose();
  }

  return {
    group,
    maxParticles: MAX_PARTICLES,
    getActiveParticleCount: () => activeParticleCount,
    update,
    dispose,
  };
}
