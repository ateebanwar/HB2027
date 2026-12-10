import type * as THREE from 'three';
import { loadThreeLoaders, type ThreeNamespace } from '../loader';
import type { MansionInteriorMaterialBundle } from '../materials/mansion-interior-materials';

export interface ExteriorPalaceHandle {
  readonly group: THREE.Group;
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
  setExteriorVisible(visible: boolean): void;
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
  painter: (data: Uint8Array, s: number) => void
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
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function createGrassTuftGeometry(three: ThreeNamespace): THREE.BufferGeometry {
  // 3 crossed curved tapered grass blades -> 9 triangles per tuft
  const bladeCount = 3;
  const triPos = new Float32Array(bladeCount * 9 * 3);
  const triNorm = new Float32Array(bladeCount * 9 * 3);
  let ptr = 0;
  for (let b = 0; b < bladeCount; b += 1) {
    const yaw = (b * Math.PI) / bladeCount + 0.18;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const lean = 0.075 + b * 0.022;

    const p0x = -0.042 * cosY;
    const p0z = 0.042 * sinY;
    const p1x = 0.042 * cosY;
    const p1z = -0.042 * sinY;
    const p2x = -0.02 * cosY + sinY * lean * 0.42;
    const p2z = 0.02 * sinY + cosY * lean * 0.42;
    const p3x = 0.02 * cosY + sinY * lean * 0.42;
    const p3z = -0.02 * sinY + cosY * lean * 0.42;
    const tipX = sinY * lean;
    const tipZ = cosY * lean;

    const verts = [
      p0x, 0, p0z,
      p1x, 0, p1z,
      p2x, 0.13, p2z,
      p1x, 0, p1z,
      p3x, 0.13, p3z,
      p2x, 0.13, p2z,
      p2x, 0.13, p2z,
      p3x, 0.13, p3z,
      tipX, 0.28, tipZ,
    ];
    for (let k = 0; k < verts.length; k += 3) {
      triPos[ptr] = verts[k]!;
      triPos[ptr + 1] = verts[k + 1]!;
      triPos[ptr + 2] = verts[k + 2]!;
      triNorm[ptr] = sinY * 0.25;
      triNorm[ptr + 1] = 0.96;
      triNorm[ptr + 2] = cosY * 0.25;
      ptr += 3;
    }
  }

  const geo = new three.BufferGeometry();
  geo.setAttribute('position', new three.BufferAttribute(triPos, 3));
  geo.setAttribute('normal', new three.BufferAttribute(triNorm, 3));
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

        const archMaxHalfW =
          cy <= 3.5
            ? 1.84
            : 1.84 * Math.sqrt(Math.max(0, 1 - Math.pow((cy - 3.5) / 1.85, 2))) + 0.08;

        const insideDoorCutout =
          cz >= 2.15 &&
          cz <= 3.65 &&
          cy >= 0.08 &&
          cy <= 5.32 &&
          Math.abs(cx) <= archMaxHalfW;

        if (insideDoorCutout) {
          removedTriangles += 1;
        } else {
          kept.push(i0, i1, i2);
        }
      }

      if (removedTriangles > 0) {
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
  materials: MansionInteriorMaterialBundle,
  options?: { readonly signal?: AbortSignal; readonly maxAnisotropy?: number }
): Promise<ExteriorPalaceHandle> {
  const group = new three.Group();
  group.name = 'palace-exterior-world';

  const { GLTFLoader, DRACOLoader } = await loadThreeLoaders({ signal: options?.signal });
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
    const gltf = await gltfLoader.loadAsync('/models/exterior.glb');
    gltfScene = gltf.scene;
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

  const maxAniso = Math.min(4, options?.maxAnisotropy ?? 2);
  gltfScene.traverse((obj) => {
    obj.renderOrder = 0;
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m) continue;
        const std = m as THREE.MeshStandardMaterial;
        if (std.map) {
          std.map.colorSpace = three.SRGBColorSpace;
          std.map.anisotropy = maxAniso;
          std.map.needsUpdate = true;
        }
        if ('envMapIntensity' in std) {
          std.envMapIntensity = 0.72;
        }
      }
    }
  });
  group.add(gltfScene);

  // Align real carved double doors flush inside exterior.glb's carved central portico archway
  const portalZ = 2.88;

  // 1. Bright Sunlit Golden-Hour Sky Dome + Paved Slate Forecourt Courtyard (Y = -2.84m)
  const skyUniforms = { uTime: { value: 0 } };
  const skyGeo = new three.SphereGeometry(135, 24, 16);
  const skyMat = new three.ShaderMaterial({
    side: three.BackSide,
    depthWrite: false,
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

      void main() {
        float h = clamp(vDir.y, -0.2, 1.0);
        vec3 horizon = vec3(0.84, 0.75, 0.62);
        vec3 midSky = vec3(0.32, 0.49, 0.62);
        vec3 zenith = vec3(0.09, 0.17, 0.27);
        vec3 col = mix(horizon, midSky, smoothstep(-0.02, 0.28, h));
        col = mix(col, zenith, smoothstep(0.28, 0.85, h));
        float sunGlow = pow(max(0.0, dot(normalize(vDir), normalize(vec3(0.45, 0.35, 0.82)))), 14.0);
        col += vec3(1.0, 0.88, 0.65) * sunGlow * 0.32;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new three.Mesh(skyGeo, skyMat);
  skyMesh.renderOrder = -2;
  group.add(skyMesh);

  const grassAlbedoTex = makeProceduralTexture(three, 256, 26, 26, true, (data, s) => {
    for (let y = 0; y < s; y += 1) {
      for (let x = 0; x < s; x += 1) {
        const h1 = fractSeed(x * 0.73 + y * 19.31);
        const h2 = Math.sin(x * 0.18 + Math.cos(y * 0.14) * 2.1) * 0.5 + 0.5;
        const blade = Math.sin((x + h1 * 4.0) * 1.15) * Math.cos((y + h2 * 3.0) * 1.35);
        const t = Math.max(0, Math.min(1, 0.45 + blade * 0.25 + (h1 - 0.5) * 0.35 + h2 * 0.15));
        const idx = (y * s + x) * 4;
        // Organic estate turf palette (#2d5a27 -> #3f7a35 with dark earth flecks)
        data[idx] = Math.round(36 + t * 34);
        data[idx + 1] = Math.round(76 + t * 54);
        data[idx + 2] = Math.round(31 + t * 24);
        data[idx + 3] = 255;
      }
    }
  });
  const grassBumpTex = makeProceduralTexture(three, 128, 26, 26, false, (data, s) => {
    for (let y = 0; y < s; y += 1) {
      for (let x = 0; x < s; x += 1) {
        const g = Math.round((0.35 + fractSeed(x * 3.7 + y * 13.1) * 0.65) * 255);
        const idx = (y * s + x) * 4;
        data[idx] = g;
        data[idx + 1] = g;
        data[idx + 2] = g;
        data[idx + 3] = 255;
      }
    }
  });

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
  });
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
  });

  const lawnMat = new three.MeshStandardMaterial({
    color: 0xffffff,
    map: grassAlbedoTex,
    bumpMap: grassBumpTex,
    bumpScale: 0.075,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.22,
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
  const tuftMat = new three.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.0,
    side: three.DoubleSide,
    envMapIntensity: 0.14,
  });
  const hedgeMat = new three.MeshStandardMaterial({
    color: 0x20421d,
    bumpMap: grassBumpTex,
    bumpScale: 0.06,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.15,
  });
  const treeTrunkMat = new three.MeshStandardMaterial({
    color: 0x453224,
    roughness: 0.9,
    metalness: 0.0,
    envMapIntensity: 0.12,
  });
  const treeFoliageMat = new three.MeshStandardMaterial({
    color: 0x1b3a19,
    bumpMap: grassBumpTex,
    bumpScale: 0.07,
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

  const mainDoorWoodMat = new three.MeshStandardMaterial({
    color: 0x3b1f10,
    map: (materials.carvedWalnut as THREE.MeshStandardMaterial).map ?? null,
    roughness: 0.64,
    metalness: 0.02,
    envMapIntensity: 0.06,
  });
  const mainDoorBrassMat = new three.MeshStandardMaterial({
    color: 0xc59a36,
    roughness: 0.34,
    metalness: 0.85,
    envMapIntensity: 0.45,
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

  // Instanced 3D Grass Tufts (1,200 blades bordering walkway & garden lawn — 1 draw call!)
  const tuftGeo = createGrassTuftGeometry(three);
  const tuftCount = 1200;
  const grassTuftInstanced = new three.InstancedMesh(tuftGeo, tuftMat, tuftCount);
  grassTuftInstanced.receiveShadow = true;
  const instDummy = new three.Object3D();
  const tuftColor = new three.Color();
  for (let i = 0; i < tuftCount; i += 1) {
    const side = i % 2 === 0 ? -1 : 1;
    const rx = fractSeed(i * 1.17 + 5.2);
    const rz = fractSeed(i * 2.83 + 11.9);
    const xPos = side * (4.1 + Math.pow(rx, 1.35) * 18.0);
    const zPos = 10.5 + rz * 54.0;
    const scale = 0.72 + fractSeed(i * 3.91) * 0.78;
    instDummy.position.set(xPos, groundForecourtY, zPos);
    instDummy.rotation.set(0, fractSeed(i * 5.13) * Math.PI * 2, 0);
    instDummy.scale.set(scale, scale * (0.85 + fractSeed(i * 7.3) * 0.5), scale);
    instDummy.updateMatrix();
    grassTuftInstanced.setMatrixAt(i, instDummy.matrix);
    // Linear RGB values matching rich dark emerald lawn (#2d5a27..#3f7a35 -> ~0.03..0.11 linear)
    tuftColor.setRGB(
      0.025 + fractSeed(i * 2.1) * 0.022,
      0.075 + fractSeed(i * 3.3) * 0.045,
      0.018 + fractSeed(i * 4.7) * 0.015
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

  // Exterior Golden-Hour Sun & Sky-to-Grass Hemisphere Fill
  const extSun = new three.DirectionalLight(0xfff1d6, 1.25);
  extSun.position.set(22, 34, 40);
  extSun.castShadow = true;
  extSun.shadow.mapSize.set(1024, 1024);
  extSun.shadow.camera.near = 10;
  extSun.shadow.camera.far = 95;
  extSun.shadow.camera.left = -30;
  extSun.shadow.camera.right = 30;
  extSun.shadow.camera.top = 24;
  extSun.shadow.camera.bottom = -14;
  extSun.shadow.bias = -0.0008;

  const extHemi = new three.HemisphereLight(0xdceeff, 0x3b582c, 0.78);
  group.add(extSun, extHemi);

  // Invisible walkable threshold slab connecting top GLB step sill to interior floor (Y = 0.0m)
  const thresholdBridgeMat = new three.MeshBasicMaterial();
  const thresholdBridgeGeo = new three.PlaneGeometry(4.4, 2.2);
  const porchBridgeMesh = new three.Mesh(thresholdBridgeGeo, thresholdBridgeMat);
  porchBridgeMesh.rotation.x = -Math.PI * 0.5;
  porchBridgeMesh.position.set(0, 0.0, portalZ + 0.35);
  porchBridgeMesh.visible = false;
  porchBridgeMesh.updateMatrixWorld(true);

  // Invisible closed-door obstacle plane blocking walking into hall while gate is locked
  const doorBlockerGeo = new three.BoxGeometry(4.2, 4.8, 0.35);
  const closedDoorBlockerMesh = new three.Mesh(doorBlockerGeo, thresholdBridgeMat);
  closedDoorBlockerMesh.position.set(0, 2.2, portalZ + 0.15);
  closedDoorBlockerMesh.visible = false;
  closedDoorBlockerMesh.updateMatrixWorld(true);

  // 2. WebGL Stencil Portal Aperture seated cleanly inside the rectangular clear opening below transom (0..3.52m)
  const portalDoorShape = new three.Shape();
  portalDoorShape.moveTo(-1.84, 0);
  portalDoorShape.lineTo(1.84, 0);
  portalDoorShape.lineTo(1.84, 3.52);
  portalDoorShape.lineTo(-1.84, 3.52);
  portalDoorShape.closePath();
  const stencilPortalGeo = new three.ShapeGeometry(portalDoorShape, 4);

  const stencilMaskMat = new three.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    depthTest: true,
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

  // 3. Full-Scale Carved Mahogany & Brass Double Doors seated directly inside exterior.glb's archway
  // Upper arched dark mahogany transom seated flush at door plane (portalZ + 0.04) covering entire crown
  const lunetteShape = new three.Shape();
  lunetteShape.moveTo(-2.14, 3.46);
  lunetteShape.quadraticCurveTo(-2.14, 5.48, 0, 5.6);
  lunetteShape.quadraticCurveTo(2.14, 5.48, 2.14, 3.46);
  lunetteShape.closePath();
  const transomGeo = new three.ExtrudeGeometry(lunetteShape, {
    depth: 0.24,
    bevelEnabled: false,
    curveSegments: 18,
  });
  const transomMesh = new three.Mesh(transomGeo, mainDoorWoodMat);
  transomMesh.position.set(0, 0, portalZ - 0.02);
  transomMesh.castShadow = true;
  transomMesh.receiveShadow = true;

  const doorLeafGeo = new three.BoxGeometry(1.88, 3.56, 0.16);
  const verticalStileGeo = new three.BoxGeometry(0.09, 3.16, 0.185);
  const horizontalRailGeo = new three.BoxGeometry(1.48, 0.09, 0.185);
  const doorHandleGeo = new three.OctahedronGeometry(0.12, 0);

  const leftMainDoor = new three.Group();
  leftMainDoor.name = 'leftMainDoor';
  leftMainDoor.position.set(-1.88, 0, portalZ + 0.05);
  const leftLeaf = new three.Mesh(doorLeafGeo, mainDoorWoodMat);
  leftLeaf.position.set(0.94, 1.78, 0);
  leftLeaf.castShadow = true;
  leftLeaf.receiveShadow = true;
  const leftRailTop = new three.Mesh(horizontalRailGeo, mainDoorBrassMat);
  leftRailTop.position.set(0.94, 3.34, 0);
  const leftRailMid = new three.Mesh(horizontalRailGeo, mainDoorBrassMat);
  leftRailMid.position.set(0.94, 1.78, 0);
  const leftRailBot = new three.Mesh(horizontalRailGeo, mainDoorBrassMat);
  leftRailBot.position.set(0.94, 0.22, 0);
  const leftStileOuter = new three.Mesh(verticalStileGeo, mainDoorBrassMat);
  leftStileOuter.position.set(0.18, 1.78, 0);
  const leftStileInner = new three.Mesh(verticalStileGeo, mainDoorBrassMat);
  leftStileInner.position.set(1.70, 1.78, 0);
  const leftHandle = new three.Mesh(doorHandleGeo, mainDoorBrassMat);
  leftHandle.position.set(1.58, 1.50, 0.13);
  leftMainDoor.add(
    leftLeaf,
    leftRailTop,
    leftRailMid,
    leftRailBot,
    leftStileOuter,
    leftStileInner,
    leftHandle
  );

  const rightMainDoor = new three.Group();
  rightMainDoor.name = 'rightMainDoor';
  rightMainDoor.position.set(1.88, 0, portalZ + 0.05);
  const rightLeaf = new three.Mesh(doorLeafGeo, mainDoorWoodMat);
  rightLeaf.position.set(-0.94, 1.78, 0);
  rightLeaf.castShadow = true;
  rightLeaf.receiveShadow = true;
  const rightRailTop = new three.Mesh(horizontalRailGeo, mainDoorBrassMat);
  rightRailTop.position.set(-0.94, 3.34, 0);
  const rightRailMid = new three.Mesh(horizontalRailGeo, mainDoorBrassMat);
  rightRailMid.position.set(-0.94, 1.78, 0);
  const rightRailBot = new three.Mesh(horizontalRailGeo, mainDoorBrassMat);
  rightRailBot.position.set(-0.94, 0.22, 0);
  const rightStileOuter = new three.Mesh(verticalStileGeo, mainDoorBrassMat);
  rightStileOuter.position.set(-0.18, 1.78, 0);
  const rightStileInner = new three.Mesh(verticalStileGeo, mainDoorBrassMat);
  rightStileInner.position.set(-1.70, 1.78, 0);
  const rightHandle = new three.Mesh(doorHandleGeo, mainDoorBrassMat);
  rightHandle.position.set(-1.58, 1.50, 0.13);
  rightMainDoor.add(
    rightLeaf,
    rightRailTop,
    rightRailMid,
    rightRailBot,
    rightStileOuter,
    rightStileInner,
    rightHandle
  );

  group.add(transomMesh, leftMainDoor, rightMainDoor);

  // Off-graph raycast hit volume across main doorway
  const gateHitGeo = new three.BoxGeometry(4.2, 5.1, 1.4);
  const gateHitMesh = new three.Mesh(gateHitGeo, thresholdBridgeMat);
  gateHitMesh.position.set(0, 2.4, portalZ + 0.2);
  gateHitMesh.userData.gateTrigger = true;
  gateHitMesh.updateMatrixWorld(true);

  let currentDoorOpen = 0;

  function setDoorOpenProgress(progress: number): void {
    currentDoorOpen = Math.max(0, Math.min(1, progress));
    const swingAngle = currentDoorOpen * 1.48;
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

  function setPortalStencilActive(active: boolean): void {
    const show = active && currentDoorOpen > 0.01;
    stencilMaskMesh.visible = show;
    stencilDepthClearMesh.visible = show;
  }

  function setExteriorVisible(visible: boolean): void {
    group.visible = visible;
  }

  function update(elapsedSec: number): void {
    skyUniforms.uTime.value = elapsedSec;
  }

  function dispose(): void {
    grassAlbedoTex.dispose();
    grassBumpTex.dispose();
    cobbleAlbedoTex.dispose();
    cobbleBumpTex.dispose();
    lawnMat.dispose();
    drivewayMat.dispose();
    tuftMat.dispose();
    hedgeMat.dispose();
    treeTrunkMat.dispose();
    treeFoliageMat.dispose();
    mainDoorWoodMat.dispose();
    mainDoorBrassMat.dispose();
    skyGeo.dispose();
    skyMat.dispose();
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
    transomGeo.dispose();
    doorLeafGeo.dispose();
    verticalStileGeo.dispose();
    horizontalRailGeo.dispose();
    doorHandleGeo.dispose();
    gateHitGeo.dispose();
  }

  const finalSize: readonly [number, number, number] = [
    Number(scaledSize.x.toFixed(2)),
    Number(scaledSize.y.toFixed(2)),
    Number(scaledSize.z.toFixed(2)),
  ];
  const boundingRadius = Math.hypot(scaledSize.x * 0.5, scaledSize.y * 0.5, scaledSize.z * 0.5);

  return {
    group,
    glbSizeMeters: finalSize,
    glbBoundingRadius: Number(boundingRadius.toFixed(2)),
    portalZ,
    groundForecourtY,
    carvedTriangleCount,
    getWalkableObjects: () => [groundMesh, gltfScene, porchBridgeMesh],
    getClosedDoorBlocker: () => closedDoorBlockerMesh,
    getGateHitMeshes: () => [gateHitMesh],
    setDoorOpenProgress,
    setPortalStencilActive,
    setExteriorVisible,
    update,
    dispose,
  };
}
