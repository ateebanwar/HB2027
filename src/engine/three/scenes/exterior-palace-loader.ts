import type * as THREE from 'three';
import { SHARED_MOON_SKY_CONFIG } from '@core/contracts/stargazing-room';
import { loadThreeLoaders, type ThreeNamespace } from '../loader';
import type { ExteriorMaterialSubset } from '../materials/PbrMaterialLibrary';
import type { MansionInteriorMaterialBundle } from '../materials/mansion-interior-materials';
import { mergeStaticGeometries, type MergeGeometryPart } from '../utils/geometry-merge';
import { createCelestialSkyBundle } from './rooms/celestial-sky-builder';

export interface ExteriorPalaceHandle {
  readonly group: THREE.Group;
  readonly sunLight: THREE.DirectionalLight;
  readonly glbSizeMeters: readonly [number, number, number];
  readonly glbBoundingRadius: number;
  readonly portalZ: number;
  readonly groundForecourtY: number;
  readonly carvedTriangleCount: number;
  getWalkableObjects(): THREE.Object3D[];
  getClosedDoorBlocker(): THREE.Object3D;
  getGateHitMeshes(): THREE.Object3D[];
  setDoorOpenProgress(progress: number): void;
  setPortalStencilActive(active: boolean): void;
  setExteriorStenciled(enabled: boolean): void;
  setExteriorVisible(visible: boolean): void;
  setInteriorLightAttenuation(attenuation01: number): void;
  update(elapsedSec: number): void;
  dispose(): void;
}

const TARGET_EXTERIOR_WIDTH_M = 42.0;
const PORCH_TERRACE_OFFSET_M = 2.84;

function fractSeed(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function makeProceduralTexture(
  three: ThreeNamespace,
  size: number,
  repeatX: number,
  repeatY: number,
  srgb: boolean,
  painter: (data: Uint8Array, s: number) => void,
  anisotropy = 4
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  painter(data, size);
  const tex = new three.DataTexture(data, size, size, three.RGBAFormat);
  tex.wrapS = three.RepeatWrapping;
  tex.wrapT = three.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = srgb ? three.SRGBColorSpace : three.NoColorSpace;
  tex.magFilter = three.LinearFilter;
  tex.minFilter = three.LinearMipmapLinearFilter;
  tex.anisotropy = Math.max(1, anisotropy);
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function createGrassTuftGeometry(three: ThreeNamespace): THREE.BufferGeometry {
  // Multi-segment tapered curved 3D grass tuft (3 arched blades x 4 vertical segments = 21 tris/tuft)
  // Includes per-vertex root-to-tip linear RGB color gradient (#182912 root -> #5c823b tip)
  const bladeCount = 3;
  const segs = 4;
  const trisPerBlade = segs * 2 - 1;
  const totalVerts = bladeCount * trisPerBlade * 3;
  const triPos = new Float32Array(totalVerts * 3);
  const triNorm = new Float32Array(totalVerts * 3);
  const triCol = new Float32Array(totalVerts * 3);

  const cRoot = [0.008, 0.022, 0.005] as const;
  const cMid = [0.045, 0.095, 0.02] as const;
  const cTip = [0.105, 0.195, 0.038] as const;
  let ptr = 0;

  const pushVert = (
    px: number,
    py: number,
    pz: number,
    nx: number,
    ny: number,
    nz: number,
    tH: number
  ) => {
    triPos[ptr] = px;
    triPos[ptr + 1] = py;
    triPos[ptr + 2] = pz;
    triNorm[ptr] = nx;
    triNorm[ptr + 1] = ny;
    triNorm[ptr + 2] = nz;
    if (tH < 0.5) {
      const k = tH * 2;
      triCol[ptr] = cRoot[0] + (cMid[0] - cRoot[0]) * k;
      triCol[ptr + 1] = cRoot[1] + (cMid[1] - cRoot[1]) * k;
      triCol[ptr + 2] = cRoot[2] + (cMid[2] - cRoot[2]) * k;
    } else {
      const k = (tH - 0.5) * 2;
      triCol[ptr] = cMid[0] + (cTip[0] - cMid[0]) * k;
      triCol[ptr + 1] = cMid[1] + (cTip[1] - cMid[1]) * k;
      triCol[ptr + 2] = cMid[2] + (cTip[2] - cMid[2]) * k;
    }
    ptr += 3;
  };

  for (let b = 0; b < bladeCount; b += 1) {
    const yaw = (b * Math.PI * 2) / bladeCount + 0.25;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const maxH = 0.28 + b * 0.035;
    const baseHalfW = 0.034;
    const totalLean = 0.09 + b * 0.028;

    for (let s = 0; s < segs; s += 1) {
      const t0 = s / segs;
      const t1 = (s + 1) / segs;
      const w0 = baseHalfW * (1 - t0 * 0.88);
      const w1 = baseHalfW * (1 - t1 * 0.88);
      const y0 = t0 * maxH;
      const y1 = t1 * maxH;
      const arc0 = t0 * t0 * totalLean;
      const arc1 = t1 * t1 * totalLean;
      const nx = sinY * 0.28;
      const ny = 0.94;
      const nz = cosY * 0.28;

      const ax = -w0 * cosY + sinY * arc0;
      const az = w0 * sinY + cosY * arc0;
      const bx = w0 * cosY + sinY * arc0;
      const bz = -w0 * sinY + cosY * arc0;

      if (s === segs - 1) {
        const tx = sinY * arc1;
        const tz = cosY * arc1;
        pushVert(ax, y0, az, nx, ny, nz, t0);
        pushVert(bx, y0, bz, nx, ny, nz, t0);
        pushVert(tx, y1, tz, nx, ny, nz, t1);
      } else {
        const cx = -w1 * cosY + sinY * arc1;
        const cz = w1 * sinY + cosY * arc1;
        const dx = w1 * cosY + sinY * arc1;
        const dz = -w1 * sinY + cosY * arc1;
        pushVert(ax, y0, az, nx, ny, nz, t0);
        pushVert(bx, y0, bz, nx, ny, nz, t0);
        pushVert(cx, y1, cz, nx, ny, nz, t1);
        pushVert(bx, y0, bz, nx, ny, nz, t0);
        pushVert(dx, y1, dz, nx, ny, nz, t1);
        pushVert(cx, y1, cz, nx, ny, nz, t1);
      }
    }
  }

  const geo = new three.BufferGeometry();
  geo.setAttribute('position', new three.BufferAttribute(triPos, 3));
  geo.setAttribute('normal', new three.BufferAttribute(triNorm, 3));
  geo.setAttribute('color', new three.BufferAttribute(triCol, 3));
  return geo;
}

/**
 * Strips baked opaque doorway triangles inside `exterior.glb`'s central portico arch opening
 * so the real stone archway becomes a true physical passage into the bright mansion hall.
 */
function carveExteriorMainArchway(
  three: ThreeNamespace,
  root: THREE.Object3D
): number {
  let removedTriangles = 0;
  const v0 = new three.Vector3();
  const v1 = new three.Vector3();
  const v2 = new three.Vector3();

  root.updateMatrixWorld(true);

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;

    const geo = mesh.geometry;
    const pos = geo.getAttribute('position');
    if (!pos) return;

    const matWorld = mesh.matrixWorld;
    const index = geo.getIndex();

    if (index) {
      const src = index.array;
      const kept: number[] = [];
      let localRemoved = 0;
      for (let i = 0; i < src.length; i += 3) {
        const i0 = src[i]!;
        const i1 = src[i + 1]!;
        const i2 = src[i + 2]!;
        v0.fromBufferAttribute(pos, i0).applyMatrix4(matWorld);
        v1.fromBufferAttribute(pos, i1).applyMatrix4(matWorld);
        v2.fromBufferAttribute(pos, i2).applyMatrix4(matWorld);

        const cx = (v0.x + v1.x + v2.x) / 3;
        const cy = (v0.y + v1.y + v2.y) / 3;
        const cz = (v0.z + v1.z + v2.z) / 3;

        const springY = 4.55;
        const apexY = 6.84;
        const halfBaseW = 1.98;
        const archMaxHalfW =
          cy <= springY
            ? halfBaseW
            : halfBaseW *
                Math.sqrt(Math.max(0, 1 - Math.pow((cy - springY) / (apexY - springY), 2))) +
              0.08;

        const insideDoorCutout =
          cz >= 2.15 &&
          cy >= -0.08 &&
          cy <= apexY &&
          ((cz <= 3.26 && Math.abs(cx) <= halfBaseW + 0.16) ||
            (cz <= 3.65 && Math.abs(cx) <= archMaxHalfW));

        // Also remove hollow interior-intruding GLB backfaces inside the enclosed hall footprint
        // (completely invisible from exterior lawn, preventing backface bleed during stencil handoff).
        const insideHallCavity =
          cz >= -16.8 &&
          cz <= 2.48 &&
          cy >= -0.2 &&
          cy <= 9.2 &&
          Math.abs(cx) <= 11.4;

        // Strip blurry AI-generated front entrance staircase inside exterior.glb so razor-sharp
        // procedural limestone & Carrara marble stairs replace it flush against the portico terrace.
        const insideFrontStairCutout =
          cz >= 6.85 &&
          cz <= 14.6 &&
          Math.abs(cx) <= 4.35 &&
          cy <= 1.28;

        if (insideDoorCutout || insideHallCavity || insideFrontStairCutout) {
          localRemoved += 1;
          removedTriangles += 1;
        } else {
          kept.push(i0, i1, i2);
        }
      }

      if (localRemoved > 0) {
        geo.setIndex(kept);
        geo.computeBoundingSphere();
      }
    }
  });

  return removedTriangles;
}

/**
 * Loads `/models/exterior.glb`, normalizes to 42m palace width with porch threshold at Y = 0.0m
 * (forecourt lawn grounded cleanly at Y = -2.84m), carves out the central main doorway mesh,
 * and installs full-scale carved mahogany & liquid-gold double doors flush inside the real archway.
 */
export async function buildExteriorPalace(
  three: ThreeNamespace,
  materials: ExteriorMaterialSubset | MansionInteriorMaterialBundle,
  options?: {
    readonly signal?: AbortSignal;
    readonly maxAnisotropy?: number;
    readonly shadowMapSize?: number;
    readonly glbArrayBuffer?: ArrayBuffer;
  }
): Promise<ExteriorPalaceHandle> {
  const group = new three.Group();
  group.name = 'palace-exterior-world';

  const { GLTFLoader, DRACOLoader, toCreasedNormals } = await loadThreeLoaders({
    signal: options?.signal,
  });
  const gltfLoader = new GLTFLoader();
  let dracoLoader: InstanceType<typeof DRACOLoader> | null = null;
  try {
    dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('/decoders/draco/');
    gltfLoader.setDRACOLoader(dracoLoader);
  } catch {
    dracoLoader = null;
  }

  let gltfScene: THREE.Group | null = null;
  try {
    if (options?.glbArrayBuffer) {
      const gltf = await gltfLoader.parseAsync(options.glbArrayBuffer, '/');
      gltfScene = gltf.scene;
    } else {
      const gltf = await gltfLoader.loadAsync('/models/exterior.glb');
      gltfScene = gltf.scene;
    }
  } finally {
    dracoLoader?.dispose();
  }

  if (options?.signal?.aborted) {
    throw new Error('Exterior GLB load aborted');
  }

  // Scale uniformly to 42m width and shift Y so porch entrance sill = Y 0.0m cleanly!
  const rawBox = new three.Box3().setFromObject(gltfScene);
  const rawSize = new three.Vector3();
  rawBox.getSize(rawSize);

  const uniformScale = TARGET_EXTERIOR_WIDTH_M / Math.max(0.001, rawSize.x);
  gltfScene.scale.setScalar(uniformScale);
  gltfScene.updateMatrixWorld(true);

  const scaledBox = new three.Box3().setFromObject(gltfScene);
  const scaledCenter = new three.Vector3();
  const scaledSize = new three.Vector3();
  scaledBox.getCenter(scaledCenter);
  scaledBox.getSize(scaledSize);

  const groundForecourtY = -PORCH_TERRACE_OFFSET_M;
  gltfScene.position.set(
    -scaledCenter.x,
    -scaledBox.min.y + groundForecourtY,
    -scaledCenter.z
  );
  gltfScene.updateMatrixWorld(true);

  const carvedTriangleCount = carveExteriorMainArchway(three, gltfScene);

  const maxAniso = Math.max(1, options?.maxAnisotropy ?? 4);
  const creaseAngleRad = (30 * Math.PI) / 180;
  const tunedExteriorMats = new Set<THREE.Material>();
  gltfScene.traverse((obj) => {
    obj.renderOrder = 0;
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      if (mesh.geometry) {
        const creasedGeo = toCreasedNormals(mesh.geometry, creaseAngleRad);
        const uvAttr = creasedGeo.getAttribute('uv');
        if (uvAttr && !creasedGeo.getAttribute('uv2')) {
          creasedGeo.setAttribute('uv2', uvAttr);
        }
        if (creasedGeo !== mesh.geometry) {
          mesh.geometry.dispose();
          mesh.geometry = creasedGeo;
        }
      }
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m) continue;
        const std = m as THREE.MeshStandardMaterial;
        if (std.map) {
          std.map.colorSpace = three.SRGBColorSpace;
          std.map.minFilter = three.LinearMipmapLinearFilter;
          std.map.magFilter = three.LinearFilter;
          std.map.anisotropy = maxAniso;
          std.map.needsUpdate = true;
        }
        if (std.normalMap) {
          std.normalMap.anisotropy = maxAniso;
          std.normalMap.needsUpdate = true;
        }
        if (std.color) {
          std.color.setHex(0xfff7ea);
        }
        std.normalMap = materials.limestoneNormalTex;
        std.normalScale = new three.Vector2(0.42, 0.42);
        std.aoMap = materials.limestoneAoTex;
        std.aoMapIntensity = 0.72;
        std.roughnessMap = materials.limestoneRoughnessTex;
        std.roughness = 0.56;
        std.metalness = 0.04;
        if ('envMapIntensity' in std) {
          std.envMapIntensity = 0.45;
        }
        if (!tunedExteriorMats.has(std)) {
          tunedExteriorMats.add(std);
          std.customProgramCacheKey = () => 'qasr-exterior-night-palace-v1';
          std.onBeforeCompile = (shader) => {
            shader.vertexShader = shader.vertexShader
              .replace(
                '#include <common>',
                `#include <common>
                varying vec3 vExtWorldPos;`
              )
              .replace(
                '#include <worldpos_vertex>',
                `#include <worldpos_vertex>
                vExtWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
              );
            shader.fragmentShader = shader.fragmentShader
              .replace(
                '#include <common>',
                `#include <common>
                varying vec3 vExtWorldPos;`
              )
              .replace(
                '#include <map_fragment>',
                `#include <map_fragment>
                float extLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
                vec3 extMoonWhite = mix(vec3(0.62, 0.68, 0.78), vec3(0.96, 0.94, 0.89), smoothstep(0.06, 0.52, extLum));
                diffuseColor.rgb = mix(diffuseColor.rgb, extMoonWhite, 0.78);`
              )
              .replace(
                '#include <emissivemap_fragment>',
                `#include <emissivemap_fragment>
                // Warm golden palace facade uplight wash + glowing arched nocturnal windows
                float upWash = exp(-max(0.0, vExtWorldPos.y + 1.8) * 0.14) * smoothstep(-2.9, -1.6, vExtWorldPos.y);
                float colBands = pow(max(0.0, cos(vExtWorldPos.x * 0.72)), 4.0);
                float domeSheen = smoothstep(10.5, 20.5, vExtWorldPos.y) * 0.12;
                float winDarkness = 1.0 - smoothstep(0.10, 0.28, dot(diffuseColor.rgb, vec3(0.333)));
                float winHeightMask = smoothstep(-0.8, 0.4, vExtWorldPos.y) * (1.0 - smoothstep(9.2, 11.4, vExtWorldPos.y));
                float windowGlow = winDarkness * winHeightMask * step(2.6, abs(vExtWorldPos.x));
                totalEmissiveRadiance += vec3(1.0, 0.81, 0.49) * (upWash * (0.14 + 0.18 * colBands) + windowGlow * 0.46);
                totalEmissiveRadiance += vec3(0.62, 0.76, 1.0) * domeSheen;`
              );
          };
        }
        std.needsUpdate = true;
      }
    }
  });
  group.add(gltfScene);

  // Align real carved double doors flush inside exterior.glb's carved central portico archway
  const portalZ = 2.88;

  // 1. Deep Starry Night Sky Dome + Same-Side Cratered Moon Halo + Constellation Stars
  const celestialSky = createCelestialSkyBundle(three, {
    radius: 135,
    skyHex: SHARED_MOON_SKY_CONFIG.exteriorNightHex,
    moonAngularScale: 1.25,
    includeStarCatalog: true,
    includeUniqueStar: false,
    includeMeteors: false,
    includeInscription: false,
  });
  const skyMesh = celestialSky.skyMesh;
  group.add(celestialSky.group);

  // 4K-Tiled Botanical Estate Grass Ground PBR (2048x2048 multi-octave meadow, clover & dry thatch)
  const turfTexSize = 2048;
  const twoPiGrass = Math.PI * 2;
  const turfHeightBuf = new Float32Array(turfTexSize * turfTexSize);
  const sinGX = new Float32Array(turfTexSize);
  const cosGY = new Float32Array(turfTexSize);
  const sinMacro = new Float32Array(turfTexSize);
  for (let i = 0; i < turfTexSize; i += 1) {
    const f = i / turfTexSize;
    sinGX[i] = Math.sin(f * twoPiGrass * 24.0);
    cosGY[i] = Math.cos(f * twoPiGrass * 21.0);
    sinMacro[i] = Math.sin(f * twoPiGrass * 3.0);
  }

  const grassAlbedoTex = makeProceduralTexture(three, turfTexSize, 26, 26, true, (data, s) => {
    for (let y = 0; y < s; y += 1) {
      const mY = sinMacro[y]!;
      const cY = cosGY[y]!;
      const yOff = y * s;
      for (let x = 0; x < s; x += 1) {
        const hash1 = ((x * 73856093) ^ (y * 19349663)) & 255;
        const hash2 = ((x * 2654435761) ^ (y * 2246822519)) & 255;
        const macro = (sinMacro[x]! * 0.5 + mY * 0.5) * 0.5 + 0.5;
        const blade = (sinGX[x]! + cY) * 0.25 + (hash1 / 255 - 0.5) * 0.48;
        const cloverPatch = macro > 0.66 && (hash2 & 3) === 0 ? 0.18 : 0;
        const thatch = (hash2 & 31) === 1 ? 0.24 : 0;
        const hVal = Math.max(0, Math.min(1, 0.46 + blade * 0.42 + macro * 0.22));
        turfHeightBuf[yOff + x] = hVal;

        const r = 34 + hVal * 34 + thatch * 68 - cloverPatch * 10;
        const g = 62 + hVal * 52 + cloverPatch * 32 + thatch * 22;
        const b = 22 + hVal * 20 + thatch * 12;
        const idx = (yOff + x) * 4;
        data[idx] = Math.max(14, Math.min(255, r | 0));
        data[idx + 1] = Math.max(24, Math.min(255, g | 0));
        data[idx + 2] = Math.max(10, Math.min(255, b | 0));
        data[idx + 3] = 255;
      }
    }
  }, maxAniso);

  const grassBumpTex = makeProceduralTexture(three, turfTexSize, 26, 26, false, (data, s) => {
    const mask = s - 1;
    const strength = 3.2;
    for (let y = 0; y < s; y += 1) {
      const ym = ((y - 1) & mask) * s;
      const yp = ((y + 1) & mask) * s;
      const yc = y * s;
      for (let x = 0; x < s; x += 1) {
        const xm = (x - 1) & mask;
        const xp = (x + 1) & mask;
        const dx = (turfHeightBuf[yc + xp]! - turfHeightBuf[yc + xm]!) * strength;
        const dy = (turfHeightBuf[yp + x]! - turfHeightBuf[ym + x]!) * strength;
        const nz = 1 / Math.hypot(-dx, -dy, 1);
        const idx = (yc + x) * 4;
        data[idx] = (((-dx * nz) * 0.5 + 0.5) * 255) | 0;
        data[idx + 1] = (((-dy * nz) * 0.5 + 0.5) * 255) | 0;
        data[idx + 2] = ((nz * 0.5 + 0.5) * 255) | 0;
        data[idx + 3] = 255;
      }
    }
  }, maxAniso);

  const grassRoughnessTex = makeProceduralTexture(three, turfTexSize, 26, 26, false, (data, s) => {
    for (let i = 0; i < s * s; i += 1) {
      const val = Math.max(175, Math.min(248, (236 - turfHeightBuf[i]! * 52) | 0));
      const idx = i * 4;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }, maxAniso);

  const cobbleAlbedoTex = makeProceduralTexture(three, 256, 3, 22, true, (data, s) => {
    const inv = 1 / s;
    for (let y = 0; y < s; y += 1) {
      const v = y * inv;
      const row = Math.floor(v * 6);
      const rowFrac = (v * 6) % 1;
      for (let x = 0; x < s; x += 1) {
        const u = x * inv;
        const offsetU = (u + (row % 2) * 0.125) % 1;
        const colFrac = (offsetU * 4) % 1;
        const isMortar = rowFrac < 0.08 || colFrac < 0.06;
        // Subtle ambient-occlusion darkening along outer driveway edges (u near 0 or 1)
        const edgeDist = Math.min(u, 1 - u);
        const edgeAo = Math.min(1, 0.68 + edgeDist * 3.5);
        const stoneNoise = fractSeed(Math.floor(offsetU * 4) * 17.3 + row * 53.7);
        const grain = (fractSeed(x * 2.1 + y * 7.9) - 0.5) * 12;
        const base = isMortar ? 104 : 146 + stoneNoise * 28 + grain;
        const idx = (y * s + x) * 4;
        data[idx] = Math.round(Math.min(255, base * edgeAo * 1.03));
        data[idx + 1] = Math.round(Math.min(255, base * edgeAo * 0.99));
        data[idx + 2] = Math.round(Math.min(255, base * edgeAo * 0.92));
        data[idx + 3] = 255;
      }
    }
  }, maxAniso);
  const cobbleBumpTex = makeProceduralTexture(three, 256, 3, 22, false, (data, s) => {
    const inv = 1 / s;
    for (let y = 0; y < s; y += 1) {
      const v = y * inv;
      const row = Math.floor(v * 6);
      const rowFrac = (v * 6) % 1;
      for (let x = 0; x < s; x += 1) {
        const u = x * inv;
        const offsetU = (u + (row % 2) * 0.125) % 1;
        const colFrac = (offsetU * 4) % 1;
        const isMortar = rowFrac < 0.08 || colFrac < 0.06;
        const val = isMortar ? 48 : 196 + Math.round((fractSeed(x * 1.9 + y * 4.3) - 0.5) * 32);
        const idx = (y * s + x) * 4;
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
        data[idx + 3] = 255;
      }
    }
  }, maxAniso);

  const lawnMat = new three.MeshStandardMaterial({
    color: 0xffffff,
    map: grassAlbedoTex,
    normalMap: grassBumpTex,
    normalScale: new three.Vector2(0.72, 0.72),
    roughnessMap: grassRoughnessTex,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.24,
  });
  const drivewayMat = new three.MeshStandardMaterial({
    color: 0xffffff,
    map: cobbleAlbedoTex,
    bumpMap: cobbleBumpTex,
    bumpScale: 0.055,
    roughness: 0.68,
    metalness: 0.04,
    envMapIntensity: 0.28,
  });
  const windTimeUniform = { value: 0 };
  const tuftMat = new three.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.0,
    side: three.DoubleSide,
    envMapIntensity: 0.22,
  });
  tuftMat.customProgramCacheKey = () => 'qasr-botanical-grass-wind-v2';
  tuftMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windTimeUniform;
    shader.vertexShader = `uniform float uWindTime;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float hFactor = clamp(position.y / 0.34, 0.0, 1.0);
      vec4 instOrigin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      float camDist = length(instOrigin.xz - cameraPosition.xz);
      float distFade = 1.0 - smoothstep(34.0, 58.0, camDist);
      transformed *= mix(0.08, 1.0, distFade);
      float sway = sin(uWindTime * 1.65 + instOrigin.x * 0.42 + instOrigin.z * 0.36) * 0.042 * distFade;
      transformed.x += sway * hFactor * hFactor;
      transformed.z += sway * 0.65 * hFactor * hFactor;`
    );
  };
  const hedgeMat = new three.MeshStandardMaterial({
    color: 0x20421d,
    normalMap: grassBumpTex,
    normalScale: new three.Vector2(0.45, 0.45),
    roughness: 0.9,
    metalness: 0.0,
    envMapIntensity: 0.16,
  });
  const treeTrunkMat = new three.MeshStandardMaterial({
    color: 0x453224,
    roughness: 0.9,
    metalness: 0.0,
    envMapIntensity: 0.12,
  });
  const treeFoliageMat = new three.MeshStandardMaterial({
    color: 0x1b3a19,
    normalMap: grassBumpTex,
    normalScale: new three.Vector2(0.5, 0.5),
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.16,
  });

  const groundGeo = new three.PlaneGeometry(180, 180, 2, 2);
  const groundMesh = new three.Mesh(groundGeo, lawnMat);
  groundMesh.rotation.x = -Math.PI * 0.5;
  groundMesh.position.set(0, groundForecourtY, 26);
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  const baseRoyalGoldMat =
    'royalGoldGateMat' in materials
      ? (materials.royalGoldGateMat as THREE.MeshPhysicalMaterial)
      : null;
  const royalGateLeafMat = new three.MeshPhysicalMaterial({
    color: 0xf4d275,
    map: baseRoyalGoldMat?.map ?? null,
    normalMap: baseRoyalGoldMat?.normalMap ?? null,
    normalScale: new three.Vector2(0.55, 0.55),
    roughnessMap: baseRoyalGoldMat?.roughnessMap ?? null,
    roughness: 0.26,
    metalnessMap: baseRoyalGoldMat?.metalnessMap ?? null,
    metalness: 0.88,
    clearcoat: 0.28,
    clearcoatRoughness: 0.18,
    envMapIntensity: 0.96,
  });
  const mainDoorBrassMat = new three.MeshStandardMaterial({
    color: 0xdfb44e,
    roughness: 0.24,
    metalness: 0.90,
    envMapIntensity: 0.92,
  });
  const doorWoodMap =
    'carvedWalnut' in materials
      ? (materials.carvedWalnut as THREE.MeshStandardMaterial).map ?? null
      : null;
  const mainDoorWoodMat = new three.MeshStandardMaterial({
    color: 0x4b2a17,
    map: doorWoodMap,
    roughness: 0.56,
    metalness: 0.04,
    envMapIntensity: 0.25,
  });

  // Grand Paved Cobblestone Walkway leading straight up to exterior.glb front steps
  const runnerStoneGeo = new three.BoxGeometry(7.2, 0.04, 62.0);
  const drivewayStone = new three.Mesh(runnerStoneGeo, drivewayMat);
  drivewayStone.position.set(0, groundForecourtY + 0.02, 36.0);
  drivewayStone.receiveShadow = true;

  const kerbGeo = new three.BoxGeometry(0.42, 0.14, 62.0);
  const kerbLeft = new three.Mesh(kerbGeo, materials.exteriorSandstone);
  kerbLeft.position.set(-3.8, groundForecourtY + 0.07, 36.0);
  kerbLeft.castShadow = true;
  kerbLeft.receiveShadow = true;
  const kerbRight = new three.Mesh(kerbGeo, materials.exteriorSandstone);
  kerbRight.position.set(3.8, groundForecourtY + 0.07, 36.0);
  kerbRight.castShadow = true;
  kerbRight.receiveShadow = true;
  group.add(drivewayStone, kerbLeft, kerbRight);

  // Optimized Instanced 3D Tapered Botanical Grass Tufts (~1,833 tufts = ~5,500 curved blades in 1 draw call!)
  const tuftGeo = createGrassTuftGeometry(three);
  const tuftCount = 1833;
  const grassTuftInstanced = new three.InstancedMesh(tuftGeo, tuftMat, tuftCount);
  grassTuftInstanced.receiveShadow = true;
  grassTuftInstanced.frustumCulled = true;
  const instDummy = new three.Object3D();
  const tuftColor = new three.Color();
  for (let i = 0; i < tuftCount; i += 1) {
    const side = i % 2 === 0 ? -1 : 1;
    const rx = fractSeed(i * 1.17 + 5.2);
    const rz = fractSeed(i * 2.83 + 11.9);
    const xPos = side * (4.06 + Math.pow(rx, 1.55) * 16.5);
    const zPos = 10.6 + rz * 49.0;
    const scale = 0.65 + fractSeed(i * 3.91) * 0.75;
    const tiltX = (fractSeed(i * 6.4) - 0.5) * 0.18;
    const tiltZ = (fractSeed(i * 8.1) - 0.5) * 0.18;
    instDummy.position.set(xPos, groundForecourtY, zPos);
    instDummy.rotation.set(tiltX, fractSeed(i * 5.13) * Math.PI * 2, tiltZ);
    instDummy.scale.set(scale, scale * (0.78 + fractSeed(i * 7.3) * 0.56), scale);
    instDummy.updateMatrix();
    grassTuftInstanced.setMatrixAt(i, instDummy.matrix);
    // Modulate per-tuft brightness cleanly around vertex root-to-tip gradient
    const shade = 0.82 + fractSeed(i * 2.1) * 0.36;
    tuftColor.setRGB(
      shade * (0.92 + fractSeed(i * 4.1) * 0.14),
      shade * (0.98 + fractSeed(i * 3.3) * 0.1),
      shade * 0.88
    );
    grassTuftInstanced.setColorAt(i, tuftColor);
  }
  grassTuftInstanced.instanceMatrix.needsUpdate = true;
  if (grassTuftInstanced.instanceColor) grassTuftInstanced.instanceColor.needsUpdate = true;
  group.add(grassTuftInstanced);

  // Low Manicured Boxwood Hedges framing outer lawns (clear of central 22m mansion sightline)
  const hedgeGeo = new three.BoxGeometry(1.15, 0.85, 5.2);
  const hedgeCount = 16;
  const hedgeInstanced = new three.InstancedMesh(hedgeGeo, hedgeMat, hedgeCount);
  hedgeInstanced.castShadow = true;
  hedgeInstanced.receiveShadow = true;
  let hedgeIdx = 0;
  for (const side of [-1, 1] as const) {
    for (let h = 0; h < 8; h += 1) {
      instDummy.position.set(side * 12.2, groundForecourtY + 0.42, 16.5 + h * 5.8);
      instDummy.rotation.set(0, 0, 0);
      instDummy.scale.setScalar(1);
      instDummy.updateMatrix();
      hedgeInstanced.setMatrixAt(hedgeIdx++, instDummy.matrix);
    }
  }
  hedgeInstanced.instanceMatrix.needsUpdate = true;
  group.add(hedgeInstanced);

  // Ornamental Royal Cypress Trees along distant estate flanks (keep entire 42m facade unobstructed)
  const treeSpots: readonly { x: number; z: number; scale: number }[] = [
    { x: -16.5, z: 16.5, scale: 1.05 },
    { x: -20.5, z: 26.0, scale: 1.18 },
    { x: -17.0, z: 36.5, scale: 0.96 },
    { x: -21.5, z: 46.5, scale: 1.12 },
    { x: -24.5, z: 20.5, scale: 1.24 },
    { x: 16.5, z: 16.5, scale: 1.08 },
    { x: 20.5, z: 26.0, scale: 1.14 },
    { x: 17.0, z: 36.5, scale: 0.98 },
    { x: 21.5, z: 46.5, scale: 1.15 },
    { x: 24.5, z: 20.5, scale: 1.22 },
  ];
  const trunkGeo = new three.CylinderGeometry(0.18, 0.28, 1.8, 7);
  const foliageGeo = new three.ConeGeometry(1.12, 3.2, 9);
  const treeTrunks = new three.InstancedMesh(trunkGeo, treeTrunkMat, treeSpots.length);
  const treeCrowns = new three.InstancedMesh(foliageGeo, treeFoliageMat, treeSpots.length * 3);
  treeTrunks.castShadow = true;
  treeCrowns.castShadow = true;
  treeCrowns.receiveShadow = true;
  let crownIdx = 0;
  treeSpots.forEach((t, idx) => {
    instDummy.position.set(t.x, groundForecourtY + 0.9 * t.scale, t.z);
    instDummy.rotation.set(0, 0, 0);
    instDummy.scale.setScalar(t.scale);
    instDummy.updateMatrix();
    treeTrunks.setMatrixAt(idx, instDummy.matrix);

    const tiers = [
      { y: 2.7, sx: 1.05, sy: 1.0 },
      { y: 4.3, sx: 0.82, sy: 0.95 },
      { y: 5.7, sx: 0.56, sy: 0.9 },
    ] as const;
    for (const tier of tiers) {
      instDummy.position.set(t.x, groundForecourtY + tier.y * t.scale, t.z);
      instDummy.rotation.set(0, idx * 0.7 + tier.y, 0);
      instDummy.scale.set(t.scale * tier.sx, t.scale * tier.sy, t.scale * tier.sx);
      instDummy.updateMatrix();
      treeCrowns.setMatrixAt(crownIdx++, instDummy.matrix);
    }
  });
  treeTrunks.instanceMatrix.needsUpdate = true;
  treeCrowns.instanceMatrix.needsUpdate = true;
  group.add(treeTrunks, treeCrowns);

  // Nocturnal Silver-Blue Moonlight + Warm Golden Facade Architectural Uplights + Adaptive Shadows
  const smSize = options?.shadowMapSize ?? 2048;
  const extSun = new three.DirectionalLight(0xaec8ff, 1.68);
  extSun.position.set(22, 34, 40);
  extSun.castShadow = true;
  extSun.shadow.mapSize.set(smSize, smSize);
  extSun.shadow.camera.near = 10;
  extSun.shadow.camera.far = 98;
  extSun.shadow.camera.left = -32;
  extSun.shadow.camera.right = 32;
  extSun.shadow.camera.top = 26;
  extSun.shadow.camera.bottom = -16;
  extSun.shadow.bias = -0.0005;
  extSun.shadow.normalBias = 0.028;

  const extHemi = new three.HemisphereLight(0x88a8e2, 0x22201b, 1.02);
  const extFill = new three.DirectionalLight(0xffcf7d, 2.05);
  extFill.position.set(-14, 12, 42);
  group.add(extSun, extFill, extHemi);

  // Warm Golden Pathway & Stairway Brass Lantern Posts (2 Instanced Draw Calls total)
  const lampCoords: Array<readonly [number, number, number]> = [
    [-4.35, groundForecourtY, 15.8],
    [4.35, groundForecourtY, 15.8],
    [-4.35, groundForecourtY, 22.0],
    [4.35, groundForecourtY, 22.0],
    [-4.35, groundForecourtY, 28.5],
    [4.35, groundForecourtY, 28.5],
    [-4.35, groundForecourtY, 35.0],
    [4.35, groundForecourtY, 35.0],
    [-4.35, groundForecourtY, 41.5],
    [4.35, groundForecourtY, 41.5],
    [-3.88, 1.44, 6.75],
    [3.88, 1.44, 6.75],
  ];
  const lampPostGeo = new three.CylinderGeometry(0.055, 0.095, 1.95, 8);
  const lampPostMat = new three.MeshStandardMaterial({
    color: 0x1e2228,
    metalness: 0.72,
    roughness: 0.34,
  });
  const lampGlassGeo = new three.CylinderGeometry(0.14, 0.11, 0.36, 8);
  const lampGlassMat = new three.MeshBasicMaterial({
    color: 0xffd584,
  });
  const lampPostsInst = new three.InstancedMesh(lampPostGeo, lampPostMat, lampCoords.length);
  const lampGlassInst = new three.InstancedMesh(lampGlassGeo, lampGlassMat, lampCoords.length);
  lampCoords.forEach(([lx, ly, lz], idx) => {
    const isNewel = ly > -1.0;
    const postScaleY = isNewel ? 0.34 : 1.0;
    const postCenterY = isNewel ? ly + 0.28 : ly + 0.98;
    instDummy.position.set(lx, postCenterY, lz);
    instDummy.rotation.set(0, 0, 0);
    instDummy.scale.set(1, postScaleY, 1);
    instDummy.updateMatrix();
    lampPostsInst.setMatrixAt(idx, instDummy.matrix);

    const glassY = isNewel ? ly + 0.72 : ly + 2.08;
    instDummy.position.set(lx, glassY, lz);
    instDummy.scale.setScalar(1);
    instDummy.updateMatrix();
    lampGlassInst.setMatrixAt(idx, instDummy.matrix);
  });
  lampPostsInst.instanceMatrix.needsUpdate = true;
  lampGlassInst.instanceMatrix.needsUpdate = true;
  group.add(lampPostsInst, lampGlassInst);

  // 1B. REBUILT RAZOR-SHARP ARCHITECTURAL EXTERIOR GRAND STAIRCASE (ExteriorGrandStaircase)
  // Replaces blurry AI-melted front steps (z = 13.02m -> 6.90m, y = -2.84m -> 0.00m) + crisp portico terrace
  const extStairGroup = new three.Group();
  extStairGroup.name = 'exterior-grand-staircase';
  const stLimestoneParts: MergeGeometryPart[] = [];
  const stMarbleParts: MergeGeometryPart[] = [];
  const stBrassParts: MergeGeometryPart[] = [];
  const stWalkableParts: MergeGeometryPart[] = [];
  const stMatTmp = new three.Matrix4();
  const stQuatTmp = new three.Quaternion();
  const stEulerTmp = new three.Euler();
  const stPosTmp = new three.Vector3();
  const stScaleTmp = new three.Vector3();
  const makeStairMat = (
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0
  ): THREE.Matrix4 => {
    stEulerTmp.set(rx, ry, rz, 'YXZ');
    stQuatTmp.setFromEuler(stEulerTmp);
    stPosTmp.set(x, y, z);
    stScaleTmp.set(1, 1, 1);
    return stMatTmp.compose(stPosTmp, stQuatTmp, stScaleTmp).clone();
  };

  const extStepCount = 18;
  const extStepDepth = 0.34;
  const extStepRise = Math.abs(groundForecourtY) / extStepCount;
  const extStartZ = 13.02;
  const extStairWidth = 7.4;
  const balusterSideMatrices: THREE.Matrix4[] = [];

  for (let sIdx = 0; sIdx < extStepCount; sIdx += 1) {
    const stepTopY = groundForecourtY + (sIdx + 1) * extStepRise;
    const stepZ = extStartZ - sIdx * extStepDepth - extStepDepth * 0.5;
    const riserH = (sIdx + 1) * extStepRise;

    // Solid chiseled limestone carriage/riser under every step
    stLimestoneParts.push({
      geometry: new three.BoxGeometry(extStairWidth, riserH - 0.03, extStepDepth + 0.04),
      matrix: makeStairMat(0, groundForecourtY + (riserH - 0.03) * 0.5, stepZ),
    });
    // Crisp honed cream-marble bullnose tread slab
    stMarbleParts.push({
      geometry: new three.BoxGeometry(extStairWidth + 0.06, 0.048, extStepDepth + 0.045),
      matrix: makeStairMat(0, stepTopY - 0.024, stepZ + 0.012),
    });
    // Brushed gold-brass stair nosing strip along front lip
    stBrassParts.push({
      geometry: new three.BoxGeometry(extStairWidth + 0.07, 0.022, 0.036),
      matrix: makeStairMat(0, stepTopY - 0.008, stepZ + extStepDepth * 0.5 + 0.02),
    });

    // Flanking turned classical balustrade posts along left & right stringers
    for (const side of [-1, 1] as const) {
      balusterSideMatrices.push(makeStairMat(side * 3.88, stepTopY + 0.44, stepZ));
    }
  }

  // Flanking Sloped Limestone Stringer Walls, Sloped Handrails, Newel Pedestals & Brass Lanterns
  const slopeAngle = Math.atan2(Math.abs(groundForecourtY), extStepCount * extStepDepth);
  const runLen = extStepCount * extStepDepth;
  const slopeLen = Math.hypot(runLen, Math.abs(groundForecourtY));
  const midSlopeY = groundForecourtY * 0.5;
  const midSlopeZ = extStartZ - runLen * 0.5;

  // Continuous sloped stair ramp collider aligned precisely with step nosings for zero-jitter climbing
  stWalkableParts.push({
    geometry: new three.BoxGeometry(extStairWidth + 0.24, 0.16, slopeLen + 0.48),
    matrix: makeStairMat(0, midSlopeY - 0.05, midSlopeZ, slopeAngle),
  });

  for (const side of [-1, 1] as const) {
    const sx = side * 3.88;
    // Solid chiseled limestone sloped carriage cheek wall supporting balusters
    stLimestoneParts.push({
      geometry: new three.BoxGeometry(0.46, 3.0, runLen + 0.4),
      matrix: makeStairMat(sx, groundForecourtY + 1.5, midSlopeZ),
    });
    // Sloped limestone top handrail beam matching exact stair inclination
    stLimestoneParts.push({
      geometry: new three.BoxGeometry(0.36, 0.14, slopeLen + 0.35),
      matrix: makeStairMat(sx, midSlopeY + 0.92, midSlopeZ, slopeAngle),
    });
    // Bottom & top carved newel pedestals at foot & landing
    stLimestoneParts.push(
      { geometry: new three.BoxGeometry(0.68, 1.32, 0.68), matrix: makeStairMat(sx, groundForecourtY + 0.66, extStartZ + 0.22) },
      { geometry: new three.BoxGeometry(0.76, 0.14, 0.76), matrix: makeStairMat(sx, groundForecourtY + 1.36, extStartZ + 0.22) },
      { geometry: new three.BoxGeometry(0.68, 1.32, 0.68), matrix: makeStairMat(sx, 0.66, 6.75) },
      { geometry: new three.BoxGeometry(0.76, 0.14, 0.76), matrix: makeStairMat(sx, 1.36, 6.75) }
    );
    // Brass finial orbs crowning stair foot pedestals
    stBrassParts.push(
      { geometry: new three.SphereGeometry(0.16, 12, 10), matrix: makeStairMat(sx, groundForecourtY + 1.54, extStartZ + 0.22) },
      { geometry: new three.SphereGeometry(0.16, 12, 10), matrix: makeStairMat(sx, 1.54, 6.75) }
    );
  }

  // Crisp Honed Marble & Limestone Portico Landing Terrace (z = 6.90 -> 2.88m, y = 0.004m)
  stMarbleParts.push({
    geometry: new three.BoxGeometry(8.2, 0.16, 4.18),
    matrix: makeStairMat(0, -0.072, 4.86),
  });
  stWalkableParts.push({
    geometry: new three.BoxGeometry(8.2, 0.14, 4.4),
    matrix: makeStairMat(0, -0.066, 4.86),
  });

  // Instanced classical turned balusters (1 draw call for all 36 balusters!)
  const balGeo = new three.CylinderGeometry(0.055, 0.078, 0.78, 10, 1);
  const extBalInstanced = new three.InstancedMesh(balGeo, materials.exteriorSandstone, balusterSideMatrices.length);
  balusterSideMatrices.forEach((m, idx) => extBalInstanced.setMatrixAt(idx, m));
  extBalInstanced.instanceMatrix.needsUpdate = true;
  extBalInstanced.castShadow = true;
  extBalInstanced.receiveShadow = true;

  const stLimestoneMesh = new three.Mesh(mergeStaticGeometries(three, stLimestoneParts), materials.exteriorSandstone);
  stLimestoneMesh.castShadow = true;
  stLimestoneMesh.receiveShadow = true;
  const stMarbleMesh = new three.Mesh(mergeStaticGeometries(three, stMarbleParts), materials.carraraMarble);
  stMarbleMesh.castShadow = true;
  stMarbleMesh.receiveShadow = true;
  const stBrassMesh = new three.Mesh(mergeStaticGeometries(three, stBrassParts), mainDoorBrassMat);
  stBrassMesh.castShadow = true;
  const exteriorStairsWalkableMesh = new three.Mesh(
    mergeStaticGeometries(three, stWalkableParts),
    lawnMat
  );
  exteriorStairsWalkableMesh.visible = false;
  exteriorStairsWalkableMesh.updateMatrixWorld(true);

  extStairGroup.add(stLimestoneMesh, stMarbleMesh, stBrassMesh, extBalInstanced);
  group.add(extStairGroup);

  // Invisible walkable threshold slab connecting top GLB step sill to interior floor (Y = 0.0m) without scanning 59k GLB tris per frame
  const thresholdBridgeMat = new three.MeshBasicMaterial();
  const thresholdBridgeGeo = new three.PlaneGeometry(9.6, 5.4);
  const porchBridgeMesh = new three.Mesh(thresholdBridgeGeo, thresholdBridgeMat);
  porchBridgeMesh.rotation.x = -Math.PI * 0.5;
  porchBridgeMesh.position.set(0, 0.0, portalZ + 1.85);
  porchBridgeMesh.visible = false;
  porchBridgeMesh.updateMatrixWorld(true);

  // Invisible closed-door obstacle plane blocking walking into hall while gate is locked
  const doorBlockerGeo = new three.BoxGeometry(4.2, 4.8, 0.35);
  const closedDoorBlockerMesh = new three.Mesh(doorBlockerGeo, thresholdBridgeMat);
  closedDoorBlockerMesh.position.set(0, 2.2, portalZ + 0.15);
  closedDoorBlockerMesh.visible = false;
  closedDoorBlockerMesh.updateMatrixWorld(true);

  // 2. WebGL Stencil Portal Aperture spanning 100% of the full-height arched opening (0..6.76m)
  const portalDoorShape = new three.Shape();
  portalDoorShape.moveTo(-1.94, 0);
  portalDoorShape.lineTo(1.94, 0);
  portalDoorShape.lineTo(1.94, 4.60);
  for (let i = 1; i <= 16; i += 1) {
    const theta = (i / 16) * Math.PI;
    portalDoorShape.lineTo(
      Math.cos(theta) * 1.94,
      4.60 + Math.sin(theta) * 2.16
    );
  }
  portalDoorShape.lineTo(-1.94, 0);
  portalDoorShape.closePath();
  const stencilPortalGeo = new three.ShapeGeometry(portalDoorShape, 4);

  const stencilMaskMat = new three.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    depthTest: true,
    side: three.DoubleSide,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: three.AlwaysStencilFunc,
    stencilFail: three.KeepStencilOp,
    stencilZFail: three.KeepStencilOp,
    stencilZPass: three.ReplaceStencilOp,
  });
  const stencilMaskMesh = new three.Mesh(stencilPortalGeo, stencilMaskMat);
  stencilMaskMesh.position.set(0, 0, portalZ);
  stencilMaskMesh.renderOrder = 1;
  stencilMaskMesh.visible = false;

  const stencilDepthClearMat = new three.ShaderMaterial({
    colorWrite: false,
    depthWrite: true,
    depthFunc: three.AlwaysDepth,
    side: three.DoubleSide,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: three.EqualStencilFunc,
    stencilFail: three.KeepStencilOp,
    stencilZFail: three.KeepStencilOp,
    stencilZPass: three.KeepStencilOp,
    vertexShader: `
      void main() {
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        clip.z = clip.w * 0.99999;
        gl_Position = clip;
      }
    `,
    fragmentShader: `
      void main() {
        gl_FragColor = vec4(0.0);
      }
    `,
  });
  const stencilDepthClearMesh = new three.Mesh(stencilPortalGeo, stencilDepthClearMat);
  stencilDepthClearMesh.position.set(0, 0, portalZ);
  stencilDepthClearMesh.renderOrder = 2;
  stencilDepthClearMesh.visible = false;

  group.add(stencilMaskMesh, stencilDepthClearMesh);

  // 3. Monumental Full-Height Arched Mahogany & Gilded-Iron Double Doors (0..6.76m, zero arch gap!)
  const archDoorHalfW = 1.96;
  const archSpringY = 4.60;
  const archRiseY = 2.16;

  // Seamless sandstone outer portal casing sealing exterior.glb masonry to the 1.94m arched door jambs (zero sky slivers!)
  const archCasingShape = new three.Shape();
  archCasingShape.moveTo(-2.55, 0);
  archCasingShape.lineTo(2.55, 0);
  archCasingShape.lineTo(2.55, 7.25);
  archCasingShape.lineTo(-2.55, 7.25);
  archCasingShape.closePath();
  const casingHole = new three.Path();
  casingHole.moveTo(-1.94, 0);
  casingHole.lineTo(1.94, 0);
  casingHole.lineTo(1.94, 4.60);
  for (let i = 1; i < 16; i += 1) {
    const theta = (i / 16) * Math.PI;
    casingHole.lineTo(Math.cos(theta) * 1.94, 4.60 + Math.sin(theta) * 2.16);
  }
  casingHole.lineTo(-1.94, 4.60);
  casingHole.closePath();
  archCasingShape.holes.push(casingHole);
  const archCasingGeo = new three.ExtrudeGeometry(archCasingShape, {
    depth: 0.44,
    bevelEnabled: false,
    curveSegments: 14,
  });
  const archCasingMesh = new three.Mesh(archCasingGeo, materials.exteriorSandstone);
  archCasingMesh.position.set(0, 0, portalZ - 0.16);
  group.add(archCasingMesh);

  // Upper-Right Exterior Stargazing Balcony Loggia (`x: +12.5, y ~ 4.4`, same Moon compass wing, zero floating gap)
  const extBalProbeRay = new three.Raycaster(
    new three.Vector3(12.2, 5.2, 16.0),
    new three.Vector3(0, 0, -1),
    0.1,
    30.0
  );
  const extBalHits = extBalProbeRay.intersectObject(gltfScene, true);
  const upperRightWallZ = extBalHits[0] ? extBalHits[0].point.z : portalZ + 1.8;
  const extBalDeckGeo = new three.BoxGeometry(4.2, 0.28, 1.95);
  const extBalArchGeo = new three.BoxGeometry(2.6, 3.05, 0.56);
  const extBalGlowMat = new three.MeshStandardMaterial({
    color: 0xffd592,
    emissive: 0xffb347,
    emissiveIntensity: 0.72,
    roughness: 0.25,
    metalness: 0.08,
  });
  const extBalGlassGeo = new three.PlaneGeometry(1.96, 2.65);
  const extBalMullionVGeo = new three.BoxGeometry(0.06, 2.68, 0.06);
  const extBalMullionHGeo = new three.BoxGeometry(1.98, 0.06, 0.06);
  const extBalCorbelGeo = new three.BoxGeometry(0.32, 0.42, 1.45);
  const extBalRailTopGeo = new three.BoxGeometry(4.2, 0.10, 0.16);
  const extBalBalGeo = new three.CylinderGeometry(0.055, 0.068, 0.82, 8);
  const extBalGroup = new three.Group();
  extBalGroup.name = 'exterior-upper-right-stargazing-balcony';
  extBalGroup.position.set(12.2, 4.76, upperRightWallZ);
  const extBalDeck = new three.Mesh(extBalDeckGeo, materials.carraraMarble);
  extBalDeck.position.set(0, -0.14, 0.42);
  const extBalArchBack = new three.Mesh(extBalArchGeo, materials.exteriorSandstone);
  extBalArchBack.position.set(0, 1.52, -0.32);
  const extBalGlass = new three.Mesh(extBalGlassGeo, extBalGlowMat);
  extBalGlass.position.set(0, 1.38, -0.02);
  const extBalCenterMullion = new three.Mesh(extBalMullionVGeo, mainDoorWoodMat);
  extBalCenterMullion.position.set(0, 1.38, 0.01);
  const extBalTransom1 = new three.Mesh(extBalMullionHGeo, mainDoorWoodMat);
  extBalTransom1.position.set(0, 1.05, 0.01);
  const extBalTransom2 = new three.Mesh(extBalMullionHGeo, mainDoorWoodMat);
  extBalTransom2.position.set(0, 1.98, 0.01);
  const extBalRailTop = new three.Mesh(extBalRailTopGeo, materials.carraraMarble);
  extBalRailTop.position.set(0, 0.88, 1.32);
  const extBalRailGold = new three.Mesh(extBalRailTopGeo, mainDoorBrassMat);
  extBalRailGold.scale.set(1.0, 0.55, 0.65);
  extBalRailGold.position.set(0, 0.94, 1.32);
  extBalGroup.add(
    extBalDeck,
    extBalArchBack,
    extBalGlass,
    extBalCenterMullion,
    extBalTransom1,
    extBalTransom2,
    extBalRailTop,
    extBalRailGold
  );
  for (const cx of [-1.55, 0, 1.55] as const) {
    const corbel = new three.Mesh(extBalCorbelGeo, materials.exteriorSandstone);
    corbel.position.set(cx, -0.44, 0.42);
    extBalGroup.add(corbel);
  }
  for (let bx = -1.85; bx <= 1.85; bx += 0.46) {
    const post = new three.Mesh(extBalBalGeo, materials.carraraMarble);
    post.position.set(bx, 0.43, 1.32);
    extBalGroup.add(post);
  }
  const extBalSideRailGeo = new three.BoxGeometry(0.16, 0.10, 1.6);
  for (const sideX of [-1.98, 1.98] as const) {
    const endRail = new three.Mesh(extBalSideRailGeo, materials.carraraMarble);
    endRail.position.set(sideX, 0.88, 0.52);
    extBalGroup.add(endRail);
  }
  group.add(extBalGroup);

  function buildArchedDoorLeafGeo(isLeft: boolean): THREE.BufferGeometry {
    const s = new three.Shape();
    const dir = isLeft ? 1 : -1;
    s.moveTo(0, 0);
    s.lineTo(dir * archDoorHalfW, 0);
    s.lineTo(dir * archDoorHalfW, archSpringY + archRiseY);
    const segs = 14;
    for (let i = segs - 1; i >= 0; i -= 1) {
      const theta = (i / segs) * (Math.PI * 0.5);
      const px = dir * archDoorHalfW * (1 - Math.cos(theta));
      const py = archSpringY + archRiseY * Math.sin(theta);
      s.lineTo(px, py);
    }
    s.lineTo(0, 0);
    s.closePath();
    return new three.ExtrudeGeometry(s, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.018,
      bevelSegments: 1,
      curveSegments: 14,
    });
  }

  const leftLeafGeo = buildArchedDoorLeafGeo(true);
  const rightLeafGeo = buildArchedDoorLeafGeo(false);
  const verticalStileGeo = new three.BoxGeometry(0.11, 4.26, 0.21);
  const horizontalRailGeo = new three.BoxGeometry(1.74, 0.14, 0.22);
  const transomBarGeo = new three.BoxGeometry(1.94, 0.16, 0.23);
  const raisedPanelGeo = new three.BoxGeometry(1.16, 1.48, 0.045);
  const escutcheonBossGeo = new three.CylinderGeometry(0.11, 0.13, 0.04, 14);
  escutcheonBossGeo.rotateX(Math.PI * 0.5);
  const hingeBarrelGeo = new three.CylinderGeometry(0.036, 0.036, 0.26, 8);
  const archRibSegGeo = new three.BoxGeometry(0.32, 0.09, 0.22);
  const fanlightSpokeGeo = new three.BoxGeometry(0.065, 1.98, 0.205);
  const doorHandleGeo = new three.TorusGeometry(0.15, 0.030, 8, 16);

  const trimEulerTmp = new three.Euler();
  const trimQuatTmp = new three.Quaternion();
  const trimPosTmp = new three.Vector3();
  const trimScaleTmp = new three.Vector3();
  const trimMatTmp = new three.Matrix4();
  const makeTrimMat = (x: number, y: number, z: number, rz = 0): THREE.Matrix4 => {
    trimEulerTmp.set(0, 0, rz);
    trimQuatTmp.setFromEuler(trimEulerTmp);
    trimPosTmp.set(x, y, z);
    trimScaleTmp.set(1, 1, 1);
    return trimMatTmp.compose(trimPosTmp, trimQuatTmp, trimScaleTmp).clone();
  };

  function buildBatchedDoorTrimGeometry(isLeft: boolean): THREE.BufferGeometry {
    const dir = isLeft ? 1 : -1;
    const midX = dir * (archDoorHalfW * 0.5);
    const parts: MergeGeometryPart[] = [];

    for (const ry of [0.24, 2.25, 4.56]) {
      parts.push({
        geometry: ry > 4.4 ? transomBarGeo : horizontalRailGeo,
        matrix: makeTrimMat(midX, ry, 0.08),
      });
    }
    for (const sx of [dir * 0.16, dir * (archDoorHalfW - 0.14)]) {
      parts.push({
        geometry: verticalStileGeo,
        matrix: makeTrimMat(sx, 2.38, 0.08),
      });
    }
    const archSegs = 10;
    for (let i = 0; i < archSegs; i += 1) {
      const t0 = (i / archSegs) * (Math.PI * 0.5);
      const t1 = ((i + 1) / archSegs) * (Math.PI * 0.5);
      const tm = (t0 + t1) * 0.5;
      const x0 = dir * archDoorHalfW * (1 - Math.cos(t0));
      const y0 = archSpringY + archRiseY * Math.sin(t0);
      const x1 = dir * archDoorHalfW * (1 - Math.cos(t1));
      const y1 = archSpringY + archRiseY * Math.sin(t1);
      parts.push({
        geometry: archRibSegGeo,
        matrix: makeTrimMat(
          dir * archDoorHalfW * (1 - Math.cos(tm)) - dir * 0.05,
          archSpringY + archRiseY * Math.sin(tm) - 0.05,
          0.08,
          Math.atan2(y1 - y0, x1 - x0)
        ),
      });
    }
    for (const angDeg of [20, 44, 68]) {
      const rad = (angDeg * Math.PI) / 180;
      const spokeCenterX = dir * archDoorHalfW - dir * Math.cos(rad) * 0.96;
      const spokeCenterY = archSpringY + Math.sin(rad) * 0.96;
      parts.push({
        geometry: fanlightSpokeGeo,
        matrix: makeTrimMat(spokeCenterX, spokeCenterY, 0.08, dir * (Math.PI * 0.5 - rad)),
      });
    }
    // Stepped antique-brass & gilded relief panels + sculpted backplate escutcheon + lion-ring handles
    parts.push(
      { geometry: raisedPanelGeo, matrix: makeTrimMat(midX, 1.24, 0.165) },
      { geometry: raisedPanelGeo, matrix: makeTrimMat(midX, 3.40, 0.165) },
      { geometry: escutcheonBossGeo, matrix: makeTrimMat(dir * (archDoorHalfW - 0.26), 1.66, 0.175) },
      { geometry: doorHandleGeo, matrix: makeTrimMat(dir * (archDoorHalfW - 0.26), 1.54, 0.205) }
    );
    // Cylindrical hinge barrels along outer masonry jamb
    for (const hy of [0.75, 2.38, 4.05] as const) {
      parts.push({
        geometry: hingeBarrelGeo,
        matrix: makeTrimMat(dir * 0.02, hy, 0.15),
      });
    }
    if (isLeft) {
      parts.push({
        geometry: astragalGeo,
        matrix: makeTrimMat(archDoorHalfW - 0.01, (archSpringY + archRiseY) * 0.5, 0.09),
      });
    }
    return mergeStaticGeometries(three, parts);
  }

  const astragalGeo = new three.BoxGeometry(0.055, archSpringY + archRiseY - 0.05, 0.24);
  const leftTrimGeo = buildBatchedDoorTrimGeometry(true);
  const rightTrimGeo = buildBatchedDoorTrimGeometry(false);

  const leftMainDoor = new three.Group();
  leftMainDoor.name = 'leftMainDoor';
  leftMainDoor.position.set(-archDoorHalfW, 0, portalZ - 0.02);
  const leftLeaf = new three.Mesh(leftLeafGeo, royalGateLeafMat);
  const leftTrimMesh = new three.Mesh(leftTrimGeo, mainDoorBrassMat);
  leftMainDoor.add(leftLeaf, leftTrimMesh);

  const rightMainDoor = new three.Group();
  rightMainDoor.name = 'rightMainDoor';
  rightMainDoor.position.set(archDoorHalfW, 0, portalZ - 0.02);
  const rightLeaf = new three.Mesh(rightLeafGeo, royalGateLeafMat);
  const rightTrimMesh = new three.Mesh(rightTrimGeo, mainDoorBrassMat);
  rightMainDoor.add(rightLeaf, rightTrimMesh);

  group.add(leftMainDoor, rightMainDoor);

  // Off-graph raycast hit volume across full-height arched main doorway
  const gateHitGeo = new three.BoxGeometry(4.4, 6.8, 1.4);
  const gateHitMesh = new three.Mesh(gateHitGeo, thresholdBridgeMat);
  gateHitMesh.position.set(0, 3.4, portalZ + 0.2);
  gateHitMesh.userData.gateTrigger = true;
  gateHitMesh.updateMatrixWorld(true);

  let currentDoorOpen = 0;

  function setDoorOpenProgress(progress: number): void {
    currentDoorOpen = Math.max(0, Math.min(1, progress));
    const swingAngle = currentDoorOpen * 1.66;
    leftMainDoor.rotation.y = swingAngle;
    rightMainDoor.rotation.y = -swingAngle;
    const doorOrder = currentDoorOpen > 0.01 ? 4 : 0;
    leftMainDoor.traverse((o) => {
      o.renderOrder = doorOrder;
    });
    rightMainDoor.traverse((o) => {
      o.renderOrder = doorOrder;
    });
  }

  const exteriorStenciledMatsList: THREE.Material[] = [
    lawnMat,
    drivewayMat,
    tuftMat,
    hedgeMat,
    treeTrunkMat,
    treeFoliageMat,
    lampPostMat,
    lampGlassMat,
    materials.exteriorSandstone,
    materials.carraraMarble,
  ];
  celestialSky.setStenciledMaterials(exteriorStenciledMatsList);
  const exteriorStenciledMats = new Set<THREE.Material>(exteriorStenciledMatsList);
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (
      mesh === stencilMaskMesh ||
      mesh === stencilDepthClearMesh ||
      mesh === leftLeaf ||
      mesh === rightLeaf ||
      mesh === leftTrimMesh ||
      mesh === rightTrimMesh
    ) {
      return;
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (m) exteriorStenciledMats.add(m);
    }
  });
  let isExteriorStenciled = false;

  function setExteriorStenciled(enabled: boolean): void {
    if (isExteriorStenciled === enabled) return;
    isExteriorStenciled = enabled;
    for (const mat of exteriorStenciledMats) {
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
    group.traverse((obj) => {
      if (obj === stencilMaskMesh) {
        obj.renderOrder = 1;
      } else if (obj === stencilDepthClearMesh) {
        obj.renderOrder = 2;
      } else if (
        obj === leftMainDoor ||
        obj === rightMainDoor ||
        obj === leftLeaf ||
        obj === rightLeaf ||
        obj === leftTrimMesh ||
        obj === rightTrimMesh
      ) {
        obj.renderOrder = currentDoorOpen > 0.01 ? 4 : 0;
      } else if (obj === skyMesh) {
        obj.renderOrder = enabled ? 4 : -2;
      } else {
        obj.renderOrder = enabled ? 4 : 0;
      }
    });
  }

  function setPortalStencilActive(active: boolean): void {
    const show = active && currentDoorOpen > 0.01;
    stencilMaskMesh.visible = show;
    stencilDepthClearMesh.visible = show;
  }

  const extCamDummy = new three.Vector3(0, 1.65, 38);

  function setInteriorLightAttenuation(attenuation01: number): void {
    const t = Math.max(0, Math.min(1, attenuation01));
    extSun.intensity = 1.68 * (1 - t * 0.88);
    extFill.intensity = 2.05 * (1 - t * 0.9);
    extHemi.intensity = 1.02 * (1 - t * 0.86);
  }

  function setExteriorVisible(visible: boolean): void {
    group.visible = visible;
    if (!visible) {
      setExteriorStenciled(false);
    }
  }

  function update(elapsedSec: number): void {
    windTimeUniform.value = elapsedSec;
    celestialSky.update(elapsedSec, extCamDummy);
  }

  function dispose(): void {
    grassAlbedoTex.dispose();
    grassBumpTex.dispose();
    grassRoughnessTex.dispose();
    cobbleAlbedoTex.dispose();
    cobbleBumpTex.dispose();
    lawnMat.dispose();
    drivewayMat.dispose();
    tuftMat.dispose();
    hedgeMat.dispose();
    treeTrunkMat.dispose();
    treeFoliageMat.dispose();
    mainDoorWoodMat.dispose();
    royalGateLeafMat.dispose();
    mainDoorBrassMat.dispose();
    lampPostGeo.dispose();
    lampPostMat.dispose();
    lampGlassGeo.dispose();
    lampGlassMat.dispose();
    celestialSky.dispose();
    groundGeo.dispose();
    runnerStoneGeo.dispose();
    kerbGeo.dispose();
    tuftGeo.dispose();
    hedgeGeo.dispose();
    trunkGeo.dispose();
    foliageGeo.dispose();
    thresholdBridgeGeo.dispose();
    doorBlockerGeo.dispose();
    thresholdBridgeMat.dispose();
    stencilPortalGeo.dispose();
    stencilMaskMat.dispose();
    stencilDepthClearMat.dispose();
    archCasingGeo.dispose();
    leftLeafGeo.dispose();
    rightLeafGeo.dispose();
    verticalStileGeo.dispose();
    horizontalRailGeo.dispose();
    transomBarGeo.dispose();
    archRibSegGeo.dispose();
    fanlightSpokeGeo.dispose();
    doorHandleGeo.dispose();
    raisedPanelGeo.dispose();
    escutcheonBossGeo.dispose();
    hingeBarrelGeo.dispose();
    astragalGeo.dispose();
    leftTrimGeo.dispose();
    rightTrimGeo.dispose();
    gateHitGeo.dispose();
    balGeo.dispose();
    stLimestoneMesh.geometry.dispose();
    stMarbleMesh.geometry.dispose();
    stBrassMesh.geometry.dispose();
    exteriorStairsWalkableMesh.geometry.dispose();
    extBalDeckGeo.dispose();
    extBalArchGeo.dispose();
    extBalGlassGeo.dispose();
    extBalMullionVGeo.dispose();
    extBalMullionHGeo.dispose();
    extBalCorbelGeo.dispose();
    extBalRailTopGeo.dispose();
    extBalSideRailGeo.dispose();
    extBalBalGeo.dispose();
    extBalGlowMat.dispose();
  }

  const finalSize: readonly [number, number, number] = [
    Number(scaledSize.x.toFixed(2)),
    Number(scaledSize.y.toFixed(2)),
    Number(scaledSize.z.toFixed(2)),
  ];
  const boundingRadius = Math.hypot(scaledSize.x * 0.5, scaledSize.y * 0.5, scaledSize.z * 0.5);

  return {
    group,
    sunLight: extSun,
    glbSizeMeters: finalSize,
    glbBoundingRadius: Number(boundingRadius.toFixed(2)),
    portalZ,
    groundForecourtY,
    carvedTriangleCount,
    getWalkableObjects: () => [groundMesh, exteriorStairsWalkableMesh, porchBridgeMesh],
    getClosedDoorBlocker: () => closedDoorBlockerMesh,
    getGateHitMeshes: () => [gateHitMesh],
    setDoorOpenProgress,
    setPortalStencilActive,
    setExteriorStenciled,
    setExteriorVisible,
    setInteriorLightAttenuation,
    update,
    dispose,
  };
}
