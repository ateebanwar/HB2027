import type * as THREE from 'three';
import type { ThreeQualityTier } from '@core/contracts/three-stage';
import type { ThreeNamespace } from '../loader';

export interface MansionInteriorMaterialBundle {
  readonly creamMarbleWall: THREE.Material;
  readonly ivoryMolding: THREE.Material;
  readonly carraraMarble: THREE.Material;
  readonly inlaidFloorMarble: THREE.Material;
  readonly hardwoodFloorMat: THREE.Material;
  readonly persianCarpet: THREE.Material;
  readonly carvedWalnut: THREE.Material;
  readonly mahoganyDoorMat: THREE.Material;
  readonly tuftedLeather: THREE.Material;
  readonly velvetRose: THREE.Material;
  readonly velvetEmerald: THREE.Material;
  readonly palmFoliageMat: THREE.Material;
  readonly brushedBrass: THREE.Material;
  readonly exteriorSandstone: THREE.Material;
  readonly wroughtIron: THREE.Material;
  readonly chandelierCrystal: THREE.Material;
  readonly warmBulbEmissive: THREE.Material;
  readonly coveLightEmissive: THREE.Material;
  readonly daylightGlass: THREE.Material;
  readonly limestoneExterior: THREE.Material;
  readonly limestoneBumpTex: THREE.DataTexture;
  readonly limestoneRoughnessTex: THREE.DataTexture;
  readonly contactShadowMat: THREE.Material;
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
  isSrgb: boolean,
  anisotropy = 4
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  fill(data, size);
  const tex = new three.DataTexture(data, size, size, three.RGBAFormat);
  tex.wrapS = three.RepeatWrapping;
  tex.wrapT = three.RepeatWrapping;
  tex.minFilter = three.LinearMipmapLinearFilter;
  tex.magFilter = three.LinearFilter;
  tex.anisotropy = Math.max(1, anisotropy);
  tex.generateMipmaps = true;
  tex.repeat.set(repX, repY);
  if (isSrgb) {
    tex.colorSpace = three.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates lightweight procedural 1024x1024 polished cream marble floor tiles,
 * 1024x1024 high-detail crimson/navy/gold Persian rug pattern, warm ivory Venetian
 * plaster walls & moldings, paneled dark mahogany, tufted Chesterfield leather,
 * brushed brass, low-poly crystal clusters, and MultiplyBlending contact shadow shader.
 */
export function createMansionInteriorMaterials(
  three: ThreeNamespace,
  qualityTier: ThreeQualityTier,
  maxAnisotropy = 4
): MansionInteriorMaterialBundle {
  const wallTexSize = qualityTier === 'performance' ? 128 : 256;
  const trimTexSize = qualityTier === 'performance' ? 256 : 512;
  const twoPi = Math.PI * 2;
  const aniso = Math.max(1, maxAnisotropy);

  // 1. Warm Ivory Venetian Plaster Wall Texture (balanced luminance under ACES 1.1)
  const creamMarbleTex = makeTex(
    three,
    wallTexSize,
    (data, s) => {
      const inv = 1 / s;
      for (let y = 0; y < s; y += 1) {
        const v = y * inv;
        const w = Math.sin(v * twoPi * 2.0) * 0.85;
        for (let x = 0; x < s; x += 1) {
          const u = x * inv;
          const mottle =
            Math.sin(u * twoPi * 3.0 + w) * 0.45 +
            Math.cos((u * 2.0 - v * 3.0) * twoPi) * 0.35 +
            Math.sin((u * 6.0 + v * 5.0) * twoPi) * 0.2;
          const t = (mottle + 1) * 0.5;
          const idx = (y * s + x) * 4;
          data[idx] = (212 + t * 20) | 0;
          data[idx + 1] = (198 + t * 20) | 0;
          data[idx + 2] = (172 + t * 18) | 0;
          data[idx + 3] = 255;
        }
      }
    },
    3,
    2,
    true,
    aniso
  );

  // 2. Polished Cream Marble Tile Floor Texture (1024x1024 procedural matching diagonal inlaid pattern)
  const inlaidFloorTex = makeTex(
    three,
    1024,
    (data, s) => {
      const inv = 1 / s;
      for (let y = 0; y < s; y += 1) {
        const v = y * inv;
        const dv = v < 0.5 ? v : 1 - v;
        const av = v > 0.5 ? v - 0.5 : 0.5 - v;
        const sinV = Math.sin(v * twoPi * 3.0);
        for (let x = 0; x < s; x += 1) {
          const u = x * inv;
          const du = u < 0.5 ? u : 1 - u;
          const au = u > 0.5 ? u - 0.5 : 0.5 - u;
          const edge = du < dv ? du : dv;
          const diamond = au + av;
          const idx = (y * s + x) * 4;

          // Subtle natural marble veining across tile slab
          const veinWave =
            Math.sin((u * 2.2 + v * 1.4) * twoPi + sinV * 0.9) * 0.5 +
            Math.cos((u * 4.5 - v * 3.8) * twoPi) * 0.32;
          const veinSoft = Math.max(0, 1 - Math.abs(veinWave) * 2.4);

          if (edge < 0.009) {
            // Crisp hairline stone grout seam
            data[idx] = 170;
            data[idx + 1] = 152;
            data[idx + 2] = 124;
            data[idx + 3] = 255;
          } else if (
            (edge > 0.036 && edge < 0.068) ||
            (diamond > 0.395 && diamond < 0.435)
          ) {
            // Warm champagne-taupe geometric tile border inlay matching reference
            const borderTone = (186 - veinSoft * 12) | 0;
            data[idx] = borderTone + 10;
            data[idx + 1] = borderTone - 8;
            data[idx + 2] = borderTone - 36;
            data[idx + 3] = 255;
          } else {
            // Luminous polished cream marble slab with delicate warm taupe mineral veins
            data[idx] = (232 - veinSoft * 24) | 0;
            data[idx + 1] = (221 - veinSoft * 26) | 0;
            data[idx + 2] = (196 - veinSoft * 28) | 0;
            data[idx + 3] = 255;
          }
        }
      }
    },
    7,
    9,
    true,
    aniso
  );

  // 3. High-Detail Crimson, Navy & Gold Persian Carpet Texture (1024x1024)
  const carpetTex = makeTex(
    three,
    1024,
    (data, s) => {
      const inv = 1 / s;
      for (let y = 0; y < s; y += 1) {
        const v = y * inv;
        const borderY = v < 0.5 ? v : 1 - v;
        const cv = v > 0.5 ? v - 0.5 : 0.5 - v;
        for (let x = 0; x < s; x += 1) {
          const u = x * inv;
          const borderX = u < 0.5 ? u : 1 - u;
          const cu = u > 0.5 ? u - 0.5 : 0.5 - u;
          const edge = borderX < borderY ? borderX : borderY;
          const weave = ((x ^ y) & 1) === 0 ? 1.0 : 0.92;
          const idx = (y * s + x) * 4;

          // Symmetrical stepped diamond & medallion geometry with crisp fine lacework
          const diamondDist = cu * 1.32 + cv;
          const radialDist = Math.hypot(cu * 1.35, cv);
          const motif =
            Math.sin(cu * twoPi * 44.0) * Math.cos(cv * twoPi * 54.0) +
            0.35 * Math.cos(cu * twoPi * 20.0 + cv * twoPi * 24.0);
          const scroll = Math.sin((cu + cv) * twoPi * 30.0) * Math.cos((cu - cv) * twoPi * 30.0);

          let r = 124;
          let g = 22;
          let b = 28;

          if (edge < 0.018) {
            r = 108;
            g = 18;
            b = 24;
          } else if (edge < 0.028) {
            r = 208;
            g = 166;
            b = 84;
          } else if (edge < 0.105) {
            const borderRep =
              Math.sin((u * 42.0 + v * 42.0) * twoPi) * Math.cos((u * 42.0 - v * 42.0) * twoPi);
            const bandCenter = Math.abs(edge - 0.067);
            if (bandCenter < 0.014 && borderRep > 0.42) {
              r = 218;
              g = 182;
              b = 112;
            } else if (bandCenter < 0.022 && borderRep < -0.52) {
              r = 154;
              g = 36;
              b = 38;
            } else {
              r = 20;
              g = 34;
              b = 60;
            }
          } else if (edge < 0.12) {
            const checker = (((u * 72) | 0) + ((v * 72) | 0)) & 1;
            if (checker === 0) {
              r = 228;
              g = 210;
              b = 172;
            } else {
              r = 184;
              g = 136;
              b = 60;
            }
          } else if (edge < 0.132) {
            r = 22;
            g = 36;
            b = 64;
          } else if (diamondDist < 0.24) {
            if (diamondDist > 0.22 || (radialDist > 0.09 && radialDist < 0.108)) {
              r = 218;
              g = 180;
              b = 104;
            } else if (radialDist < 0.072) {
              r = scroll > 0.25 ? 226 : 22;
              g = scroll > 0.25 ? 206 : 36;
              b = scroll > 0.25 ? 166 : 64;
            } else if (motif > 0.56) {
              r = 228;
              g = 210;
              b = 174;
            } else {
              r = 22;
              g = 36;
              b = 64;
            }
          } else if (cu > 0.22 && cv > 0.22 && Math.abs(edge - 0.132) < 0.105) {
            r = scroll > 0.32 ? 212 : 22;
            g = scroll > 0.32 ? 174 : 36;
            b = scroll > 0.32 ? 100 : 64;
          } else {
            if (motif > 0.96) {
              r = 218;
              g = 182;
              b = 108;
            } else if (motif < -0.92) {
              r = 24;
              g = 38;
              b = 66;
            } else if (scroll > 0.52) {
              r = 152;
              g = 42;
              b = 40;
            } else {
              r = 124;
              g = 22;
              b = 28;
            }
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
    true,
    aniso
  );

  // 4. Rich Architectural Dark Mahogany Wood Grain (stairs, under-stair panels, tables, handrails)
  const walnutTex = makeTex(
    three,
    wallTexSize,
    (data, s) => {
      const inv = 1 / s;
      for (let y = 0; y < s; y += 1) {
        const v = y * inv;
        for (let x = 0; x < s; x += 1) {
          const u = x * inv;
          const ring = Math.sin(u * twoPi * 12 + Math.sin(v * twoPi * 3) * 1.6) * 0.5 + 0.5;
          const idx = (y * s + x) * 4;
          data[idx] = (72 + ring * 38) | 0;
          data[idx + 1] = (34 + ring * 20) | 0;
          data[idx + 2] = (20 + ring * 12) | 0;
          data[idx + 3] = 255;
        }
      }
    },
    2,
    2,
    true,
    aniso
  );

  // 5. Raised-Panel Mahogany Arch Door Shutter Texture (zero extra geometry needed)
  const doorPanelTex = makeTex(
    three,
    trimTexSize,
    (data, s) => {
      const inv = 1 / s;
      for (let y = 0; y < s; y += 1) {
        const v = y * inv;
        const inUpperPanelY = v > 0.48 && v < 0.88;
        const inLowerPanelY = v > 0.08 && v < 0.4;
        const dyU = Math.min(v - 0.48, 0.88 - v);
        const dyL = Math.min(v - 0.08, 0.4 - v);
        for (let x = 0; x < s; x += 1) {
          const u = x * inv;
          const ring = Math.sin(u * twoPi * 9 + Math.sin(v * twoPi * 2) * 1.2) * 0.5 + 0.5;
          const inPanelX = u > 0.16 && u < 0.84;
          const dx = Math.min(u - 0.16, 0.84 - u);
          const idx = (y * s + x) * 4;

          let tone = 0.88 + ring * 0.24;
          if (inPanelX && (inUpperPanelY || inLowerPanelY)) {
            const minEdge = Math.min(dx, inUpperPanelY ? dyU : dyL);
            if (minEdge < 0.032) {
              // Deep carved bevel groove
              tone *= 0.48;
            } else if (minEdge < 0.055) {
              // Highlighted raised inner panel edge
              tone *= 1.22;
            } else {
              tone *= 0.95;
            }
          }

          data[idx] = Math.min(255, ((76 + ring * 28) * tone) | 0);
          data[idx + 1] = Math.min(255, ((36 + ring * 16) * tone) | 0);
          data[idx + 2] = Math.min(255, ((22 + ring * 10) * tone) | 0);
          data[idx + 3] = 255;
        }
      }
    },
    1,
    1,
    true,
    aniso
  );

  // 6. Diamond-Tufted Dark Brown Chesterfield Leather Texture
  const leatherTex = makeTex(
    three,
    trimTexSize,
    (data, s) => {
      const inv = 1 / s;
      const cell = 6;
      for (let y = 0; y < s; y += 1) {
        const v = y * inv * cell;
        for (let x = 0; x < s; x += 1) {
          const u = x * inv * cell;
          // Diamond-grid button centers (staggered)
          const fx = (u + (Math.floor(v) % 2 === 0 ? 0 : 0.5)) % 1;
          const fy = v % 1;
          const dCenter = Math.hypot(fx - 0.5, fy - 0.5);
          const tuftCrease = Math.exp(-dCenter * dCenter * 38.0);
          const pillow = Math.max(0, Math.min(1, dCenter * 1.8));
          const grain = (((x * 13 + y * 31) & 7) - 3.5) * 0.012;
          const shade = 0.55 + pillow * 0.52 - tuftCrease * 0.52 + grain;
          const idx = (y * s + x) * 4;
          data[idx] = Math.max(0, Math.min(255, (92 * shade) | 0));
          data[idx + 1] = Math.max(0, Math.min(255, (54 * shade) | 0));
          data[idx + 2] = Math.max(0, Math.min(255, (34 * shade) | 0));
          data[idx + 3] = 255;
        }
      }
    },
    2,
    1,
    true,
    aniso
  );

  // 7. Honed Ivory-Cream Carrara Marble Texture (grey-gold mineral veining for staircases & skirting)
  const carraraTex = makeTex(
    three,
    wallTexSize,
    (data, s) => {
      const inv = 1 / s;
      for (let y = 0; y < s; y += 1) {
        const v = y * inv;
        const w = Math.sin(v * twoPi * 2.5) * 1.1;
        for (let x = 0; x < s; x += 1) {
          const u = x * inv;
          const vein =
            Math.sin((u * 3.5 + v * 2.2) * twoPi + w) * 0.55 +
            Math.cos((u * 6.0 - v * 4.5) * twoPi) * 0.3;
          const veinLine = Math.max(0, 1 - Math.abs(vein) * 2.6);
          const goldLine = Math.exp(-Math.pow(vein - 0.55, 2) * 45.0);
          const idx = (y * s + x) * 4;
          data[idx] = Math.max(0, Math.min(255, (226 - veinLine * 32 + goldLine * 10) | 0));
          data[idx + 1] = Math.max(0, Math.min(255, (220 - veinLine * 32 + goldLine * 6) | 0));
          data[idx + 2] = Math.max(0, Math.min(255, (210 - veinLine * 28 - goldLine * 12) | 0));
          data[idx + 3] = 255;
        }
      }
    },
    2,
    2,
    true,
    aniso
  );

  // Moody Antique Sandstone / Dusky Parchment-Taupe Wall Plaster (#7d7160..#928471, roughness 0.72)
  const creamMarbleWall = new three.MeshStandardMaterial({
    color: 0x8a7d6c,
    map: creamMarbleTex,
    roughness: 0.72,
    metalness: 0.02,
    envMapIntensity: 0.55,
  });

  const ivoryMolding = new three.MeshStandardMaterial({
    color: 0x9b8e7b,
    map: creamMarbleTex,
    roughness: 0.62,
    metalness: 0.03,
    envMapIntensity: 0.55,
  });

  // Honed Ivory-Cream Carrara Marble (#d8d1c5, roughness 0.24) for Flush Staircases & Columns
  const carraraMarble = new three.MeshStandardMaterial({
    color: 0xd8d1c5,
    map: carraraTex,
    roughness: 0.24,
    metalness: 0.04,
    envMapIntensity: 0.78,
  });

  // Polished 1024x1024 cream marble tile floor (roughness: 0.18, metalness: 0.05)
  const inlaidFloorMarble = new three.MeshStandardMaterial({
    color: 0xd9d0be,
    map: inlaidFloorTex,
    roughness: 0.18,
    metalness: 0.05,
    envMapIntensity: 0.88,
  });

  // Warm polished oak/walnut hardwood parquet floor inside the 9 rooms
  const hardwoodFloorMat = new three.MeshStandardMaterial({
    color: 0x9c7250,
    map: walnutTex,
    roughness: 0.34,
    metalness: 0.04,
    envMapIntensity: 0.62,
  });

  const persianCarpet = new three.MeshStandardMaterial({
    color: 0xf8f0e4,
    map: carpetTex,
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.24,
  });

  const carvedWalnut = new three.MeshStandardMaterial({
    color: 0xf5e2d2,
    map: walnutTex,
    roughness: 0.36,
    metalness: 0.06,
    envMapIntensity: 0.68,
  });

  const mahoganyDoorMat = new three.MeshStandardMaterial({
    color: 0xf5e2d2,
    map: doorPanelTex,
    roughness: 0.34,
    metalness: 0.08,
    envMapIntensity: 0.75,
  });

  const tuftedLeather = new three.MeshStandardMaterial({
    color: 0xf3e4d6,
    map: leatherTex,
    roughness: 0.42,
    metalness: 0.04,
    envMapIntensity: 0.78,
  });

  // Kept for interface compatibility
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

  const palmFoliageMat = new three.MeshStandardMaterial({
    color: 0x1d4e32,
    roughness: 0.64,
    metalness: 0.02,
    side: three.DoubleSide,
    envMapIntensity: 0.38,
  });

  const brushedBrass = new three.MeshStandardMaterial({
    color: 0xe6bf65,
    metalness: 0.9,
    roughness: 0.2,
    envMapIntensity: 1.45,
    emissive: 0x3b2a08,
    emissiveIntensity: 0.14,
  });

  const wroughtIron = new three.MeshStandardMaterial({
    color: 0x1a1d20,
    metalness: 0.82,
    roughness: 0.34,
    envMapIntensity: 0.85,
  });

  // 8. High-Frequency 1024x1024 Natural Limestone Grain Bump & Roughness Maps (seamless on curved/GLB UVs)
  const limestoneBumpTex = makeTex(
    three,
    1024,
    (data, s) => {
      const inv = 1 / s;
      for (let y = 0; y < s; y += 1) {
        const v = y * inv;
        const strata = Math.sin(v * twoPi * 6.0) * 0.14;
        for (let x = 0; x < s; x += 1) {
          const u = x * inv;
          const grain =
            Math.sin((u * 38.0 + v * 29.0) * twoPi) * 0.24 +
            Math.cos((u * 83.0 - v * 71.0) * twoPi) * 0.16 +
            (((x * 37 ^ y * 97) & 31) - 15.5) * 0.02 +
            strata;
          const val = Math.max(70, Math.min(245, (158 + grain * 52) | 0));
          const idx = (y * s + x) * 4;
          data[idx] = val;
          data[idx + 1] = val;
          data[idx + 2] = val;
          data[idx + 3] = 255;
        }
      }
    },
    18,
    18,
    false,
    aniso
  );

  const limestoneRoughnessTex = makeTex(
    three,
    1024,
    (data, s) => {
      const inv = 1 / s;
      for (let y = 0; y < s; y += 1) {
        const v = y * inv;
        for (let x = 0; x < s; x += 1) {
          const u = x * inv;
          const mottle = Math.sin((u * 14.0 + v * 11.0) * twoPi) * 14;
          const pore = (((x * 19 + y * 53) & 15) - 7.5) * 2.4;
          const val = Math.max(110, Math.min(215, (152 + mottle + pore) | 0));
          const idx = (y * s + x) * 4;
          data[idx] = val;
          data[idx + 1] = val;
          data[idx + 2] = val;
          data[idx + 3] = 255;
        }
      }
    },
    18,
    18,
    false,
    aniso
  );

  // Luminous sunlit royal cream-limestone for rebuilt sharp exterior stairs, balustrades & portal casing
  const exteriorSandstone = new three.MeshStandardMaterial({
    color: 0xf4ead8,
    map: creamMarbleTex,
    bumpMap: limestoneBumpTex,
    bumpScale: 0.024,
    roughnessMap: limestoneRoughnessTex,
    roughness: 0.56,
    metalness: 0.04,
    envMapIntensity: 0.78,
  });

  const chandelierCrystal = new three.MeshStandardMaterial({
    color: 0xfff8eb,
    metalness: 0.45,
    roughness: 0.1,
    envMapIntensity: 1.8,
    emissive: 0xffe2a8,
    emissiveIntensity: 0.55,
  });

  const warmBulbEmissive = new three.MeshBasicMaterial({
    color: 0xffecc8,
  });

  const coveLightEmissive = new three.MeshBasicMaterial({
    color: 0xffe4b8,
  });

  const daylightGlass = new three.MeshBasicMaterial({
    color: 0xe6d4b5,
  });

  const limestoneExterior = new three.MeshStandardMaterial({
    color: 0x625a50,
    map: creamMarbleTex,
    roughness: 0.82,
    metalness: 0.03,
    envMapIntensity: 0.35,
  });

  // Baked MultiplyBlending contact shadow shader (premultipliedAlpha: true per WebGLState spec!)
  const contactShadowMat = new three.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: three.MultiplyBlending,
    premultipliedAlpha: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexShader: `
      attribute vec2 aShadowMeta;
      varying vec2 vUv;
      varying vec2 vMeta;
      void main() {
        vUv = uv * 2.0 - 1.0;
        vMeta = aShadowMeta;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec2 vMeta;
      void main() {
        // vMeta.x: 0.0 = radial circle (columns/side table), 1.0 = rounded rectangle (sofa/coffee table/stairs)
        // vMeta.y: darkness opacity (0.35..0.68)
        float dist;
        if (vMeta.x < 0.5) {
          dist = length(vUv);
        } else {
          vec2 d = max(abs(vUv) - vec2(0.45, 0.45), 0.0);
          dist = length(d) / 0.55;
        }
        float falloff = 1.0 - smoothstep(0.05, 1.0, dist);
        falloff = falloff * falloff;
        float a = clamp(falloff * vMeta.y, 0.0, 0.72);
        if (a < 0.004) discard;
        // Under premultiplied MultiplyBlending: Dst * (SrcRGB + 1 - SrcA) -> small warm umber SrcRGB deepens contact tint
        vec3 rgb = vec3(0.08, 0.055, 0.04) * a;
        gl_FragColor = vec4(rgb, a);
      }
    `,
  });

  const stencilControlledMaterials: THREE.Material[] = [
    creamMarbleWall,
    ivoryMolding,
    carraraMarble,
    inlaidFloorMarble,
    hardwoodFloorMat,
    persianCarpet,
    carvedWalnut,
    mahoganyDoorMat,
    tuftedLeather,
    velvetRose,
    velvetEmerald,
    palmFoliageMat,
    brushedBrass,
    wroughtIron,
    chandelierCrystal,
    warmBulbEmissive,
    coveLightEmissive,
    daylightGlass,
    contactShadowMat,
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

  const textures = [
    creamMarbleTex,
    carraraTex,
    inlaidFloorTex,
    carpetTex,
    walnutTex,
    doorPanelTex,
    leatherTex,
    limestoneBumpTex,
    limestoneRoughnessTex,
  ] as const;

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
    ivoryMolding,
    carraraMarble,
    inlaidFloorMarble,
    hardwoodFloorMat,
    persianCarpet,
    carvedWalnut,
    mahoganyDoorMat,
    tuftedLeather,
    velvetRose,
    velvetEmerald,
    palmFoliageMat,
    brushedBrass,
    exteriorSandstone,
    wroughtIron,
    chandelierCrystal,
    warmBulbEmissive,
    coveLightEmissive,
    daylightGlass,
    limestoneExterior,
    limestoneBumpTex,
    limestoneRoughnessTex,
    contactShadowMat,
    textures,
    stencilControlledMaterials,
    setInteriorStencilEnabled,
    dispose,
  };
}
