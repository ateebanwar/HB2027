import type * as THREE from 'three';
import type { ThreeNamespace } from '../loader';

export interface MergeGeometryPart {
  readonly geometry: THREE.BufferGeometry;
  readonly matrix?: THREE.Matrix4;
}

/**
 * Merges static BufferGeometries (with optional transforms) into a single BufferGeometry
 * with normalized position, normal, and uv attributes so architectural motifs share one draw call.
 */
export function mergeStaticGeometries(
  three: ThreeNamespace,
  parts: readonly MergeGeometryPart[]
): THREE.BufferGeometry {
  const prepared: THREE.BufferGeometry[] = [];
  let totalVertices = 0;

  for (const part of parts) {
    const nonIndexed = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    if (part.matrix) {
      nonIndexed.applyMatrix4(part.matrix);
    }
    if (!nonIndexed.getAttribute('normal')) {
      nonIndexed.computeVertexNormals();
    }
    const posAttr = nonIndexed.getAttribute('position');
    totalVertices += posAttr.count;
    prepared.push(nonIndexed);
  }

  const positions = new Float32Array(totalVertices * 3);
  const normals = new Float32Array(totalVertices * 3);
  const uvs = new Float32Array(totalVertices * 2);

  let offset = 0;
  for (const geo of prepared) {
    const posAttr = geo.getAttribute('position');
    const normAttr = geo.getAttribute('normal');
    const uvAttr = geo.getAttribute('uv');
    const count = posAttr.count;

    for (let i = 0; i < count; i += 1) {
      const dst3 = (offset + i) * 3;
      const dst2 = (offset + i) * 2;
      positions[dst3] = posAttr.getX(i);
      positions[dst3 + 1] = posAttr.getY(i);
      positions[dst3 + 2] = posAttr.getZ(i);
      normals[dst3] = normAttr.getX(i);
      normals[dst3 + 1] = normAttr.getY(i);
      normals[dst3 + 2] = normAttr.getZ(i);
      uvs[dst2] = uvAttr ? uvAttr.getX(i) : 0;
      uvs[dst2 + 1] = uvAttr ? uvAttr.getY(i) : 0;
    }

    offset += count;
    geo.dispose();
  }

  for (const part of parts) {
    part.geometry.dispose();
  }

  const merged = new three.BufferGeometry();
  merged.setAttribute('position', new three.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new three.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new three.BufferAttribute(uvs, 2));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}
