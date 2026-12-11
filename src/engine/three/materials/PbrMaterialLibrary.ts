import type * as THREE from 'three';
import type { ThreeQualityTier } from '@core/contracts/three-stage';
import type { ThreeNamespace } from '../loader';
import {
  createMansionInteriorMaterials,
  type MansionInteriorMaterialBundle,
} from './mansion-interior-materials';

export interface ExteriorMaterialSubset {
  readonly exteriorSandstone: THREE.Material;
  readonly carraraMarble: THREE.Material;
  readonly doorWoodMap: THREE.DataTexture;
  readonly limestoneNormalTex: THREE.DataTexture;
  readonly limestoneRoughnessTex: THREE.DataTexture;
  readonly limestoneAoTex: THREE.DataTexture;
  dispose(): void;
}

export interface PbrMaterialLibrary {
  acquireExteriorMaterials(): ExteriorMaterialSubset;
  releaseExteriorMaterials(): void;
  acquireInteriorBundle(): MansionInteriorMaterialBundle;
  releaseInteriorBundle(): void;
  acquireFrameTexture(imagePath: string): THREE.Texture;
  prebindFrameImage(imagePath: string, image: HTMLImageElement): THREE.Texture;
  releaseFrameTexture(imagePath: string): void;
  getInteriorBundleIfLoaded(): MansionInteriorMaterialBundle | null;
  populateProtectedSet(seen: Set<unknown>): void;
  disposeAll(): void;
}

function makeExtTex(
  three: ThreeNamespace,
  size: number,
  fill: (data: Uint8Array, s: number) => void,
  repX: number,
  repY: number,
  isSrgb: boolean,
  anisotropy: number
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
 * Zone-aware ref-counted PBR Material & Texture Library:
 * - Exterior loads only lightweight exterior limestone/sandstone/wood maps (disposed on hall entry).
 * - GRAND_HALL & ROOM_1..9 share a single procedural MansionInteriorMaterialBundle (zero duplicate 2K canvases).
 * - Room & hall photo-frame PNG textures are lazy-loaded & ref-counted per image path.
 */
export function createPbrMaterialLibrary(
  three: ThreeNamespace,
  qualityTier: ThreeQualityTier,
  maxAnisotropy = 4
): PbrMaterialLibrary {
  const aniso = Math.max(1, maxAnisotropy);
  const twoPi = Math.PI * 2;

  let exteriorBundle: ExteriorMaterialSubset | null = null;
  let exteriorRefCount = 0;

  let interiorBundle: MansionInteriorMaterialBundle | null = null;
  let interiorRefCount = 0;

  const texLoader = new three.TextureLoader();
  const frameTexEntries = new Map<
    string,
    { readonly tex: THREE.Texture; refs: number }
  >();

  function buildExteriorSubset(): ExteriorMaterialSubset {
    const texSize = qualityTier === 'performance' ? 128 : 256;
    const limestoneSize = qualityTier === 'performance' ? 1024 : 2048;

    const creamMarbleTex = makeExtTex(
      three,
      texSize,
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

    const doorWoodMap = makeExtTex(
      three,
      texSize,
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

    const carraraTex = makeExtTex(
      three,
      texSize,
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

    const sinX = new Float32Array(limestoneSize);
    const cosY = new Float32Array(limestoneSize);
    const sinFast = new Float32Array(limestoneSize);
    for (let i = 0; i < limestoneSize; i += 1) {
      const f = i / limestoneSize;
      sinX[i] = Math.sin(f * twoPi * 38.0);
      cosY[i] = Math.cos(f * twoPi * 71.0);
      sinFast[i] = Math.sin(f * twoPi * 11.0);
    }

    const heightBuf = new Float32Array(limestoneSize * limestoneSize);
    for (let y = 0; y < limestoneSize; y += 1) {
      const rowSin = sinFast[y]!;
      const rowCos = cosY[y]!;
      const yOff = y * limestoneSize;
      for (let x = 0; x < limestoneSize; x += 1) {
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

    const limestoneNormalTex = makeExtTex(
      three,
      limestoneSize,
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
            data[idx + 2] = ((nz * 0.5 + 0.5) * 255) | 0;
            data[idx + 3] = 255;
          }
        }
      },
      18,
      18,
      false,
      aniso
    );

    const limestoneRoughnessTex = makeExtTex(
      three,
      limestoneSize,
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

    const limestoneAoTex = makeExtTex(
      three,
      limestoneSize,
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

    const carraraMarble = new three.MeshStandardMaterial({
      color: 0xd8d1c5,
      map: carraraTex,
      roughness: 0.24,
      metalness: 0.04,
      envMapIntensity: 0.78,
    });

    return {
      exteriorSandstone,
      carraraMarble,
      doorWoodMap,
      limestoneNormalTex,
      limestoneRoughnessTex,
      limestoneAoTex,
      dispose(): void {
        creamMarbleTex.dispose();
        doorWoodMap.dispose();
        carraraTex.dispose();
        limestoneNormalTex.dispose();
        limestoneRoughnessTex.dispose();
        limestoneAoTex.dispose();
        exteriorSandstone.dispose();
        carraraMarble.dispose();
      },
    };
  }

  return {
    acquireExteriorMaterials(): ExteriorMaterialSubset {
      if (!exteriorBundle) {
        exteriorBundle = buildExteriorSubset();
      }
      exteriorRefCount += 1;
      return exteriorBundle;
    },
    releaseExteriorMaterials(): void {
      if (exteriorRefCount > 0) {
        exteriorRefCount -= 1;
      }
      if (exteriorRefCount === 0 && exteriorBundle) {
        exteriorBundle.dispose();
        exteriorBundle = null;
      }
    },
    acquireInteriorBundle(): MansionInteriorMaterialBundle {
      if (!interiorBundle) {
        interiorBundle = createMansionInteriorMaterials(three, qualityTier, aniso);
      }
      interiorRefCount += 1;
      return interiorBundle;
    },
    releaseInteriorBundle(): void {
      if (interiorRefCount > 0) {
        interiorRefCount -= 1;
      }
      if (interiorRefCount === 0 && interiorBundle) {
        interiorBundle.dispose();
        interiorBundle = null;
      }
    },
    acquireFrameTexture(imagePath: string): THREE.Texture {
      const existing = frameTexEntries.get(imagePath);
      if (existing) {
        existing.refs += 1;
        return existing.tex;
      }
      const tex = texLoader.load(imagePath);
      tex.colorSpace = three.SRGBColorSpace;
      tex.anisotropy = aniso;
      tex.minFilter = three.LinearMipmapLinearFilter;
      tex.magFilter = three.LinearFilter;
      frameTexEntries.set(imagePath, { tex, refs: 1 });
      return tex;
    },
    prebindFrameImage(imagePath: string, image: HTMLImageElement): THREE.Texture {
      const existing = frameTexEntries.get(imagePath);
      if (existing) {
        existing.tex.image = image;
        existing.tex.needsUpdate = true;
        return existing.tex;
      }
      const tex = new three.Texture(image);
      tex.colorSpace = three.SRGBColorSpace;
      tex.anisotropy = aniso;
      tex.minFilter = three.LinearMipmapLinearFilter;
      tex.magFilter = three.LinearFilter;
      tex.needsUpdate = true;
      frameTexEntries.set(imagePath, { tex, refs: 1 });
      return tex;
    },
    releaseFrameTexture(imagePath: string): void {
      const existing = frameTexEntries.get(imagePath);
      if (!existing) return;
      existing.refs -= 1;
      if (existing.refs <= 0) {
        existing.tex.dispose();
        frameTexEntries.delete(imagePath);
      }
    },
    getInteriorBundleIfLoaded: () => interiorBundle,
    populateProtectedSet(seen: Set<unknown>): void {
      if (exteriorBundle) {
        seen.add(exteriorBundle.exteriorSandstone);
        seen.add(exteriorBundle.carraraMarble);
        seen.add(exteriorBundle.doorWoodMap);
        seen.add(exteriorBundle.limestoneNormalTex);
        seen.add(exteriorBundle.limestoneRoughnessTex);
        seen.add(exteriorBundle.limestoneAoTex);
      }
      if (interiorBundle) {
        for (const t of interiorBundle.textures) {
          seen.add(t);
        }
        for (const m of interiorBundle.stencilControlledMaterials) {
          seen.add(m);
        }
        seen.add(interiorBundle.exteriorSandstone);
        seen.add(interiorBundle.limestoneExterior);
        seen.add(interiorBundle.limestoneBumpTex);
        seen.add(interiorBundle.limestoneNormalTex);
        seen.add(interiorBundle.limestoneRoughnessTex);
        seen.add(interiorBundle.limestoneAoTex);
      }
      for (const entry of frameTexEntries.values()) {
        seen.add(entry.tex);
      }
    },
    disposeAll(): void {
      if (exteriorBundle) {
        exteriorBundle.dispose();
        exteriorBundle = null;
      }
      exteriorRefCount = 0;
      if (interiorBundle) {
        interiorBundle.dispose();
        interiorBundle = null;
      }
      interiorRefCount = 0;
      for (const entry of frameTexEntries.values()) {
        entry.tex.dispose();
      }
      frameTexEntries.clear();
    },
  };
}
