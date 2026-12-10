import type * as THREE from 'three';
import type { ThreeQualityTier } from '@core/contracts/three-stage';
import type { ThreeNamespace } from '../loader';

export interface MansionInteriorMaterialBundle {
  readonly creamMarbleWall: THREE.Material;
  readonly inlaidFloorMarble: THREE.Material;
  readonly persianCarpet: THREE.Material;
  readonly carvedWalnut: THREE.Material;
  readonly velvetRose: THREE.Material;
  readonly velvetEmerald: THREE.Material;
  readonly brushedBrass: THREE.Material;
  readonly exteriorSandstone: THREE.Material;
  readonly wroughtIron: THREE.Material;
  readonly chandelierCrystal: THREE.Material;
  readonly warmBulbEmissive: THREE.Material;
  readonly daylightGlass: THREE.Material;
  readonly limestoneExterior: THREE.Material;
  readonly textures: readonly THREE.DataTexture[];
  readonly stencilControlledMaterials: readonly THREE.Material[];
  setInteriorStencilEnabled(enabled: boolean): void;
  dispose(): void;
}

function makeTex(
  three: ThreeNamespace,
  size: number,
  fill: (data: Uint8Array, s: number) => void,
  repX: number,
  repY: number,
  isSrgb: boolean
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  fill(data, size);
  const tex = new three.DataTexture(data, size, size, three.RGBAFormat);
  tex.wrapS = three.RepeatWrapping;
  tex.wrapT = three.RepeatWrapping;
  tex.minFilter = three.LinearMipmapLinearFilter;
  tex.magFilter = three.LinearFilter;
  tex.generateMipmaps = true;
  tex.repeat.set(repX, repY);
  if (isSrgb) {
    tex.colorSpace = three.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates warm daylight cream-and-gold marble, inlaid floor tile, woven Persian rug,
 * carved walnut, velvet lounge, wrought-iron, and crystal chandelier materials.
 */
export function createMansionInteriorMaterials(
  three: ThreeNamespace,
  qualityTier: ThreeQualityTier
): MansionInteriorMaterialBundle {
  const texSize = qualityTier === 'performance' ? 128 : 256;
  const twoPi = Math.PI * 2;

  // 1. Warm Honey-Travertine Veined Marble Wall Texture (balanced luminance so ACES never clips white)
  const creamMarbleTex = makeTex(
    three,
    texSize,
    (data, s) => {
      const inv = 1 / s;
      for (let y = 0; y < s; y += 1) {
        const v = y * inv;
        const w = Math.sin(v * Math.PI * 3.5) * 1.15;
        for (let x = 0; x < s; x += 1) {
          const u = x * inv;
          const veinWave =
            Math.sin(u * Math.PI * 5 + w) * 0.55 +
            Math.cos((u * 3 - v * 4) * twoPi) * 0.3 +
            Math.sin((u * 8 + v * 6) * Math.PI) * 0.15;
          const t = Math.max(0, Math.min(1, (veinWave + 1) * 0.5));
          const goldLine = Math.exp(-Math.pow(t - 0.72, 2) * 120);
          const idx = (y * s + x) * 4;
          const baseR = 192 - t * 28 + goldLine * 14;
          const baseG = 172 - t * 30 + goldLine * 4;
          const baseB = 138 - t * 36 - goldLine * 28;
          data[idx] = Math.max(0, Math.min(255, baseR | 0));
          data[idx + 1] = Math.max(0, Math.min(255, baseG | 0));
          data[idx + 2] = Math.max(0, Math.min(255, baseB | 0));
          data[idx + 3] = 255;
        }
      }
    },
    3,
    2,
    true
  );

  // 2. Polished Travertine & Gold-Emerald Diamond Inlaid Floor Marble
  const inlaidFloorTex = makeTex(
    three,
    texSize,
    (data, s) => {
      const inv = 1 / s;
      for (let y = 0; y < s; y += 1) {
        const v = y * inv;
        const dv = Math.min(v, 1 - v);
        const cv = Math.abs(v - 0.5);
        for (let x = 0; x < s; x += 1) {
          const u = x * inv;
          const du = Math.min(u, 1 - u);
          const edge = Math.min(du, dv);
          const diamond = Math.abs(Math.abs(u - 0.5) + cv - 0.42);
          const idx = (y * s + x) * 4;

          if (edge < 0.016 || diamond < 0.012) {
            data[idx] = 178;
            data[idx + 1] = 138;
            data[idx + 2] = 58;
            data[idx + 3] = 255;
          } else if (Math.abs(u - 0.5) + cv < 0.415 && Math.abs(u - 0.5) + cv > 0.34) {
            data[idx] = 28;
            data[idx + 1] = 62;
            data[idx + 2] = 60;
            data[idx + 3] = 255;
          } else {
            const swirl = Math.sin((u * 3 + v * 2) * twoPi) * 0.5 + 0.5;
            data[idx] = (188 + swirl * 18) | 0;
            data[idx + 1] = (170 + swirl * 16) | 0;
            data[idx + 2] = (138 + swirl * 14) | 0;
            data[idx + 3] = 255;
          }
        }
      }
    },
    8,
    10,
    true
  );

  // 3. Ornate Woven Persian Carpet Texture
  const carpetTex = makeTex(
    three,
    texSize,
    (data, s) => {
      const inv = 1 / s;
      for (let y = 0; y < s; y += 1) {
        const v = y * inv;
        const borderY = Math.min(v, 1 - v);
        for (let x = 0; x < s; x += 1) {
          const u = x * inv;
          const borderX = Math.min(u, 1 - u);
          const edge = Math.min(borderX, borderY);
          const weave = ((x + y) & 1) === 0 ? 1.0 : 0.91;
          const medallion = Math.hypot((u - 0.5) * 1.4, v - 0.5);
          const floral = Math.sin(u * twoPi * 12) * Math.cos(v * twoPi * 16);
          const idx = (y * s + x) * 4;

          let r = 112;
          let g = 28;
          let b = 34;
          if (edge < 0.085) {
            // Deep royal navy & gold outer border
            if (edge > 0.025 && edge < 0.042) {
              r = 212;
              g = 172;
              b = 84;
            } else {
              r = 24;
              g = 48;
              b = 62;
            }
          } else if (medallion < 0.24) {
            if (medallion > 0.21 || medallion < 0.07) {
              r = 216;
              g = 176;
              b = 88;
            } else {
              r = 28;
              g = 62;
              b = 68;
            }
          } else if (floral > 0.55) {
            r = 186;
            g = 144;
            b = 72;
          }
          data[idx] = Math.min(255, (r * weave) | 0);
          data[idx + 1] = Math.min(255, (g * weave) | 0);
          data[idx + 2] = Math.min(255, (b * weave) | 0);
          data[idx + 3] = 255;
        }
      }
    },
    1,
    1,
    true
  );

  // 4. Rich Walnut Wood Grain
  const walnutTex = makeTex(
    three,
    texSize,
    (data, s) => {
      const inv = 1 / s;
      for (let y = 0; y < s; y += 1) {
        const v = y * inv;
        for (let x = 0; x < s; x += 1) {
          const u = x * inv;
          const ring = Math.sin(u * twoPi * 14 + Math.sin(v * twoPi * 3) * 1.8) * 0.5 + 0.5;
          const idx = (y * s + x) * 4;
          data[idx] = (64 + ring * 44) | 0;
          data[idx + 1] = (34 + ring * 24) | 0;
          data[idx + 2] = (18 + ring * 14) | 0;
          data[idx + 3] = 255;
        }
      }
    },
    2,
    2,
    true
  );

  const creamMarbleWall = new three.MeshStandardMaterial({
    color: 0xd6c4a6,
    map: creamMarbleTex,
    roughness: 0.54,
    metalness: 0.03,
    envMapIntensity: 0.2,
  });

  const inlaidFloorMarble =
    qualityTier === 'performance'
      ? new three.MeshStandardMaterial({
          color: 0xe2d4bc,
          map: inlaidFloorTex,
          transparent: true,
          opacity: 0.86,
          roughness: 0.24,
          metalness: 0.05,
          envMapIntensity: 0.35,
        })
      : new three.MeshPhysicalMaterial({
          color: 0xe2d4bc,
          map: inlaidFloorTex,
          transparent: true,
          opacity: 0.84,
          roughness: 0.22,
          metalness: 0.05,
          clearcoat: 0.52,
          clearcoatRoughness: 0.14,
          envMapIntensity: 0.35,
        });

  const persianCarpet = new three.MeshStandardMaterial({
    color: 0xf7efe4,
    map: carpetTex,
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.28,
  });

  const carvedWalnut = new three.MeshStandardMaterial({
    color: 0xffeede,
    map: walnutTex,
    roughness: 0.34,
    metalness: 0.08,
    envMapIntensity: 0.68,
  });

  const velvetRose = new three.MeshStandardMaterial({
    color: 0x7b2830,
    roughness: 0.85,
    metalness: 0.04,
    envMapIntensity: 0.42,
  });

  const velvetEmerald = new three.MeshStandardMaterial({
    color: 0x164c50,
    roughness: 0.84,
    metalness: 0.04,
    envMapIntensity: 0.42,
  });

  const brushedBrass = new three.MeshStandardMaterial({
    color: 0xf2cf6e,
    metalness: 0.92,
    roughness: 0.18,
    envMapIntensity: 1.45,
    emissive: 0x3b2a08,
    emissiveIntensity: 0.16,
  });

  const wroughtIron = new three.MeshStandardMaterial({
    color: 0x22201e,
    metalness: 0.78,
    roughness: 0.38,
    envMapIntensity: 0.8,
  });

  // Warm ochre sandstone matching exterior.glb facade columns & portico
  const exteriorSandstone = new three.MeshStandardMaterial({
    color: 0xc4955e,
    map: creamMarbleTex,
    roughness: 0.56,
    metalness: 0.04,
    envMapIntensity: 0.42,
  });

  const chandelierCrystal = new three.MeshPhysicalMaterial({
    color: 0xfff8eb,
    metalness: 0.15,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.85,
    emissive: 0xffdf9e,
    emissiveIntensity: 0.42,
  });

  const warmBulbEmissive = new three.MeshBasicMaterial({
    color: 0xffeac0,
  });

  const daylightGlass = new three.MeshBasicMaterial({
    color: 0xe6d4b5,
  });

  // Warm ochre sandstone matching exterior.glb facade & weathered courtyard slate ground
  const limestoneExterior = new three.MeshStandardMaterial({
    color: 0x625a50,
    map: creamMarbleTex,
    roughness: 0.82,
    metalness: 0.03,
    envMapIntensity: 0.35,
  });

  const stencilControlledMaterials: THREE.Material[] = [
    creamMarbleWall,
    inlaidFloorMarble,
    persianCarpet,
    carvedWalnut,
    velvetRose,
    velvetEmerald,
    brushedBrass,
    wroughtIron,
    chandelierCrystal,
    warmBulbEmissive,
    daylightGlass,
  ];

  function setInteriorStencilEnabled(enabled: boolean): void {
    for (const mat of stencilControlledMaterials) {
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

  const textures = [creamMarbleTex, inlaidFloorTex, carpetTex, walnutTex] as const;

  function dispose(): void {
    for (const t of textures) {
      t.dispose();
    }
    for (const m of stencilControlledMaterials) {
      m.dispose();
    }
    limestoneExterior.dispose();
    exteriorSandstone.dispose();
  }

  return {
    creamMarbleWall,
    inlaidFloorMarble,
    persianCarpet,
    carvedWalnut,
    velvetRose,
    velvetEmerald,
    brushedBrass,
    exteriorSandstone,
    wroughtIron,
    chandelierCrystal,
    warmBulbEmissive,
    daylightGlass,
    limestoneExterior,
    textures,
    stencilControlledMaterials,
    setInteriorStencilEnabled,
    dispose,
  };
}
