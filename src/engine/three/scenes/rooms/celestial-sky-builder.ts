import type * as THREE from 'three';
import {
  celestialCoordsToDirection,
  SHARED_MOON_SKY_CONFIG,
  STAR_23_JAN_2006_CATALOG,
  UNIQUE_RUKHSAR_STAR_SPEC,
} from '@core/contracts/stargazing-room';
import type { ThreeNamespace } from '../../loader';

export interface CelestialSkyOptions {
  readonly radius: number;
  readonly skyHex?: number;
  readonly moonAngularScale?: number;
  readonly includeStarCatalog?: boolean;
  readonly includeUniqueStar?: boolean;
  readonly includeMeteors?: boolean;
  readonly includeInscription?: boolean;
}

export interface CelestialSkyHandle {
  readonly group: THREE.Group;
  readonly moonWorldDir: THREE.Vector3;
  readonly skyMesh: THREE.Mesh;
  setStenciledMaterials(matsOut: THREE.Material[]): void;
  setRenderOrder(skyOrder: number, starOrder: number): void;
  getMoonDirection(out: THREE.Vector3): THREE.Vector3;
  getUniqueStarDirection(out: THREE.Vector3): THREE.Vector3;
  setUniqueStarDescentProgress(progress01: number): void;
  setInscriptionOpacity(opacity01: number): void;
  update(elapsedSec: number, cameraWorldPos: THREE.Vector3, descentProgress01?: number): void;
  dispose(): void;
}

function hash2d(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function createLunarTextures(three: ThreeNamespace): {
  readonly albedoTex: THREE.DataTexture;
  readonly bumpTex: THREE.DataTexture;
} {
  const size = 256;
  const albedoData = new Uint8Array(size * size * 4);
  const bumpData = new Uint8Array(size * size * 4);

  const craters: Array<{ readonly u: number; readonly v: number; readonly r: number; readonly depth: number }> = [];
  for (let i = 0; i < 42; i += 1) {
    craters.push({
      u: hash2d(i + 1.3, 7.1),
      v: 0.14 + hash2d(i + 3.9, 13.7) * 0.72,
      r: 0.018 + hash2d(i + 8.2, 2.5) * 0.068,
      depth: 0.35 + hash2d(i + 5.4, 19.3) * 0.65,
    });
  }

  for (let py = 0; py < size; py += 1) {
    const v = py / (size - 1);
    for (let px = 0; px < size; px += 1) {
      const u = px / (size - 1);
      // Basaltic Maria plains vs bright highland regolith
      const f1 = Math.sin(u * Math.PI * 4.0 + 0.6) * Math.cos(v * Math.PI * 3.0 - 0.3);
      const f2 = Math.sin(u * Math.PI * 9.0 + v * 5.0) * 0.5;
      const noise = hash2d(px * 0.31, py * 0.37) * 0.28 + hash2d(px * 0.13, py * 0.17) * 0.42;
      const mariaMask = Math.max(0, Math.min(1, 0.56 + f1 * 0.24 + f2 * 0.12 + (noise - 0.35) * 0.35));

      let craterBowl = 0;
      let craterRim = 0;
      for (const c of craters) {
        let du = Math.abs(u - c.u);
        if (du > 0.5) du = 1 - du;
        const dv = v - c.v;
        const dist = Math.hypot(du, dv) / c.r;
        if (dist < 1.32) {
          if (dist < 0.86) {
            craterBowl += (1 - dist / 0.86) * c.depth * 0.42;
          } else {
            const rimProfile = 1 - Math.abs(dist - 1.0) / 0.32;
            craterRim += Math.max(0, rimProfile) * c.depth * 0.34;
          }
        }
      }

      const albedo = Math.max(0.32, Math.min(1.0, 0.52 + mariaMask * 0.40 - craterBowl * 0.35 + craterRim * 0.28));
      const bump = Math.max(0.0, Math.min(1.0, 0.55 - craterBowl * 0.65 + craterRim * 0.52 + (noise - 0.35) * 0.16));

      const idx = (py * size + px) * 4;
      const lum = Math.round(albedo * 255);
      albedoData[idx] = Math.min(255, Math.round(lum * 0.96));
      albedoData[idx + 1] = Math.min(255, Math.round(lum * 0.98));
      albedoData[idx + 2] = Math.min(255, lum);
      albedoData[idx + 3] = 255;

      const bVal = Math.round(bump * 255);
      bumpData[idx] = bVal;
      bumpData[idx + 1] = bVal;
      bumpData[idx + 2] = bVal;
      bumpData[idx + 3] = 255;
    }
  }

  const albedoTex = new three.DataTexture(albedoData, size, size, three.RGBAFormat);
  albedoTex.colorSpace = three.SRGBColorSpace;
  albedoTex.wrapS = three.RepeatWrapping;
  albedoTex.wrapT = three.ClampToEdgeWrapping;
  albedoTex.minFilter = three.LinearMipmapLinearFilter;
  albedoTex.magFilter = three.LinearFilter;
  albedoTex.generateMipmaps = true;
  albedoTex.needsUpdate = true;

  const bumpTex = new three.DataTexture(bumpData, size, size, three.RGBAFormat);
  bumpTex.wrapS = three.RepeatWrapping;
  bumpTex.wrapT = three.ClampToEdgeWrapping;
  bumpTex.minFilter = three.LinearMipmapLinearFilter;
  bumpTex.magFilter = three.LinearFilter;
  bumpTex.generateMipmaps = true;
  bumpTex.needsUpdate = true;

  return { albedoTex, bumpTex };
}

function createRadialGlowTexture(three: ThreeNamespace, innerRgba: string, midRgba: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(128, 128, 6, 128, 128, 126);
  grad.addColorStop(0.0, innerRgba);
  grad.addColorStop(0.28, midRgba);
  grad.addColorStop(0.65, 'rgba(180, 212, 255, 0.08)');
  grad.addColorStop(1.0, 'rgba(180, 212, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new three.CanvasTexture(canvas);
  tex.colorSpace = three.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function resolveValidCanvasUrduFontFamily(): string {
  if (typeof document !== 'undefined' && document.fonts) {
    for (const face of document.fonts) {
      if (
        face.status === 'loaded' &&
        (face.family.toLowerCase().includes('nastaliq') ||
          face.family.toLowerCase().includes('jameel'))
      ) {
        return `"Jameel Noori Nastaleeq", ${face.family}, "Noto Nastaliq Urdu", serif`;
      }
    }
  }
  return '"Jameel Noori Nastaleeq", "Noto Nastaliq Urdu", serif';
}

function paintUrduSkyInscriptionCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 2048;
  canvas.height = 820;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Faint celestial golden nebula whisper behind calligraphy (zero rectangular box or murky haze)
  ctx.save();
  ctx.translate(canvas.width * 0.5, canvas.height * 0.5);
  ctx.scale(2.15, 1.0);
  const aura = ctx.createRadialGradient(0, 0, 8, 0, 0, canvas.height * 0.40);
  aura.addColorStop(0.0, 'rgba(255, 222, 138, 0.14)');
  aura.addColorStop(0.5, 'rgba(255, 200, 108, 0.04)');
  aura.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, canvas.height * 0.40, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'rtl';

  const fontStack = resolveValidCanvasUrduFontFamily();

  const drawCalligraphicLine = (text: string, y: number, fontSizePx: number, colorHex: string) => {
    ctx.font = `600 ${fontSizePx}px ${fontStack}`;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 7;
    ctx.strokeStyle = 'rgba(2, 5, 14, 0.90)';
    ctx.shadowColor = 'rgba(255, 212, 112, 0.88)';
    ctx.shadowBlur = 16;
    ctx.strokeText(text, canvas.width * 0.5, y);
    ctx.fillStyle = colorHex;
    ctx.fillText(text, canvas.width * 0.5, y);
  };

  drawCalligraphicLine('آج کی رات تھی ۲۳ جنوری ۲۰۰۶ کی رات', canvas.height * 0.28, 72, '#fff8dc');
  drawCalligraphicLine('جب آسمان سے سب سے خوبصورت ستارہ زمین پر اترا', canvas.height * 0.72, 64, '#ffe194');

  ctx.shadowBlur = 10;
  ctx.fillStyle = '#ffd66b';
  ctx.font = '700 32px serif';
  ctx.fillText('✦', canvas.width * 0.5, canvas.height * 0.50);
}

/**
 * Shared nocturnal celestial sky dome, 3D cratered Moon (same-side aligned with EXTERIOR_ESTATE),
 * 23 Jan 2006 Orion + Sirius constellations, continuous meteor shower, Unique Radiant Star
 * ("Sitara-e-Rukhsar"), and glowing golden Urdu sky calligraphy beside the Moon.
 */
export function createCelestialSkyBundle(
  three: ThreeNamespace,
  options: CelestialSkyOptions
): CelestialSkyHandle {
  const group = new three.Group();
  group.name = 'celestial-night-sky-bundle';

  const radius = options.radius;
  const skyColor = new three.Color(options.skyHex ?? SHARED_MOON_SKY_CONFIG.skyDomeHex);
  const horizonColor = new three.Color(
    options.skyHex === SHARED_MOON_SKY_CONFIG.skyDomeHex ? 0x040712 : 0x060b1c
  );

  // 1. Deep Starry Night Sky Dome Shader (zero extra draw calls for 900+ twinkling stars)
  const skyUniforms = {
    uTime: { value: 0 },
    uZenithCol: { value: skyColor },
    uHorizonCol: { value: horizonColor },
  };
  const skyGeo = new three.SphereGeometry(radius, 32, 22);
  const skyMat = new three.ShaderMaterial({
    side: three.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDir;
      uniform float uTime;
      uniform vec3 uZenithCol;
      uniform vec3 uHorizonCol;

      float starHash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      void main() {
        float h = clamp(vDir.y, -0.15, 1.0);
        vec3 col = mix(uHorizonCol, uZenithCol, smoothstep(-0.04, 0.56, h));

        // Subtle Milky Way midnight band
        float mwBand = exp(-pow((vDir.x * 0.68 - vDir.y * 0.55 + vDir.z * 0.32), 2.0) * 16.0);
        col += vec3(0.035, 0.052, 0.115) * mwBand * smoothstep(0.02, 0.25, h);

        // Dual-octave crisp procedural twinkling starfield (only above ground horizon)
        if (vDir.y > -0.02) {
          vec3 gridA = floor(vDir * 140.0);
          vec3 gridB = floor(vDir * 240.0);
          float hA = starHash(gridA);
          float hB = starHash(gridB);

          if (hA > 0.980) {
            vec3 cellCenter = normalize(gridA + 0.5);
            float d = length(vDir - cellCenter) * 140.0;
            float twinkle = 0.68 + 0.32 * sin(uTime * (2.2 + fract(hA * 41.0) * 3.4) + hA * 62.8);
            float dotGlow = smoothstep(0.46, 0.05, d) * twinkle;
            vec3 tint = mix(vec3(0.86, 0.92, 1.0), vec3(1.0, 0.92, 0.74), fract(hA * 93.0));
            col += tint * dotGlow * 1.45;
          }
          if (hB > 0.984) {
            vec3 cellCenterB = normalize(gridB + 0.5);
            float dB = length(vDir - cellCenterB) * 240.0;
            float twinkleB = 0.62 + 0.38 * cos(uTime * 3.1 + hB * 90.0);
            col += vec3(0.90, 0.95, 1.0) * smoothstep(0.40, 0.04, dB) * twinkleB * 0.95;
          }
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new three.Mesh(skyGeo, skyMat);
  skyMesh.name = 'celestial-night-sky-dome';
  skyMesh.renderOrder = -2;
  group.add(skyMesh);

  // 2. Realistic Textured Cratered 3D Moon + Soft Lunar Atmospheric Halo (same-side aligned!)
  const moonDirArr = celestialCoordsToDirection(
    SHARED_MOON_SKY_CONFIG.azimuthRad,
    SHARED_MOON_SKY_CONFIG.elevationRad
  );
  const moonWorldDir = new three.Vector3(moonDirArr[0], moonDirArr[1], moonDirArr[2]).normalize();
  const moonDist = radius * 0.88;
  const moonAngularScale = options.moonAngularScale ?? 1.0;
  const moonRadius = radius * 0.052 * moonAngularScale;

  const { albedoTex: moonAlbedoTex, bumpTex: moonBumpTex } = createLunarTextures(three);
  const moonGeo = new three.SphereGeometry(moonRadius, 36, 26);
  const moonMat = new three.MeshStandardMaterial({
    map: moonAlbedoTex,
    bumpMap: moonBumpTex,
    bumpScale: 0.38,
    color: new three.Color(SHARED_MOON_SKY_CONFIG.moonTintHex),
    emissive: new three.Color(0xdbe8ff),
    emissiveMap: moonAlbedoTex,
    emissiveIntensity: 0.96,
    roughness: 0.92,
    metalness: 0.0,
    fog: false,
  });
  const moonMesh = new three.Mesh(moonGeo, moonMat);
  moonMesh.name = 'celestial-cratered-moon';
  moonMesh.position.copy(moonWorldDir).multiplyScalar(moonDist);
  moonMesh.rotation.y = 0.45;
  moonMesh.renderOrder = -1;
  group.add(moonMesh);

  const haloTex = createRadialGlowTexture(
    three,
    'rgba(225, 240, 255, 0.45)',
    'rgba(182, 214, 255, 0.16)'
  );
  const moonHaloMat = new three.SpriteMaterial({
    map: haloTex ?? undefined,
    color: 0xdbe9ff,
    transparent: true,
    opacity: 0.72,
    blending: three.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const moonHaloSprite = new three.Sprite(moonHaloMat);
  moonHaloSprite.position.copy(moonWorldDir).multiplyScalar(moonDist + moonRadius * 0.25);
  moonHaloSprite.scale.setScalar(moonRadius * 4.9);
  moonHaloSprite.renderOrder = -1;
  group.add(moonHaloSprite);

  // 3. Named 23 January 2006 Constellation Stars (Orion + Sirius) + Subtle Guide Lines
  const disposables: Array<() => void> = [];
  if (options.includeStarCatalog) {
    const starPositions = new Float32Array(STAR_23_JAN_2006_CATALOG.length * 3);
    const starColors = new Float32Array(STAR_23_JAN_2006_CATALOG.length * 3);
    const starSizes = new Float32Array(STAR_23_JAN_2006_CATALOG.length);
    const dirLookup = new Map<string, THREE.Vector3>();
    const starCatalogDist = radius * 0.85;

    STAR_23_JAN_2006_CATALOG.forEach((star, i) => {
      const [dx, dy, dz] = celestialCoordsToDirection(star.azimuthRad, star.elevationRad);
      const pos = new three.Vector3(dx * starCatalogDist, dy * starCatalogDist, dz * starCatalogDist);
      dirLookup.set(star.id, pos);
      starPositions[i * 3] = pos.x;
      starPositions[i * 3 + 1] = pos.y;
      starPositions[i * 3 + 2] = pos.z;

      const c = new three.Color(star.colorHex);
      starColors[i * 3] = c.r;
      starColors[i * 3 + 1] = c.g;
      starColors[i * 3 + 2] = c.b;
      starSizes[i] = star.id === 'sirius' ? 36.0 : star.magnitude < 0.6 ? 30.0 : 22.0;
    });

    const catGeo = new three.BufferGeometry();
    catGeo.setAttribute('position', new three.BufferAttribute(starPositions, 3));
    catGeo.setAttribute('aColor', new three.BufferAttribute(starColors, 3));
    catGeo.setAttribute('aSize', new three.BufferAttribute(starSizes, 1));

    const catUniforms = { uTime: { value: 0 } };
    const catMat = new three.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: three.AdditiveBlending,
      fog: false,
      uniforms: catUniforms,
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        varying vec3 vColor;
        varying float vPulse;
        uniform float uTime;
        void main() {
          vColor = aColor;
          vPulse = 0.82 + 0.18 * sin(uTime * 2.8 + position.x * 0.4 + position.y * 0.5);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (60.0 / max(10.0, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vPulse;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float r = length(p) * 2.0;
          float core = exp(-r * r * 14.0);
          float crossRay = exp(-abs(p.x) * 22.0) * exp(-abs(p.y) * 5.0)
                         + exp(-abs(p.y) * 22.0) * exp(-abs(p.x) * 5.0);
          float alpha = clamp((core + crossRay * 0.38) * vPulse, 0.0, 1.0);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(vColor * (1.2 + core * 0.6), alpha);
        }
      `,
    });
    const catalogPoints = new three.Points(catGeo, catMat);
    catalogPoints.name = 'stars-23-jan-2006-catalog';
    catalogPoints.renderOrder = -1;
    group.add(catalogPoints);

    // Subtle Orion figure constellation lines
    const linePairs: Array<readonly [string, string]> = [
      ['betelgeuse', 'bellatrix'],
      ['betelgeuse', 'alnitak'],
      ['bellatrix', 'mintaka'],
      ['alnitak', 'alnilam'],
      ['alnilam', 'mintaka'],
      ['alnitak', 'saiph'],
      ['mintaka', 'rigel'],
      ['saiph', 'rigel'],
    ];
    const lineVerts: number[] = [];
    for (const [aId, bId] of linePairs) {
      const a = dirLookup.get(aId);
      const b = dirLookup.get(bId);
      if (a && b) {
        lineVerts.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
    }
    const lineGeo = new three.BufferGeometry();
    lineGeo.setAttribute('position', new three.Float32BufferAttribute(lineVerts, 3));
    const lineMat = new three.LineBasicMaterial({
      color: 0x7aa7eb,
      transparent: true,
      opacity: 0.20,
      fog: false,
    });
    const constellationLines = new three.LineSegments(lineGeo, lineMat);
    constellationLines.name = 'orion-constellation-lines';
    constellationLines.renderOrder = -1;
    group.add(constellationLines);

    disposables.push(() => {
      catGeo.dispose();
      catMat.dispose();
      lineGeo.dispose();
      lineMat.dispose();
    });
  }

  // 4. Heavy Realistic Meteor Shower Streaks (`5-9` concurrent shooting stars in 1 single GPU draw call)
  let meteorUniforms: { uTime: { value: number } } | null = null;
  if (options.includeMeteors) {
    const meteorCount = 18;
    const positions = new Float32Array(meteorCount * 4 * 3);
    const uvs = new Float32Array(meteorCount * 4 * 2);
    // aMeta: x = phase offset, y = speed scale, z = cycle period, w = tint (0=ivory-blue, 1=warm-gold bolide)
    const metas = new Float32Array(meteorCount * 4 * 4);
    const indices: number[] = [];
    const streakDist = radius * 0.80;

    for (let m = 0; m < meteorCount; m += 1) {
      const h1 = hash2d(m * 3.7 + 1.1, 17.3);
      const h2 = hash2d(m * 5.3 + 2.9, 29.1);
      const h3 = hash2d(m * 7.1 + 4.3, 41.7);
      const isBolide = m % 5 === 0 ? 1.0 : 0.0;
      const isMicro = m % 3 === 1 && !isBolide;
      const az0 = -0.68 + h1 * 1.44;
      const el0 = 0.28 + h2 * 0.42;
      const [dx, dy, dz] = celestialCoordsToDirection(az0, el0);
      const start = new three.Vector3(dx, dy, dz).multiplyScalar(streakDist);
      const travelLen = isBolide ? 15.5 : isMicro ? 7.2 : 11.4;
      const dirJitter = (h3 - 0.5) * 0.24;
      const travelDir = new three.Vector3(0.95 + dirJitter, -0.76 - dirJitter * 0.35, 0.14).normalize();
      const travel = travelDir.clone().multiplyScalar(travelLen);
      const halfWidth = isBolide ? 0.23 : isMicro ? 0.11 : 0.16;
      const side = new three.Vector3().crossVectors(start, travel).normalize().multiplyScalar(halfWidth);
      const head = start;
      const tail = start.clone().sub(travel);

      const verts = [
        head.clone().sub(side),
        head.clone().add(side),
        tail.clone().add(side),
        tail.clone().sub(side),
      ];
      const uvArr = [
        [1, 0],
        [1, 1],
        [0, 1],
        [0, 0],
      ];
      const cyclePeriod = isBolide ? 4.4 : 2.35 + h2 * 0.95;
      const phaseOffset = m * 0.58 + h3 * 0.45;
      const speedScale = isBolide ? 0.34 : isMicro ? 0.72 : 0.52;
      for (let v = 0; v < 4; v += 1) {
        const vi = m * 4 + v;
        positions[vi * 3] = verts[v]!.x;
        positions[vi * 3 + 1] = verts[v]!.y;
        positions[vi * 3 + 2] = verts[v]!.z;
        uvs[vi * 2] = uvArr[v]![0]!;
        uvs[vi * 2 + 1] = uvArr[v]![1]!;
        metas[vi * 4] = phaseOffset;
        metas[vi * 4 + 1] = speedScale;
        metas[vi * 4 + 2] = cyclePeriod;
        metas[vi * 4 + 3] = isBolide;
      }
      const b = m * 4;
      indices.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }

    const meteorGeo = new three.BufferGeometry();
    meteorGeo.setAttribute('position', new three.BufferAttribute(positions, 3));
    meteorGeo.setAttribute('uv', new three.BufferAttribute(uvs, 2));
    meteorGeo.setAttribute('aMeta', new three.BufferAttribute(metas, 4));
    meteorGeo.setIndex(indices);

    meteorUniforms = { uTime: { value: 0 } };
    const meteorMat = new three.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: three.DoubleSide,
      blending: three.AdditiveBlending,
      fog: false,
      uniforms: meteorUniforms,
      vertexShader: `
        attribute vec4 aMeta;
        varying vec2 vUv;
        varying float vLife;
        varying float vBolide;
        uniform float uTime;
        void main() {
          vUv = uv;
          vBolide = aMeta.w;
          float period = aMeta.z;
          float cycle = mod(uTime * aMeta.y + aMeta.x, period);
          float activeWin = 1.25;
          float lifePulse = smoothstep(0.0, 0.14, cycle) * (1.0 - smoothstep(0.55, activeWin, cycle));
          vLife = lifePulse;
          vec3 slide = vec3(0.95, -0.76, 0.14) * (cycle * (18.5 + aMeta.y * 8.0));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position + slide, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        varying float vLife;
        varying float vBolide;
        void main() {
          float along = pow(clamp(vUv.x, 0.0, 1.0), 2.8);
          float headFlare = exp(-pow(1.0 - vUv.x, 2.0) * 42.0) * exp(-abs(vUv.y - 0.5) * 7.5);
          float sparkle = 0.85 + 0.15 * sin(vUv.x * 48.0);
          float across = 1.0 - smoothstep(0.0, 0.48, abs(vUv.y - 0.5));
          float alpha = clamp((along * across * sparkle + headFlare * 0.9) * vLife, 0.0, 1.0);
          if (alpha < 0.01) discard;
          vec3 cooling = mix(vec3(0.68, 0.84, 1.0), vec3(0.92, 0.97, 1.0), vUv.x);
          vec3 goldBolide = mix(vec3(0.98, 0.72, 0.44), vec3(1.0, 0.95, 0.78), vUv.x);
          vec3 col = mix(cooling, goldBolide, vBolide);
          gl_FragColor = vec4(col * (1.35 + headFlare * 0.9), alpha);
        }
      `,
    });
    const meteorMesh = new three.Mesh(meteorGeo, meteorMat);
    meteorMesh.name = 'continuous-meteor-shower';
    meteorMesh.renderOrder = -1;
    group.add(meteorMesh);

    disposables.push(() => {
      meteorGeo.dispose();
      meteorMat.dispose();
    });
  }

  // 5. Unique Radiant Star ("Sitara-e-Rukhsar") + Golden Stardust Descent Trail
  const uniqueDist = radius * 0.83;
  const [ux0, uy0, uz0] = celestialCoordsToDirection(
    UNIQUE_RUKHSAR_STAR_SPEC.azimuthRad,
    UNIQUE_RUKHSAR_STAR_SPEC.elevationRad
  );
  const currentUniqueDir = new three.Vector3(ux0, uy0, uz0).normalize();
  let descentProgress01 = 0;

  let uniqueStarMesh: THREE.Mesh | null = null;
  let uniqueStarUniforms: { uTime: { value: number }; uDescent: { value: number } } | null = null;
  let trailPoints: THREE.Points | null = null;
  let trailGeo: THREE.BufferGeometry | null = null;

  if (options.includeUniqueStar) {
    uniqueStarUniforms = {
      uTime: { value: 0 },
      uDescent: { value: 0 },
    };
    const starQuadGeo = new three.PlaneGeometry(4.4, 4.4);
    const starQuadMat = new three.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: three.AdditiveBlending,
      fog: false,
      uniforms: uniqueStarUniforms,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        uniform float uTime;
        uniform float uDescent;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          float pulse = 0.86 + 0.14 * sin(uTime * 3.6);
          float core = exp(-r * r * 72.0);
          float halo = exp(-r * r * 11.0) * 0.28;
          float rays = exp(-abs(p.x) * 34.0) * exp(-abs(p.y) * 4.5)
                     + exp(-abs(p.y) * 34.0) * exp(-abs(p.x) * 4.5);
          float diag = (exp(-abs(p.x + p.y) * 24.0) + exp(-abs(p.x - p.y) * 24.0)) * 0.22 * exp(-r * 3.0);
          float fadeOut = 1.0 - smoothstep(0.84, 1.0, uDescent);
          float alpha = clamp((core + halo + rays * 0.72 + diag) * pulse * fadeOut, 0.0, 1.0);
          if (alpha < 0.008) discard;
          vec3 outerRose = vec3(1.0, 0.68, 0.78);
          vec3 innerGold = vec3(1.0, 0.91, 0.62);
          vec3 col = mix(outerRose, innerGold, clamp(core * 1.4 + rays * 0.5, 0.0, 1.0));
          gl_FragColor = vec4(col * 1.55, alpha);
        }
      `,
    });
    uniqueStarMesh = new three.Mesh(starQuadGeo, starQuadMat);
    uniqueStarMesh.name = 'sitara-e-rukhsar-unique-star';
    uniqueStarMesh.position.copy(currentUniqueDir).multiplyScalar(uniqueDist);
    uniqueStarMesh.renderOrder = -1;
    group.add(uniqueStarMesh);

    // Stardust descent ribbon (60 particles in 1 draw call)
    const trailCount = 60;
    const tPos = new Float32Array(trailCount * 3);
    const tAlpha = new Float32Array(trailCount);
    for (let i = 0; i < trailCount; i += 1) {
      tAlpha[i] = 1 - i / trailCount;
    }
    trailGeo = new three.BufferGeometry();
    trailGeo.setAttribute('position', new three.BufferAttribute(tPos, 3));
    trailGeo.setAttribute('aFade', new three.BufferAttribute(tAlpha, 1));
    const trailMat = new three.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: three.AdditiveBlending,
      fog: false,
      uniforms: uniqueStarUniforms,
      vertexShader: `
        attribute float aFade;
        varying float vFade;
        uniform float uDescent;
        void main() {
          vFade = aFade * smoothstep(0.01, 0.12, uDescent) * (1.0 - smoothstep(0.86, 1.0, uDescent));
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = (22.0 * aFade + 6.0) * (50.0 / max(10.0, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying float vFade;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float a = exp(-r * r * 5.0) * vFade;
          if (a < 0.01) discard;
          gl_FragColor = vec4(1.0, 0.86, 0.56, a);
        }
      `,
    });
    trailPoints = new three.Points(trailGeo, trailMat);
    trailPoints.name = 'sitara-e-rukhsar-stardust-trail';
    trailPoints.visible = false;
    trailPoints.renderOrder = -1;
    group.add(trailPoints);

    disposables.push(() => {
      starQuadGeo.dispose();
      starQuadMat.dispose();
      trailGeo?.dispose();
      trailMat.dispose();
    });
  }

  // 6. Glowing Golden Urdu Calligraphic Sky Message Right Beside the Moon
  let inscriptionSprite: THREE.Sprite | null = null;
  let inscriptionMat: THREE.SpriteMaterial | null = null;
  let inscriptionOpacity = 0;

  if (options.includeInscription) {
    const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    const tex = canvas ? new three.CanvasTexture(canvas) : null;
    if (canvas && tex) {
      paintUrduSkyInscriptionCanvas(canvas);
      tex.colorSpace = three.SRGBColorSpace;
      tex.needsUpdate = true;
      if (typeof document !== 'undefined' && document.fonts?.ready) {
        void document.fonts.ready.then(() => {
          paintUrduSkyInscriptionCanvas(canvas);
          tex.needsUpdate = true;
        });
      }
      inscriptionMat = new three.SpriteMaterial({
        map: tex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        fog: false,
      });
      inscriptionSprite = new three.Sprite(inscriptionMat);
      inscriptionSprite.name = 'stargazing-sky-urdu-inscription';
      const msgAz =
        SHARED_MOON_SKY_CONFIG.azimuthRad + SHARED_MOON_SKY_CONFIG.inscriptionOffsetAzimuthRad;
      const msgEl =
        SHARED_MOON_SKY_CONFIG.elevationRad + SHARED_MOON_SKY_CONFIG.inscriptionOffsetElevationRad;
      const [ix, iy, iz] = celestialCoordsToDirection(msgAz, msgEl);
      const msgDist = radius * 0.56;
      inscriptionSprite.position.set(ix * msgDist, iy * msgDist, iz * msgDist);
      inscriptionSprite.scale.set(22.5, 9.0, 1);
      inscriptionSprite.visible = false;
      inscriptionSprite.renderOrder = 2;
      group.add(inscriptionSprite);

      disposables.push(() => {
        tex.dispose();
        inscriptionMat?.dispose();
      });
    }
  }

  function updateUniqueStarTransform(): void {
    const t = descentProgress01;
    const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const az = UNIQUE_RUKHSAR_STAR_SPEC.azimuthRad + Math.sin(eased * Math.PI) * 0.04;
    const el = UNIQUE_RUKHSAR_STAR_SPEC.elevationRad * (1 - eased * 1.12) - eased * 0.04;
    const [dx, dy, dz] = celestialCoordsToDirection(az, el);
    currentUniqueDir.set(dx, dy, dz).normalize();

    if (uniqueStarMesh) {
      uniqueStarMesh.position.copy(currentUniqueDir).multiplyScalar(uniqueDist);
      uniqueStarMesh.visible = t < 0.99;
    }
    if (trailPoints && trailGeo) {
      trailPoints.visible = t > 0.01 && t < 0.995;
      if (trailPoints.visible) {
        const attr = trailGeo.getAttribute('position') as THREE.BufferAttribute;
        const count = attr.count;
        for (let i = 0; i < count; i += 1) {
          const backT = Math.max(0, t - (i / count) * 0.22);
          const backEased =
            backT < 0.5 ? 2 * backT * backT : 1 - Math.pow(-2 * backT + 2, 2) / 2;
          const bAz = UNIQUE_RUKHSAR_STAR_SPEC.azimuthRad + Math.sin(backEased * Math.PI) * 0.04;
          const bEl = UNIQUE_RUKHSAR_STAR_SPEC.elevationRad * (1 - backEased * 1.12) - backEased * 0.04;
          const [bx, by, bz] = celestialCoordsToDirection(bAz, bEl);
          const jitter = Math.sin(i * 3.7) * 0.14;
          attr.setXYZ(i, bx * uniqueDist + jitter, by * uniqueDist, bz * uniqueDist);
        }
        attr.needsUpdate = true;
      }
    }
  }

  function setUniqueStarDescentProgress(progress01: number): void {
    descentProgress01 = Math.max(0, Math.min(1, progress01));
    if (uniqueStarUniforms) {
      uniqueStarUniforms.uDescent.value = descentProgress01;
    }
    updateUniqueStarTransform();
  }

  function setInscriptionOpacity(opacity01: number): void {
    inscriptionOpacity = Math.max(0, Math.min(1, opacity01));
    if (inscriptionMat && inscriptionSprite) {
      inscriptionMat.opacity = inscriptionOpacity;
      inscriptionSprite.visible = inscriptionOpacity > 0.01;
    }
  }

  const stenciledExtras: THREE.Material[] = [skyMat, moonMat, moonHaloMat];

  return {
    group,
    moonWorldDir,
    skyMesh,
    setStenciledMaterials(matsOut: THREE.Material[]): void {
      for (const m of stenciledExtras) {
        matsOut.push(m);
      }
    },
    setRenderOrder(skyOrder: number, starOrder: number): void {
      skyMesh.renderOrder = skyOrder;
      moonMesh.renderOrder = starOrder;
      moonHaloSprite.renderOrder = starOrder;
    },
    getMoonDirection(out: THREE.Vector3): THREE.Vector3 {
      return out.copy(moonWorldDir);
    },
    getUniqueStarDirection(out: THREE.Vector3): THREE.Vector3 {
      return out.copy(currentUniqueDir);
    },
    setUniqueStarDescentProgress,
    setInscriptionOpacity,
    update(elapsedSec: number, cameraWorldPos: THREE.Vector3, descent?: number): void {
      skyUniforms.uTime.value = elapsedSec;
      if (meteorUniforms) {
        meteorUniforms.uTime.value = elapsedSec;
      }
      if (uniqueStarUniforms) {
        uniqueStarUniforms.uTime.value = elapsedSec;
      }
      if (typeof descent === 'number') {
        setUniqueStarDescentProgress(descent);
      }
      if (uniqueStarMesh) {
        uniqueStarMesh.lookAt(cameraWorldPos);
      }
    },
    dispose(): void {
      skyGeo.dispose();
      skyMat.dispose();
      moonGeo.dispose();
      moonMat.dispose();
      moonAlbedoTex.dispose();
      moonBumpTex.dispose();
      moonHaloMat.dispose();
      haloTex?.dispose();
      for (const fn of disposables) {
        fn();
      }
    },
  };
}
