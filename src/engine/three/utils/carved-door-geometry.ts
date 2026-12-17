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
 * Builds a multi-layer photorealistic recessed/beveled palace door leaf aligned with `doorPanelTex` UVs:
 * - Recessed central core field (`width × height × depth*0.72`)
 * - Protruding outer vertical stiles + 3 horizontal rails (top, lock/mid, bottom)
 * - Chamfered inner bolection molding steps & raised central medallion panels on both faces
 * - Sculpted cylindrical hinge barrels along the jamb edge when `hingeSide` is specified
 */
export function createCarvedDoorLeafGeometry(
  three: ThreeNamespace,
  width = 0.76,
  height = 2.84,
  depth = 0.12,
  hingeSide: 'left' | 'right' | 'none' = 'none'
): THREE.BufferGeometry {
  const coreDepth = depth * 0.72;
  const stileW = width * 0.145;
  const midRailY = -height * 0.06;
  const upperPanelH = height * 0.36;
  const lowerPanelH = height * 0.28;
  const upperY = height * 0.205;
  const lowerY = -height * 0.27;
  const panelW = width * 0.54;
  const bolectionW = panelW + 0.075;
  const faceZ = coreDepth * 0.5 + 0.011;
  const medallionZ = coreDepth * 0.5 + 0.022;

  const parts: MergeGeometryPart[] = [
    // Recessed central core slab
    { geometry: new three.BoxGeometry(width, height, coreDepth), matrix: composeDoorMatrix(three, 0, 0, 0) },
    // Left & right raised vertical stiles (creates authentic stepped depth over panel bays)
    {
      geometry: new three.BoxGeometry(stileW, height, depth),
      matrix: composeDoorMatrix(three, -width * 0.5 + stileW * 0.5, 0, 0),
    },
    {
      geometry: new three.BoxGeometry(stileW, height, depth),
      matrix: composeDoorMatrix(three, width * 0.5 - stileW * 0.5, 0, 0),
    },
    // Top, middle lock, and bottom raised horizontal rails
    {
      geometry: new three.BoxGeometry(width - stileW * 2, height * 0.085, depth),
      matrix: composeDoorMatrix(three, 0, height * 0.5 - height * 0.0425, 0),
    },
    {
      geometry: new three.BoxGeometry(width - stileW * 2, height * 0.095, depth),
      matrix: composeDoorMatrix(three, 0, midRailY, 0),
    },
    {
      geometry: new three.BoxGeometry(width - stileW * 2, height * 0.11, depth),
      matrix: composeDoorMatrix(three, 0, -height * 0.5 + height * 0.055, 0),
    },
    // Outer bolection molding steps + raised central chamfered medallions on both faces
    { geometry: new three.BoxGeometry(bolectionW, upperPanelH + 0.06, 0.016), matrix: composeDoorMatrix(three, 0, upperY, faceZ) },
    { geometry: new three.BoxGeometry(bolectionW, upperPanelH + 0.06, 0.016), matrix: composeDoorMatrix(three, 0, upperY, -faceZ) },
    { geometry: new three.BoxGeometry(panelW, upperPanelH, 0.016), matrix: composeDoorMatrix(three, 0, upperY, medallionZ) },
    { geometry: new three.BoxGeometry(panelW, upperPanelH, 0.016), matrix: composeDoorMatrix(three, 0, upperY, -medallionZ) },

    { geometry: new three.BoxGeometry(bolectionW, lowerPanelH + 0.06, 0.016), matrix: composeDoorMatrix(three, 0, lowerY, faceZ) },
    { geometry: new three.BoxGeometry(bolectionW, lowerPanelH + 0.06, 0.016), matrix: composeDoorMatrix(three, 0, lowerY, -faceZ) },
    { geometry: new three.BoxGeometry(panelW, lowerPanelH, 0.016), matrix: composeDoorMatrix(three, 0, lowerY, medallionZ) },
    { geometry: new three.BoxGeometry(panelW, lowerPanelH, 0.016), matrix: composeDoorMatrix(three, 0, lowerY, -medallionZ) },
  ];

  if (hingeSide !== 'none') {
    const hx = hingeSide === 'left' ? -width * 0.5 - 0.008 : width * 0.5 + 0.008;
    for (const hy of [-height * 0.34, 0.04, height * 0.36] as const) {
      parts.push(
        {
          geometry: new three.CylinderGeometry(0.016, 0.016, 0.14, 8),
          matrix: composeDoorMatrix(three, hx, hy, depth * 0.42),
        },
        {
          geometry: new three.CylinderGeometry(0.016, 0.016, 0.14, 8),
          matrix: composeDoorMatrix(three, hx, hy, -depth * 0.42),
        }
      );
    }
  }

  return mergeStaticGeometries(three, parts);
}

/**
 * Builds sculpted satin palace door hardware: stepped beveled escutcheon backplate,
 * keyhole boss, faceted spindle rosette, ergonomic contoured lever handle, and grip collar.
 */
export function createDoorHardwareGeometry(three: ThreeNamespace): THREE.BufferGeometry {
  const parts: MergeGeometryPart[] = [];
  for (const faceSign of [-1, 1] as const) {
    const zPlate = faceSign * 0.068;
    const zTrim = faceSign * 0.077;
    const zShaft = faceSign * 0.098;
    const zLever = faceSign * 0.128;
    parts.push(
      // Multi-step escutcheon backplate
      { geometry: new three.BoxGeometry(0.056, 0.275, 0.012), matrix: composeDoorMatrix(three, 0, 0, zPlate) },
      { geometry: new three.BoxGeometry(0.044, 0.245, 0.010), matrix: composeDoorMatrix(three, 0, 0, zTrim) },
      // Keyhole collar & boss
      { geometry: new three.CylinderGeometry(0.015, 0.016, 0.016, 10), matrix: composeDoorMatrix(three, 0, -0.072, zTrim + faceSign * 0.005) },
      // Faceted lever rosette + spindle neck
      { geometry: new three.CylinderGeometry(0.025, 0.028, 0.014, 12), matrix: composeDoorMatrix(three, 0, 0.036, zTrim + faceSign * 0.006) },
      { geometry: new three.CylinderGeometry(0.017, 0.020, 0.052, 10), matrix: composeDoorMatrix(three, 0, 0.036, zShaft) },
      // Contoured palace lever arm + turned tip
      { geometry: new three.BoxGeometry(0.126, 0.021, 0.018), matrix: composeDoorMatrix(three, -0.052, 0.036, zLever) },
      { geometry: new three.BoxGeometry(0.026, 0.026, 0.024), matrix: composeDoorMatrix(three, -0.108, 0.036, zLever) }
    );
  }
  return mergeStaticGeometries(three, parts);
}
