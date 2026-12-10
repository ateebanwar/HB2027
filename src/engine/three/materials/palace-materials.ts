import type * as THREE from 'three';
import type { ThreeQualityTier } from '@core/contracts/three-stage';
import type { ThreeNamespace } from '../loader';

export interface PalaceMaterialBundle {
  readonly emeraldMarble: THREE.Material;
  readonly obsidianStone: THREE.Material;
  readonly liquidGold: THREE.Material;
  readonly courtyardFloor: THREE.Material;
  readonly velvetEmerald: THREE.Material;
  readonly contactAo: THREE.Material;
  readonly emberGlow: THREE.Material;
  readonly girihTrim: THREE.Material;
  readonly textures: readonly THREE.DataTexture[];
  dispose(): void;
}

function createProceduralTexture(
  three: ThreeNamespace,
  size: number,
  fillBuffer: (data: Uint8Array, size: number) => void,
  repeatX: number,
  repeatY: number,
  isColor: boolean
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  fillBuffer(data, size);

  const texture = new three.DataTexture(data, size, size, three.RGBAFormat);
  texture.wrapS = three.RepeatWrapping;
  texture.wrapT = three.RepeatWrapping;
  texture.minFilter = three.LinearMipmapLinearFilter;
  texture.magFilter = three.LinearFilter;
  texture.generateMipmaps = true;
  texture.repeat.set(repeatX, repeatY);
  if (isColor) {
    texture.colorSpace = three.SRGBColorSpace;
  }
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates crisp 256x256 procedural emerald marble, obsidian stone, royal velvet, brushed
 * liquid gold, contact-shadow AO, and mirror court materials calibrated for ACES + IBL.
 */
export function createPalaceMaterials(
  three: ThreeNamespace,
  qualityTier: ThreeQualityTier
): PalaceMaterialBundle {
  const texSize = qualityTier === 'performance' ? 128 : 256;
  const twoPi = Math.PI * 2;

  // 1. Organic veined deep greenish-blue emerald marble albedo
  const emeraldColorTex = createProceduralTexture(
    three,
    texSize,
    (data, s) => {
      const invS = 1 / s;
      for (let y = 0; y < s; y += 1) {
        const v = y * invS;
        const sinV4 = Math.sin(v * Math.PI * 4) * 1.4;
        for (let x = 0; x < s; x += 1) {
          const u = x * invS;
          const flow =
            Math.sin(u * Math.PI * 6 + sinV4) * 0.5 +
            Math.cos((u * 3 - v * 5) * twoPi) * 0.35 +
            Math.sin((u * 7 + v * 5) * Math.PI) * 0.15;
          const t = Math.max(0, Math.min(1, (flow + 1) * 0.5));
          const vein = t * t * Math.sqrt(t);
          const idx = (y * s + x) * 4;
          data[idx] = Math.min(255, (9 + vein * 17) | 0);
          data[idx + 1] = Math.min(255, (32 + vein * 38) | 0);
          data[idx + 2] = Math.min(255, (40 + vein * 44) | 0);
          data[idx + 3] = 255;
        }
      }
    },
    3,
    3,
    true
  );

  // 2. Smooth micro-stone relief texture for subtle specular variation
  const stoneReliefTex = createProceduralTexture(
    three,
    texSize,
    (data, s) => {
      const invS = 1 / s;
      for (let y = 0; y < s; y += 1) {
        const v = y * invS;
        const waveV = Math.cos(v * twoPi * 2) * 0.5;
        for (let x = 0; x < s; x += 1) {
          const u = x * invS;
          const grain =
            Math.sin(u * twoPi * 2) * waveV + Math.sin((u * 5 + v * 3) * twoPi) * 0.35;
          const val = (182 + grain * 18) | 0;
          const idx = (y * s + x) * 4;
          data[idx] = val;
          data[idx + 1] = (val * 0.96) | 0;
          data[idx + 2] = (val * 0.94) | 0;
          data[idx + 3] = 255;
        }
      }
    },
    3,
    3,
    false
  );

  // 3. Mirror court marble tile pattern with delicate inlaid gold Girih seams
  const courtTileTex = createProceduralTexture(
    three,
    texSize,
    (data, s) => {
      const invS = 1 / s;
      for (let y = 0; y < s; y += 1) {
        const v = y * invS;
        const dv = v < 1 - v ? v : 1 - v;
        const dvCenter = Math.abs(v - 0.5);
        for (let x = 0; x < s; x += 1) {
          const u = x * invS;
          const du = u < 1 - u ? u : 1 - u;
          const edgeDist = du < dv ? du : dv;
          const diag = Math.abs(Math.abs(u - 0.5) + dvCenter - 0.38);
          const idx = (y * s + x) * 4;

          if (edgeDist < 0.011 || diag < 0.008) {
            data[idx] = 172;
            data[idx + 1] = 140;
            data[idx + 2] = 54;
            data[idx + 3] = 255;
          } else {
            const shimmer = Math.sin((u * 4 + v * 2) * twoPi) * 0.5 + 0.5;
            data[idx] = (8 + shimmer * 9) | 0;
            data[idx + 1] = (28 + shimmer * 20) | 0;
            data[idx + 2] = (34 + shimmer * 24) | 0;
            data[idx + 3] = 255;
          }
        }
      }
    },
    10,
    12,
    true
  );

  // 4. Brushed metallic gold anisotropy texture
  const goldBrushTex = createProceduralTexture(
    three,
    texSize,
    (data, s) => {
      const invS = 1 / s;
      for (let y = 0; y < s; y += 1) {
        const v = y * invS;
        const sinV4 = Math.sin(v * Math.PI * 4);
        for (let x = 0; x < s; x += 1) {
          const u = x * invS;
          const streak = Math.sin(u * Math.PI * 32 + sinV4) * 0.5 + 0.5;
          const vByte = (175 + streak * 55) | 0;
          const idx = (y * s + x) * 4;
          data[idx] = vByte;
          data[idx + 1] = (vByte * 0.86) | 0;
          data[idx + 2] = (vByte * 0.42) | 0;
          data[idx + 3] = 255;
        }
      }
    },
    6,
    2,
    false
  );

  const emeraldMarble =
    qualityTier === 'performance'
      ? new three.MeshStandardMaterial({
          color: 0xdff6f8,
          map: emeraldColorTex,
          roughnessMap: stoneReliefTex,
          bumpMap: stoneReliefTex,
          bumpScale: 0.006,
          roughness: 0.24,
          metalness: 0.08,
          envMapIntensity: 1.25,
          emissive: 0x051a20,
          emissiveIntensity: 0.42,
        })
      : new three.MeshPhysicalMaterial({
          color: 0xdff6f8,
          map: emeraldColorTex,
          roughnessMap: stoneReliefTex,
          bumpMap: stoneReliefTex,
          bumpScale: 0.007,
          roughness: 0.22,
          metalness: 0.08,
          clearcoat: 0.45,
          clearcoatRoughness: 0.2,
          envMapIntensity: 1.25,
          emissive: 0x051b21,
          emissiveIntensity: 0.44,
        });

  const obsidianStone = new three.MeshStandardMaterial({
    color: 0x0a1a21,
    roughnessMap: stoneReliefTex,
    metalness: 0.08,
    roughness: 0.72,
    envMapIntensity: 0.35,
    emissive: 0x031014,
    emissiveIntensity: 0.34,
  });

  const liquidGold = new three.MeshStandardMaterial({
    color: 0xf2cd63,
    roughnessMap: goldBrushTex,
    bumpMap: goldBrushTex,
    bumpScale: 0.01,
    metalness: 0.94,
    roughness: 0.17,
    envMapIntensity: 1.65,
    emissive: 0x3b2906,
    emissiveIntensity: 0.24,
  });

  const girihTrim = new three.MeshStandardMaterial({
    color: 0xf7da88,
    metalness: 0.92,
    roughness: 0.19,
    envMapIntensity: 1.55,
    emissive: 0x452f06,
    emissiveIntensity: 0.26,
  });

  const courtyardFloor =
    qualityTier === 'performance'
      ? new three.MeshStandardMaterial({
          color: 0xcce8ec,
          map: courtTileTex,
          roughness: 0.34,
          metalness: 0.12,
          envMapIntensity: 0.7,
          emissive: 0x04151a,
          emissiveIntensity: 0.34,
        })
      : new three.MeshPhysicalMaterial({
          color: 0xcce8ec,
          map: courtTileTex,
          roughness: 0.32,
          metalness: 0.12,
          clearcoat: 0.28,
          clearcoatRoughness: 0.38,
          envMapIntensity: 0.72,
          emissive: 0x05161c,
          emissiveIntensity: 0.36,
        });

  // Royal velvet-emerald upholstery for masnad divans & bolsters
  const velvetEmerald =
    qualityTier === 'performance'
      ? new three.MeshStandardMaterial({
          color: 0x0c3842,
          roughness: 0.8,
          metalness: 0.04,
          envMapIntensity: 0.75,
          emissive: 0x05191f,
          emissiveIntensity: 0.36,
        })
      : new three.MeshPhysicalMaterial({
          color: 0x0c3842,
          roughness: 0.78,
          metalness: 0.04,
          sheen: 0.65,
          sheenRoughness: 0.52,
          sheenColor: new three.Color(0x226e7d),
          envMapIntensity: 0.85,
          emissive: 0x051a20,
          emissiveIntensity: 0.38,
        });

  // Soft baked radial contact-shadow AO decal grounding sofas, pillars & Hauz with zero extra textures
  const contactAo = new three.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      void main() {
        float d = dot(vUv, vUv);
        if (d > 1.0) discard;
        float falloff = exp(-d * 3.1) * (1.0 - smoothstep(0.55, 1.0, d));
        gl_FragColor = vec4(0.012, 0.028, 0.036, falloff * 0.72);
      }
    `,
  });

  const emberGlow = new three.MeshBasicMaterial({
    color: 0xffe49c,
  });

  const textures = [emeraldColorTex, stoneReliefTex, courtTileTex, goldBrushTex] as const;

  return {
    emeraldMarble,
    obsidianStone,
    liquidGold,
    courtyardFloor,
    velvetEmerald,
    contactAo,
    emberGlow,
    girihTrim,
    textures,
    dispose() {
      emeraldMarble.dispose();
      obsidianStone.dispose();
      liquidGold.dispose();
      girihTrim.dispose();
      courtyardFloor.dispose();
      velvetEmerald.dispose();
      contactAo.dispose();
      emberGlow.dispose();
      for (const tex of textures) {
        tex.dispose();
      }
    },
  };
}
