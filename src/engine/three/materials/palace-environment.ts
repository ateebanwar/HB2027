import type * as THREE from 'three';
import type { ThreeNamespace } from '../loader';

export type PalaceEnvironmentPreset = 'nocturnal' | 'warm-palace';

export interface PalaceEnvironmentHandle {
  readonly texture: THREE.Texture;
  readonly renderTarget: THREE.WebGLRenderTarget;
  dispose(): void;
}

/**
 * Generates an offscreen GPU cube environment map via PMREMGenerator from a virtual
 * architectural light dome (< 15ms, zero external HDR/GLB network downloads) so polished
 * marble, brass hardware, leather, and gold picture frames exhibit realistic specular highlights.
 */
export function createPalaceEnvironmentMap(
  three: ThreeNamespace,
  renderer: THREE.WebGLRenderer,
  preset: PalaceEnvironmentPreset = 'warm-palace'
): PalaceEnvironmentHandle {
  const pmrem = new three.PMREMGenerator(renderer);
  const envScene = new three.Scene();

  const disposables: Array<{ dispose(): void }> = [];
  const makeHdrMat = (hex: number, boost: number): THREE.MeshBasicMaterial => {
    const col = new three.Color(hex).multiplyScalar(boost);
    const mat = new three.MeshBasicMaterial({ color: col, side: three.DoubleSide });
    disposables.push(mat);
    return mat;
  };

  if (preset === 'nocturnal') {
    const domeGeo = new three.BoxGeometry(24, 18, 24);
    const domeMat = makeHdrMat(0x0c333c, 1.6);
    domeMat.side = three.BackSide;
    disposables.push(domeGeo);
    envScene.add(new three.Mesh(domeGeo, domeMat));

    const nadirGeo = new three.PlaneGeometry(24, 24);
    const nadirMat = makeHdrMat(0x03080a, 1.0);
    disposables.push(nadirGeo);
    const nadir = new three.Mesh(nadirGeo, nadirMat);
    nadir.rotation.x = -Math.PI * 0.5;
    nadir.position.y = -8.9;
    envScene.add(nadir);

    const canopyGeo = new three.PlaneGeometry(18, 18);
    const canopyMat = makeHdrMat(0x164a55, 1.4);
    disposables.push(canopyGeo);
    const canopy = new three.Mesh(canopyGeo, canopyMat);
    canopy.rotation.x = Math.PI * 0.5;
    canopy.position.y = 8.9;
    envScene.add(canopy);

    const goldStripGeo = new three.PlaneGeometry(1.4, 14);
    const goldStripMat = makeHdrMat(0xf5cc7a, 3.2);
    disposables.push(goldStripGeo);
    for (const sx of [-4.8, 0, 4.8]) {
      const strip = new three.Mesh(goldStripGeo, goldStripMat);
      strip.rotation.x = Math.PI * 0.5;
      strip.position.set(sx, 8.6, 0);
      envScene.add(strip);
    }

    const rimGeo = new three.PlaneGeometry(16, 4.5);
    const rimMat = makeHdrMat(0x5ab2bf, 1.9);
    disposables.push(rimGeo);
    for (const side of [-1, 1] as const) {
      const wallPanel = new three.Mesh(rimGeo, rimMat);
      wallPanel.rotation.y = side * Math.PI * 0.5;
      wallPanel.position.set(-side * 11.8, 2.4, 0);
      envScene.add(wallPanel);
    }

    const bounceGeo = new three.PlaneGeometry(12, 3.8);
    const bounceMat = makeHdrMat(0x9e7832, 1.5);
    disposables.push(bounceGeo);
    const farBounce = new three.Mesh(bounceGeo, bounceMat);
    farBounce.position.set(0, 1.5, -11.8);
    envScene.add(farBounce);
  } else {
    // Moody warm antique sandstone & chandelier gold architectural reflection dome
    const domeGeo = new three.BoxGeometry(24, 18, 24);
    const domeMat = makeHdrMat(0x524739, 0.72);
    domeMat.side = three.BackSide;
    disposables.push(domeGeo);
    envScene.add(new three.Mesh(domeGeo, domeMat));

    // Warm dark oak & crimson rug nadir bounce for realistic floor/furniture undersides
    const nadirGeo = new three.PlaneGeometry(24, 24);
    const nadirMat = makeHdrMat(0x2a1f18, 0.75);
    disposables.push(nadirGeo);
    const nadir = new three.Mesh(nadirGeo, nadirMat);
    nadir.rotation.x = -Math.PI * 0.5;
    nadir.position.y = -8.9;
    envScene.add(nadir);

    // Muted warm plaster ceiling canopy with golden chandelier reflection softboxes
    const canopyGeo = new three.PlaneGeometry(20, 20);
    const canopyMat = makeHdrMat(0x7c6e5a, 0.85);
    disposables.push(canopyGeo);
    const canopy = new three.Mesh(canopyGeo, canopyMat);
    canopy.rotation.x = Math.PI * 0.5;
    canopy.position.y = 8.9;
    envScene.add(canopy);

    // Bright chandelier specular softboxes so floor tiles, gold frames & brass shimmer
    const coveCardGeo = new three.PlaneGeometry(2.6, 2.6);
    const coveCardMat = makeHdrMat(0xffe0a8, 2.8);
    disposables.push(coveCardGeo);
    for (const [cx, cz] of [
      [0, 0],
      [-5.5, -4.5],
      [5.5, -4.5],
      [-5.5, 4.5],
      [5.5, 4.5],
    ] as const) {
      const card = new three.Mesh(coveCardGeo, coveCardMat);
      card.rotation.x = Math.PI * 0.5;
      card.position.set(cx, 8.5, cz);
      envScene.add(card);
    }

    // Subdued warm plaster wall bounce cards around perimeter
    const wallCardGeo = new three.PlaneGeometry(18, 6.2);
    const wallCardMat = makeHdrMat(0x766855, 0.75);
    disposables.push(wallCardGeo);
    for (const side of [-1, 1] as const) {
      const panel = new three.Mesh(wallCardGeo, wallCardMat);
      panel.rotation.y = side * Math.PI * 0.5;
      panel.position.set(-side * 11.7, 1.8, 0);
      envScene.add(panel);
    }
  }

  const envRT = pmrem.fromScene(envScene, 0.04);

  for (const res of disposables) {
    res.dispose();
  }
  envScene.clear();
  pmrem.dispose();

  return {
    texture: envRT.texture,
    renderTarget: envRT,
    dispose() {
      envRT.dispose();
    },
  };
}
