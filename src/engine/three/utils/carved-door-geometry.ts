import type * as THREE from 'three';
import type { ThreeNamespace } from '../loader';
import { mergeStaticGeometries, type MergeGeometryPart } from './geometry-merge';

function composeDoorMatrix(
  three: ThreeNamespace,
  x: number,
  y: number,
  z: number,
  rotY = 0
): THREE.Matrix4 {
  const m = new three.Matrix4();
  const q = new three.Quaternion().setFromEuler(new three.Euler(0, rotY, 0, 'YXZ'));
  m.compose(new three.Vector3(x, y, z), q, new three.Vector3(1, 1, 1));
  return m;
}

/**
 * Builds a multi-depth photorealistic recessed/beveled palace door leaf aligned with `doorPanelTex` UVs:
 * - Main carved stile-and-rail slab (`width × height × depth`)
 * - Upper & lower raised chamfered panel reliefs protruding on both faces for 3D shadow catch.
 */
export function createCarvedDoorLeafGeometry(
  three: ThreeNamespace,
  width = 0.76,
  height = 2.84,
  depth = 0.12
): THREE.BufferGeometry {
  const panelW = width * 0.58;
  const upperH = height * 0.34;
  const lowerH = height * 0.26;
  const upperY = height * 0.185;
  const lowerY = -height * 0.265;
  const faceZ = depth * 0.5 + 0.008;

  const parts: MergeGeometryPart[] = [
    { geometry: new three.BoxGeometry(width, height, depth), matrix: composeDoorMatrix(three, 0, 0, 0) },
    // Front & back upper raised bevel panels
    { geometry: new three.BoxGeometry(panelW, upperH, 0.018), matrix: composeDoorMatrix(three, 0, upperY, faceZ) },
    { geometry: new three.BoxGeometry(panelW, upperH, 0.018), matrix: composeDoorMatrix(three, 0, upperY, -faceZ) },
    // Front & back lower raised bevel panels
    { geometry: new three.BoxGeometry(panelW, lowerH, 0.018), matrix: composeDoorMatrix(three, 0, lowerY, faceZ) },
    { geometry: new three.BoxGeometry(panelW, lowerH, 0.018), matrix: composeDoorMatrix(three, 0, lowerY, -faceZ) },
  ];

  return mergeStaticGeometries(three, parts);
}

/**
 * Builds sculpted brass door hardware: vertical beveled escutcheon backplate, keyhole collar,
 * and ergonomic horizontal lever handle on both inner & outer door faces.
 */
export function createDoorHardwareGeometry(three: ThreeNamespace): THREE.BufferGeometry {
  const parts: MergeGeometryPart[] = [];
  for (const faceSign of [-1, 1] as const) {
    const zPlate = faceSign * 0.068;
    const zShaft = faceSign * 0.095;
    const zLever = faceSign * 0.122;
    parts.push(
      // Vertical beveled escutcheon plate
      { geometry: new three.BoxGeometry(0.048, 0.24, 0.012), matrix: composeDoorMatrix(three, 0, 0, zPlate) },
      // Keyhole boss
      { geometry: new three.CylinderGeometry(0.014, 0.014, 0.014, 10), matrix: composeDoorMatrix(three, 0, -0.065, zPlate + faceSign * 0.005) },
      // Lever rose + spindle neck
      { geometry: new three.CylinderGeometry(0.02, 0.022, 0.048, 10), matrix: composeDoorMatrix(three, 0, 0.03, zShaft) },
      // Sculpted horizontal brass lever handle
      { geometry: new three.BoxGeometry(0.115, 0.022, 0.018), matrix: composeDoorMatrix(three, -0.042, 0.03, zLever) }
    );
  }
  return mergeStaticGeometries(three, parts);
}
