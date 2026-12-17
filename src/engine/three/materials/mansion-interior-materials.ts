import type * as THREE from 'three';
import type { ThreeQualityTier } from '@core/contracts/three-stage';
import type { ThreeNamespace } from '../loader';

export interface MansionInteriorMaterialBundle {
  readonly creamMarbleWall: THREE.Material;
  readonly wainscotSilkIvory: THREE.Material;
  readonly suiteWallUpperMat: THREE.Material;
  readonly suiteCeilingMat: THREE.Material;
  readonly suiteWainscotMat: THREE.Material;
  readonly ivoryMolding: THREE.Material;
  readonly carraraMarble: THREE.Material;
  readonly brightStairMarble: THREE.Material;
  readonly temperedGlassRailingMat: THREE.Material;
  readonly photoFrameGlassMat: THREE.Material;
  readonly mirrorGoldBrass: THREE.Material;
  readonly inlaidFloorMarble: THREE.Material;
  readonly hardwoodFloorMat: THREE.Material;
  readonly persianCarpet: THREE.Material;
  readonly carvedWalnut: THREE.Material;
  readonly mahoganyDoorMat: THREE.Material;
  readonly royalGoldGateMat: THREE.Material;
  readonly mirrorSilverHardware: THREE.Material;
  readonly tuftedLeather: THREE.Material;
  readonly velvetRose: THREE.Material;
  readonly velvetEmerald: THREE.Material;
  readonly suiteVelvetSapphire: THREE.Material;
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
  readonly limestoneNormalTex: THREE.DataTexture;
  readonly limestoneRoughnessTex: THREE.DataTexture;
  readonly limestoneAoTex: THREE.DataTexture;
  readonly plasterNormalTex: THREE.DataTexture;
  readonly plasterRoughnessTex: THREE.DataTexture;
  readonly carpetNormalTex: THREE.DataTexture;
  readonly velvetNormalTex: THREE.DataTexture;
  readonly museumPictureWashMat: THREE.Material;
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
  const doorTexSize = 512;
  const twoPi = Math.PI * 2;
  const aniso = Math.max(1, maxAnisotropy);

  // 1. Eye-Soothing Warm Pearl-Ivory Venetian Plaster Wall Texture (#f2ece1..#f6f1e7, zero harsh white glare)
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
          data[idx] = (234 + t * 14) | 0;
          data[idx + 1] = (226 + t * 14) | 0;
          data[idx + 2] = (212 + t * 14) | 0;
          data[idx + 3] = 255;
        }
      }
    },
    3,
    2,
    true,
    aniso
  );

  // 1b. Venetian Lime-Plaster Relief Normal + Burnish Roughness Maps (256x256, < 4ms)
  const plasterSize = qualityTier === 'performance' ? 128 : 256;
  const plasterH = new Float32Array(plasterSize * plasterSize);
  for (let y = 0; y < plasterSize; y += 1) {
    const v = y / plasterSize;
    for (let x = 0; x < plasterSize; x += 1) {
      const u = x / plasterSize;
      const sweep1 = Math.sin((u * 4.0 + v * 1.5) * twoPi) * 0.28 + Math.cos((u * 7.0 - v * 5.0) * twoPi) * 0.2;
      const sweep2 = Math.sin((u * 13.0 + v * 11.0) * twoPi) * 0.14;
      const grit = ((((x * 374761393) ^ (y * 668265263)) & 15) - 7.5) * 0.015;
      plasterH[y * plasterSize + x] = 0.5 + sweep1 + sweep2 + grit;
    }
  }
  const plasterNormalTex = makeTex(
    three,
    plasterSize,
    (data, s) => {
      const strength = 0.85;
      for (let y = 0; y < s; y += 1) {
        const y0 = (y - 1 + s) % s;
        const y1 = (y + 1) % s;
        for (let x = 0; x < s; x += 1) {
          const x0 = (x - 1 + s) % s;
          const x1 = (x + 1) % s;
          const dX = (plasterH[y * s + x1]! - plasterH[y * s + x0]!) * strength;
          const dY = (plasterH[y1 * s + x]! - plasterH[y0 * s + x]!) * strength;
          const invLen = 1 / Math.hypot(-dX, -dY, 1);
          const idx = (y * s + x) * 4;
          data[idx] = ((-dX * invLen * 0.5 + 0.5) * 255) | 0;
          data[idx + 1] = ((-dY * invLen * 0.5 + 0.5) * 255) | 0;
          data[idx + 2] = ((invLen * 0.5 + 0.5) * 255) | 0;
          data[idx + 3] = 255;
        }
      }
    },
    3,
    2,
    false,
    aniso
  );
  const plasterRoughnessTex = makeTex(
    three,
    plasterSize,
    (data, s) => {
      for (let i = 0; i < s * s; i += 1) {
        const rough = Math.max(165, Math.min(220, Math.round(196 - (plasterH[i]! - 0.5) * 32)));
        const idx = i * 4;
        data[idx] = rough;
        data[idx + 1] = rough;
        data[idx + 2] = rough;
        data[idx + 3] = 255;
      }
    },
    3,
    2,
    false,
    aniso
  );

  // 1c. Hand-Knotted Silk-Wool Persian Rug Weave Normal Map + Velvet Pile Normal Map
  const carpetNormalTex = makeTex(
    three,
    128,
    (data, s) => {
      for (let y = 0; y < s; y += 1) {
        const v = (y / s) * twoPi * 32;
        for (let x = 0; x < s; x += 1) {
          const u = (x / s) * twoPi * 32;
          const dX = Math.cos(u) * 0.35;
          const dY = Math.cos(v) * 0.35;
          const invLen = 1 / Math.hypot(-dX, -dY, 1);
          const idx = (y * s + x) * 4;
          data[idx] = ((-dX * invLen * 0.5 + 0.5) * 255) | 0;
          data[idx + 1] = ((-dY * invLen * 0.5 + 0.5) * 255) | 0;
          data[idx + 2] = ((invLen * 0.5 + 0.5) * 255) | 0;
          data[idx + 3] = 255;
        }
      }
    },
    8,
    10,
    false,
    aniso
  );
  const velvetNormalTex = makeTex(
    three,
    128,
    (data, s) => {
      for (let y = 0; y < s; y += 1) {
        const v = (y / s) * 10;
        for (let x = 0; x < s; x += 1) {
          const u = (x / s) * 10;
          const fx = (u % 1) - 0.5;
          const fy = (v % 1) - 0.5;
          const tuft = Math.exp(-(fx * fx + fy * fy) * 16.0);
          const dX = -fx * tuft * 1.4;
          const dY = -fy * tuft * 1.4;
          const invLen = 1 / Math.hypot(-dX, -dY, 1);
          const idx = (y * s + x) * 4;
          data[idx] = ((-dX * invLen * 0.5 + 0.5) * 255) | 0;
          data[idx + 1] = ((-dY * invLen * 0.5 + 0.5) * 255) | 0;
          data[idx + 2] = ((invLen * 0.5 + 0.5) * 255) | 0;
          data[idx + 3] = 255;
        }
      }
    },
    2,
    2,
    false,
    aniso
  );

  // 2. Polished Cream Marble Tile Floor Texture (512x512 tiled 7x9 for fast CPU/GPU load)
  const inlaidFloorTex = makeTex(
    three,
    512,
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
            // Subtle warm stone grout hairline
            data[idx] = 204;
            data[idx + 1] = 190;
            data[idx + 2] = 168;
            data[idx + 3] = 255;
          } else if (
            (edge > 0.036 && edge < 0.068) ||
            (diamond > 0.395 && diamond < 0.435)
          ) {
            // Soft champagne-gold geometric tile border inlay
            const borderTone = (216 - veinSoft * 12) | 0;
            data[idx] = borderTone + 10;
            data[idx + 1] = borderTone - 4;
            data[idx + 2] = borderTone - 24;
            data[idx + 3] = 255;
          } else {
            // Bright luminous Calacatta pearl-ivory marble slab with delicate warm veins
            data[idx] = (252 - veinSoft * 15) | 0;
            data[idx + 1] = (247 - veinSoft * 16) | 0;
            data[idx + 2] = (238 - veinSoft * 18) | 0;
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

  // 3. High-Detail Crimson, Navy & Gold Persian Carpet Texture (512x512 crisp woven motif)
  const carpetTex = makeTex(
    three,
    512,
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

  // 5. Photorealistic Carved Satin-Silver Interior Door Texture + Brushed Gold Gate Texture + Normal/Roughness/Metalness Maps
  const doorHeightBuf = new Float32Array(doorTexSize * doorTexSize);
  const doorGoldData = new Uint8Array(doorTexSize * doorTexSize * 4);
  const doorPanelTex = makeTex(
    three,
    doorTexSize,
    (data, s) => {
      const inv = 1 / s;
      for (let y = 0; y < s; y += 1) {
        const v = y * inv;
        const inUpperPanelY = v > 0.48 && v < 0.89;
        const inLowerPanelY = v > 0.07 && v < 0.4;
        const dyU = Math.min(v - 0.48, 0.89 - v);
        const dyL = Math.min(v - 0.07, 0.4 - v);
        for (let x = 0; x < s; x += 1) {
          const u = x * inv;
          // Fine vertical brushed-metal micro-grain across satin silver & brushed gold
          const brushFine = Math.sin(u * twoPi * 115.0 + Math.sin(v * twoPi * 4.0) * 0.45) * 0.5 + 0.5;
          const brushBroad = Math.sin(u * twoPi * 19.0 + Math.cos(v * twoPi * 2.0) * 0.35) * 0.5 + 0.5;
          const grain = (((x * 19 + y * 37) & 15) - 7.5) * 0.004;
          const inPanelX = u > 0.14 && u < 0.86;
          const dx = Math.min(u - 0.14, 0.86 - u);
          const idx = (y * s + x) * 4;

          let tone = 0.96 + brushFine * 0.045 + brushBroad * 0.035 + grain;
          let height = 0.58 + brushFine * 0.05 + brushBroad * 0.04;
          let isFillet = false;

          if (inPanelX && (inUpperPanelY || inLowerPanelY)) {
            const minEdge = Math.min(dx, inUpperPanelY ? dyU : dyL);
            if (minEdge < 0.022) {
              tone *= 0.64;
              height = 0.12;
            } else if (minEdge < 0.036) {
              isFillet = true;
              height = 0.88;
            } else if (minEdge < 0.072) {
              tone *= 1.07;
              height = 0.46 + ((minEdge - 0.036) / 0.036) * 0.36;
            } else {
              tone *= 0.92;
              height = 0.78;
            }
          }

          doorHeightBuf[y * s + x] = height;

          if (isFillet) {
            data[idx] = 240;
            data[idx + 1] = 244;
            data[idx + 2] = 249;
            doorGoldData[idx] = 248;
            doorGoldData[idx + 1] = 224;
            doorGoldData[idx + 2] = 148;
          } else {
            data[idx] = Math.max(0, Math.min(255, ((210 + brushFine * 14) * tone) | 0));
            data[idx + 1] = Math.max(0, Math.min(255, ((215 + brushFine * 14) * tone) | 0));
            data[idx + 2] = Math.max(0, Math.min(255, ((222 + brushFine * 14) * tone) | 0));
            doorGoldData[idx] = Math.max(0, Math.min(255, ((216 + brushFine * 18) * tone) | 0));
            doorGoldData[idx + 1] = Math.max(0, Math.min(255, ((176 + brushFine * 15) * tone) | 0));
            doorGoldData[idx + 2] = Math.max(0, Math.min(255, ((76 + brushFine * 10) * tone) | 0));
          }
          data[idx + 3] = 255;
          doorGoldData[idx + 3] = 255;
        }
      }
    },
    1,
    1,
    true,
    aniso
  );

  const goldGateTex = new three.DataTexture(doorGoldData, doorTexSize, doorTexSize, three.RGBAFormat);
  goldGateTex.wrapS = three.RepeatWrapping;
  goldGateTex.wrapT = three.RepeatWrapping;
  goldGateTex.minFilter = three.LinearMipmapLinearFilter;
  goldGateTex.magFilter = three.LinearFilter;
  goldGateTex.anisotropy = Math.max(1, aniso);
  goldGateTex.generateMipmaps = true;
  goldGateTex.colorSpace = three.SRGBColorSpace;
  goldGateTex.needsUpdate = true;

  const doorPanelNormalTex = makeTex(
    three,
    doorTexSize,
    (data, s) => {
      const strength = 3.2;
      for (let y = 0; y < s; y += 1) {
        const y0 = Math.max(0, y - 1);
        const y1 = Math.min(s - 1, y + 1);
        for (let x = 0; x < s; x += 1) {
          const x0 = Math.max(0, x - 1);
          const x1 = Math.min(s - 1, x + 1);
          const dX = (doorHeightBuf[y * s + x1]! - doorHeightBuf[y * s + x0]!) * strength;
          const dY = (doorHeightBuf[y1 * s + x]! - doorHeightBuf[y0 * s + x]!) * strength;
          const invLen = 1 / Math.hypot(-dX, -dY, 1);
          const idx = (y * s + x) * 4;
          data[idx] = ((-dX * invLen * 0.5 + 0.5) * 255) | 0;
          data[idx + 1] = ((-dY * invLen * 0.5 + 0.5) * 255) | 0;
          data[idx + 2] = ((invLen * 0.5 + 0.5) * 255) | 0;
          data[idx + 3] = 255;
        }
      }
    },
    1,
    1,
    false,
    aniso
  );

  const doorPanelRoughnessTex = makeTex(
    three,
    doorTexSize,
    (data, s) => {
      for (let i = 0; i < s * s; i += 1) {
        const h = doorHeightBuf[i]!;
        const rough = h > 0.84 ? 64 : h < 0.25 ? 164 : Math.round(70 + (1 - h) * 38);
        const idx = i * 4;
        data[idx] = rough;
        data[idx + 1] = rough;
        data[idx + 2] = rough;
        data[idx + 3] = 255;
      }
    },
    1,
    1,
    false,
    aniso
  );

  const doorPanelMetalTex = makeTex(
    three,
    doorTexSize,
    (data, s) => {
      for (let i = 0; i < s * s; i += 1) {
        const h = doorHeightBuf[i]!;
        const met = h < 0.25 ? 148 : 228;
        const idx = i * 4;
        data[idx] = met;
        data[idx + 1] = met;
        data[idx + 2] = met;
        data[idx + 3] = 255;
      }
    },
    1,
    1,
    false,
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

  // Shade 1: Luminous Pearl-Alabaster Venetian Plaster (#f6f2eb) for upper Grand Hall & Suite walls
  const creamMarbleWall = new three.MeshStandardMaterial({
    color: 0xf6f2eb,
    map: creamMarbleTex,
    normalMap: plasterNormalTex,
    normalScale: new three.Vector2(0.24, 0.24),
    roughnessMap: plasterRoughnessTex,
    roughness: 0.76,
    metalness: 0.02,
    envMapIntensity: 0.56,
  });

  // Shade 2: Warm Cream-Ivory Recessed Wainscoting & Arch Niches (#ebe3d6)
  const wainscotSilkIvory = new three.MeshStandardMaterial({
    color: 0xebe3d6,
    map: creamMarbleTex,
    normalMap: plasterNormalTex,
    normalScale: new three.Vector2(0.18, 0.18),
    roughness: 0.70,
    metalness: 0.02,
    envMapIntensity: 0.56,
  });

  // Shade 1 (Suites): Luminous Pearl-Alabaster Venetian Silk-Plaster (#f6f2eb)
  const suiteWallUpperMat = new three.MeshStandardMaterial({
    color: 0xf6f2eb,
    map: creamMarbleTex,
    normalMap: plasterNormalTex,
    normalScale: new three.Vector2(0.26, 0.26),
    roughnessMap: plasterRoughnessTex,
    roughness: 0.76,
    metalness: 0.02,
    envMapIntensity: 0.56,
  });

  // Shade 4: Bright Luminous Soft White Coffered Ceiling (#f8f6f2)
  const suiteCeilingMat = new three.MeshStandardMaterial({
    color: 0xf8f6f2,
    roughness: 0.78,
    metalness: 0.01,
    envMapIntensity: 0.62,
    emissive: 0x3b352c,
    emissiveIntensity: 0.14,
  });

  // Multi-Shade Warm Cream-Ivory Lower Suite Wainscoting (#ebe3d6)
  const suiteWainscotMat = new three.MeshStandardMaterial({
    color: 0xebe3d6,
    map: creamMarbleTex,
    normalMap: plasterNormalTex,
    normalScale: new three.Vector2(0.20, 0.20),
    roughness: 0.66,
    metalness: 0.03,
    envMapIntensity: 0.62,
  });

  // Shade 3: Warm Champagne-Sand Moldings, Dado Rails & Cornices (#dfd3bf)
  const ivoryMolding = new three.MeshStandardMaterial({
    color: 0xdfd3bf,
    map: creamMarbleTex,
    roughness: 0.52,
    metalness: 0.03,
    envMapIntensity: 0.72,
  });

  // Honed Travertine/Calacatta Baseboard Plinths & Columns (#ded4c3, roughness 0.24)
  const carraraMarble = new three.MeshStandardMaterial({
    color: 0xded4c3,
    map: carraraTex,
    roughness: 0.24,
    metalness: 0.04,
    envMapIntensity: 0.85,
  });

  // Radiant Pearl-White Thassos Marble (#f8f5ee, roughness 0.15, clearcoat 0.7) for Staircases
  const brightStairMarble = new three.MeshPhysicalMaterial({
    color: 0xf8f5ee,
    map: carraraTex,
    roughness: 0.15,
    metalness: 0.03,
    clearcoat: 0.7,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.48,
  });

  // Shining Architectural Single-Pass Tempered Glass Balustrade Panels (zero transmission extra pass)
  const temperedGlassRailingMat = new three.MeshPhysicalMaterial({
    color: 0xdff3ec,
    roughness: 0.04,
    metalness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 0.96,
    transparent: true,
    opacity: 0.25,
    depthWrite: false,
    side: three.DoubleSide,
    envMapIntensity: 2.1,
  });

  const photoFrameGlassMat = new three.MeshPhysicalMaterial({
    color: 0xf6fafb,
    roughness: 0.08,
    metalness: 0.03,
    clearcoat: 0.45,
    clearcoatRoughness: 0.08,
    reflectivity: 0.85,
    transparent: true,
    opacity: 0.11,
    depthWrite: false,
    envMapIntensity: 0.95,
  });

  const mirrorGoldBrass = new three.MeshStandardMaterial({
    color: 0xf6d57e,
    metalness: 0.95,
    roughness: 0.12,
    envMapIntensity: 1.95,
    emissive: 0x3b2a08,
    emissiveIntensity: 0.18,
  });

  // Luminous Calacatta Cream-Ivory Marble Floor (brighter, roughness 0.20, balanced glare-free sheen)
  const inlaidFloorMarble = new three.MeshPhysicalMaterial({
    color: 0xffffff,
    map: inlaidFloorTex,
    roughness: 0.20,
    metalness: 0.04,
    clearcoat: 0.50,
    clearcoatRoughness: 0.14,
    envMapIntensity: 0.90,
  });

  // Bright Luminous Honey-Ivory Hardwood Parquet Floor inside Suites
  const hardwoodFloorMat = new three.MeshPhysicalMaterial({
    color: 0xefd9be,
    map: walnutTex,
    roughness: 0.24,
    metalness: 0.04,
    clearcoat: 0.30,
    clearcoatRoughness: 0.18,
    envMapIntensity: 0.78,
  });

  const persianCarpet = new three.MeshStandardMaterial({
    color: 0xf8f0e4,
    map: carpetTex,
    normalMap: carpetNormalTex,
    normalScale: new three.Vector2(0.42, 0.42),
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.24,
  });

  const carvedWalnut = new three.MeshStandardMaterial({
    color: 0xf5e2d2,
    map: walnutTex,
    roughness: 0.34,
    metalness: 0.06,
    envMapIntensity: 0.72,
  });

  // Interior Room Doors: Light Brushed Champagne-Silver / Satin Platinum PBR (#d7dce2)
  const mahoganyDoorMat = new three.MeshPhysicalMaterial({
    color: 0xffffff,
    map: doorPanelTex,
    normalMap: doorPanelNormalTex,
    normalScale: new three.Vector2(0.55, 0.55),
    roughnessMap: doorPanelRoughnessTex,
    roughness: 0.34,
    metalnessMap: doorPanelMetalTex,
    metalness: 0.84,
    clearcoat: 0.22,
    clearcoatRoughness: 0.22,
    envMapIntensity: 0.88,
  });

  // Main Mansion Entrance Double Gate: Luminous Royal Brushed Gold PBR (#d8b24c)
  const royalGoldGateMat = new three.MeshPhysicalMaterial({
    color: 0xffffff,
    map: goldGateTex,
    normalMap: doorPanelNormalTex,
    normalScale: new three.Vector2(0.55, 0.55),
    roughnessMap: doorPanelRoughnessTex,
    roughness: 0.28,
    metalnessMap: doorPanelMetalTex,
    metalness: 0.92,
    clearcoat: 0.28,
    clearcoatRoughness: 0.18,
    envMapIntensity: 0.96,
  });

  const mirrorSilverHardware = new three.MeshStandardMaterial({
    color: 0xe6ebf2,
    metalness: 0.90,
    roughness: 0.16,
    envMapIntensity: 1.45,
  });

  const tuftedLeather = new three.MeshStandardMaterial({
    color: 0xf3e4d6,
    map: leatherTex,
    bumpMap: leatherTex,
    bumpScale: 0.015,
    roughness: 0.4,
    metalness: 0.04,
    envMapIntensity: 0.82,
  });

  const velvetRose = new three.MeshPhysicalMaterial({
    color: 0x7b2830,
    normalMap: velvetNormalTex,
    normalScale: new three.Vector2(0.32, 0.32),
    roughness: 0.84,
    metalness: 0.02,
    sheen: 0.92,
    sheenRoughness: 0.62,
    sheenColor: new three.Color(0xf5d6b8),
    envMapIntensity: 0.46,
  });

  const velvetEmerald = new three.MeshPhysicalMaterial({
    color: 0x164c50,
    normalMap: velvetNormalTex,
    normalScale: new three.Vector2(0.35, 0.35),
    roughness: 0.82,
    metalness: 0.02,
    sheen: 0.92,
    sheenRoughness: 0.62,
    sheenColor: new three.Color(0xf5d6b8),
    envMapIntensity: 0.48,
  });

  const suiteVelvetSapphire = new three.MeshPhysicalMaterial({
    color: 0x1e437a,
    normalMap: velvetNormalTex,
    normalScale: new three.Vector2(0.32, 0.32),
    roughness: 0.78,
    metalness: 0.02,
    sheen: 0.92,
    sheenRoughness: 0.6,
    sheenColor: new three.Color(0xb8d4f8),
    envMapIntensity: 0.56,
  });

  const palmFoliageMat = new three.MeshStandardMaterial({
    color: 0x1d4e32,
    roughness: 0.64,
    metalness: 0.02,
    side: three.DoubleSide,
    envMapIntensity: 0.38,
  });

  // Brushed Champagne-Gold Trim (#d4af37)
  const brushedBrass = new three.MeshStandardMaterial({
    color: 0xd4af37,
    metalness: 0.85,
    roughness: 0.25,
    envMapIntensity: 1.25,
    emissive: 0x3b2a08,
    emissiveIntensity: 0.08,
  });

  const wroughtIron = new three.MeshStandardMaterial({
    color: 0x1a1d20,
    metalness: 0.82,
    roughness: 0.34,
    envMapIntensity: 0.85,
  });

  // 8. Crisp 512x512 Tiled Carved Limestone Grain + Tangent-Space Normal + Cavity AO + Roughness Maps (16x faster boot/upload)
  const limestoneTexSize = 512;
  const sinX = new Float32Array(limestoneTexSize);
  const cosY = new Float32Array(limestoneTexSize);
  const sinFast = new Float32Array(limestoneTexSize);
  for (let i = 0; i < limestoneTexSize; i += 1) {
    const f = i / limestoneTexSize;
    sinX[i] = Math.sin(f * twoPi * 38.0);
    cosY[i] = Math.cos(f * twoPi * 71.0);
    sinFast[i] = Math.sin(f * twoPi * 11.0);
  }

  const heightBuf = new Float32Array(limestoneTexSize * limestoneTexSize);
  for (let y = 0; y < limestoneTexSize; y += 1) {
    const rowSin = sinFast[y]!;
    const rowCos = cosY[y]!;
    const yOff = y * limestoneTexSize;
    for (let x = 0; x < limestoneTexSize; x += 1) {
      const micro = ((x * 73856093) ^ (y * 19349663)) & 31;
      const h =
        0.5 +
        sinX[x]! * 0.14 +
        rowCos * 0.1 +
        rowSin * 0.08 +
        (micro - 15.5) * 0.011;
      heightBuf[yOff + x] = h < 0 ? 0 : h > 1 ? 1 : h;
    }
  }

  const limestoneBumpTex = makeTex(
    three,
    limestoneTexSize,
    (data, s) => {
      for (let i = 0; i < s * s; i += 1) {
        const val = (heightBuf[i]! * 255) | 0;
        const idx = i * 4;
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
        data[idx + 3] = 255;
      }
    },
    18,
    18,
    false,
    aniso
  );

  const limestoneNormalTex = makeTex(
    three,
    limestoneTexSize,
    (data, s) => {
      const mask = s - 1;
      const strength = 2.6;
      for (let y = 0; y < s; y += 1) {
        const ym = ((y - 1) & mask) * s;
        const yp = ((y + 1) & mask) * s;
        const yc = y * s;
        for (let x = 0; x < s; x += 1) {
          const xm = (x - 1) & mask;
          const xp = (x + 1) & mask;
          const dx = (heightBuf[yc + xp]! - heightBuf[yc + xm]!) * strength;
          const dy = (heightBuf[yp + x]! - heightBuf[ym + x]!) * strength;
          const nz = 1 / Math.hypot(-dx, -dy, 1);
          const idx = (yc + x) * 4;
          data[idx] = (((-dx * nz) * 0.5 + 0.5) * 255) | 0;
          data[idx + 1] = (((-dy * nz) * 0.5 + 0.5) * 255) | 0;
          data[idx + 2] = (((nz) * 0.5 + 0.5) * 255) | 0;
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
    limestoneTexSize,
    (data, s) => {
      for (let i = 0; i < s * s; i += 1) {
        const val = Math.max(115, Math.min(220, (195 - heightBuf[i]! * 68) | 0));
        const idx = i * 4;
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
        data[idx + 3] = 255;
      }
    },
    18,
    18,
    false,
    aniso
  );

  const limestoneAoTex = makeTex(
    three,
    limestoneTexSize,
    (data, s) => {
      for (let i = 0; i < s * s; i += 1) {
        const val = Math.max(145, Math.min(255, (182 + heightBuf[i]! * 73) | 0));
        const idx = i * 4;
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
        data[idx + 3] = 255;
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
    normalMap: limestoneNormalTex,
    normalScale: new three.Vector2(0.45, 0.45),
    aoMap: limestoneAoTex,
    aoMapIntensity: 0.65,
    roughnessMap: limestoneRoughnessTex,
    roughness: 0.56,
    metalness: 0.04,
    envMapIntensity: 0.78,
  });

  const chandelierCrystal = new three.MeshPhysicalMaterial({
    color: 0xfff8eb,
    metalness: 0.2,
    roughness: 0.08,
    ior: 1.52,
    clearcoat: 0.85,
    clearcoatRoughness: 0.06,
    reflectivity: 0.9,
    transparent: true,
    opacity: 0.88,
    envMapIntensity: 1.55,
    emissive: 0xffe0a2,
    emissiveIntensity: 0.24,
  });

  const warmBulbEmissive = new three.MeshBasicMaterial({
    color: 0xf4dca8,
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

  const museumPictureWashMat = new three.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: three.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      void main() {
        float dx = (vUv.x - 0.5) * 2.0;
        float dy = 1.0 - vUv.y;
        float coneW = mix(0.32, 0.95, clamp(dy, 0.0, 1.0));
        float horiz = 1.0 - smoothstep(0.1, coneW, abs(dx));
        float vert = smoothstep(0.0, 0.14, dy) * (1.0 - smoothstep(0.25, 1.0, dy));
        float a = horiz * vert * 0.14;
        if (a < 0.003) discard;
        gl_FragColor = vec4(1.0, 0.88, 0.65, a);
      }
    `,
  });

  const stencilControlledMaterials: THREE.Material[] = [
    creamMarbleWall,
    wainscotSilkIvory,
    suiteWallUpperMat,
    suiteCeilingMat,
    suiteWainscotMat,
    ivoryMolding,
    carraraMarble,
    brightStairMarble,
    temperedGlassRailingMat,
    photoFrameGlassMat,
    mirrorGoldBrass,
    inlaidFloorMarble,
    hardwoodFloorMat,
    persianCarpet,
    carvedWalnut,
    mahoganyDoorMat,
    royalGoldGateMat,
    mirrorSilverHardware,
    tuftedLeather,
    velvetRose,
    velvetEmerald,
    suiteVelvetSapphire,
    palmFoliageMat,
    brushedBrass,
    wroughtIron,
    chandelierCrystal,
    warmBulbEmissive,
    coveLightEmissive,
    daylightGlass,
    museumPictureWashMat,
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
    plasterNormalTex,
    plasterRoughnessTex,
    carpetNormalTex,
    velvetNormalTex,
    carraraTex,
    inlaidFloorTex,
    carpetTex,
    walnutTex,
    doorPanelTex,
    goldGateTex,
    doorPanelNormalTex,
    doorPanelRoughnessTex,
    doorPanelMetalTex,
    leatherTex,
    limestoneBumpTex,
    limestoneNormalTex,
    limestoneRoughnessTex,
    limestoneAoTex,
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
    wainscotSilkIvory,
    suiteWallUpperMat,
    suiteCeilingMat,
    suiteWainscotMat,
    ivoryMolding,
    carraraMarble,
    brightStairMarble,
    temperedGlassRailingMat,
    photoFrameGlassMat,
    mirrorGoldBrass,
    inlaidFloorMarble,
    hardwoodFloorMat,
    persianCarpet,
    carvedWalnut,
    mahoganyDoorMat,
    royalGoldGateMat,
    mirrorSilverHardware,
    tuftedLeather,
    velvetRose,
    velvetEmerald,
    suiteVelvetSapphire,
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
    limestoneNormalTex,
    limestoneRoughnessTex,
    limestoneAoTex,
    plasterNormalTex,
    plasterRoughnessTex,
    carpetNormalTex,
    velvetNormalTex,
    museumPictureWashMat,
    contactShadowMat,
    textures,
    stencilControlledMaterials,
    setInteriorStencilEnabled,
    dispose,
  };
}
