import type * as THREE from 'three';
import type { ThreeNamespace } from '../loader';

export interface PalaceEnvironmentHandle {
  readonly texture: THREE.Texture;
  readonly renderTarget: THREE.WebGLRenderTarget;
  dispose(): void;
}

/**
 * Generates an offscreen GPU cube environment map via PMREMGenerator from a virtual
 * nocturnal palace light dome (< 25ms, zero external HDR/GLB network downloads) so liquid gold
 * and greenish-blue marble exhibit physically based specular highlights and lantern reflections.
 */
export function createPalaceEnvironmentMap(
  three: ThreeNamespace,
  renderer: THREE.WebGLRenderer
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

  // Enclosing deep greenish-blue night atmosphere dome
  const domeGeo = new three.BoxGeometry(24, 18, 24);
  const domeMat = new three.MeshBasicMaterial({
    color: new three.Color(0x0c333c).multiplyScalar(1.6),
    side: three.BackSide,
  });
  disposables.push(domeGeo, domeMat);
  envScene.add(new three.Mesh(domeGeo, domeMat));

  // Dark obsidian nadir reflection floor so downward marble specular stays grounded
  const nadirGeo = new three.PlaneGeometry(24, 24);
  const nadirMat = makeHdrMat(0x03080a, 1.0);
  disposables.push(nadirGeo);
  const nadir = new three.Mesh(nadirGeo, nadirMat);
  nadir.rotation.x = -Math.PI * 0.5;
  nadir.position.y = -8.9;
  envScene.add(nadir);

  // Upper turquoise zenith canopy panel
  const canopyGeo = new three.PlaneGeometry(18, 18);
  const canopyMat = makeHdrMat(0x164a55, 1.4);
  disposables.push(canopyGeo);
  const canopy = new three.Mesh(canopyGeo, canopyMat);
  canopy.rotation.x = Math.PI * 0.5;
  canopy.position.y = 8.9;
  envScene.add(canopy);

  // Overhead warm golden lantern strips (create crisp gold specular glints on moldings & rims)
  const goldStripGeo = new three.PlaneGeometry(1.4, 14);
  const goldStripMat = makeHdrMat(0xf5cc7a, 3.2);
  disposables.push(goldStripGeo);
  for (const sx of [-4.8, 0, 4.8]) {
    const strip = new three.Mesh(goldStripGeo, goldStripMat);
    strip.rotation.x = Math.PI * 0.5;
    strip.position.set(sx, 8.6, 0);
    envScene.add(strip);
  }

  // Lateral moonlit turquoise-silver grazing rim strips for sculpted pillar & bezel highlights
  const rimGeo = new three.PlaneGeometry(16, 4.5);
  const rimMat = makeHdrMat(0x5ab2bf, 1.9);
  disposables.push(rimGeo);
  for (const side of [-1, 1] as const) {
    const wallPanel = new three.Mesh(rimGeo, rimMat);
    wallPanel.rotation.y = side * Math.PI * 0.5;
    wallPanel.position.set(-side * 11.8, 2.4, 0);
    envScene.add(wallPanel);
  }

  // Front & sanctuary warm amber focal bounce cards (controlled brightness to prevent back-wall glare)
  const bounceGeo = new three.PlaneGeometry(12, 3.8);
  const bounceMat = makeHdrMat(0x9e7832, 1.5);
  disposables.push(bounceGeo);
  const farBounce = new three.Mesh(bounceGeo, bounceMat);
  farBounce.position.set(0, 1.5, -11.8);
  envScene.add(farBounce);

  const envRT = pmrem.fromScene(envScene, 0.035);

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
