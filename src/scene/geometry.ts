import { BufferAttribute, BufferGeometry } from 'three';

import type { cornerSampler } from './occlusion.ts';
import { blockOffset } from './offset.ts';
import type { Surfaces } from './visibility.ts';

/**
 * Write a chunk pass with grid-aligned liquids and independently displaced solids.
 * @param surfaces Visible quads, voxel owners and palette with column displacement rules.
 * @param sample Optional brightness sampler for an owner, face and vertex. Omit for unlit tints.
 * @returns Geometry and its positions for orthographic framing.
 */
export function meshSurfaces(surfaces: Surfaces, sample?: ReturnType<typeof cornerSampler>) {
   const count = surfaces.faces.length;
   const positions = new Float32Array(count * 12);
   const normals = sample ? new Int8Array(count * 12) : undefined;
   const colors = new Uint8Array(count * 12);
   const uvs = new Float32Array(count * 8);
   const indices = count < 16384 ? new Uint16Array(count * 6) : new Uint32Array(count * 6);
   let x = 0,
      y = 0,
      z = 0;
   for (let i = 0; i < count; i++) {
      const owner = surfaces.owners[i];
      const { corners, normal, rgb, uv, fluid } = surfaces.faces[i];
      if (owner !== surfaces.owners[i - 1] || fluid !== surfaces.faces[i - 1].fluid) {
         const [cx, cy, cz, id] = owner;
         const [dx, dy, dz] = blockOffset(fluid ? undefined : surfaces.shapes[id].offset, cx, cz);
         x = cx + dx;
         y = cy + dy;
         z = cz + dz;
      }
      for (let j = 0; j < 4; j++) {
         const offset = i * 12 + j * 3;
         const vertex = corners[j];
         positions[offset] = x + vertex[0];
         positions[offset + 1] = y + vertex[1];
         positions[offset + 2] = z + vertex[2];
         if (normals) {
            normals[offset] = Math.round(normal.x * 127);
            normals[offset + 1] = Math.round(normal.y * 127);
            normals[offset + 2] = Math.round(normal.z * 127);
         }
         const light = sample ? 255 * sample(owner, surfaces.faces[i], vertex) : 255;
         colors[offset] = Math.round(rgb.r * light);
         colors[offset + 1] = Math.round(rgb.g * light);
         colors[offset + 2] = Math.round(rgb.b * light);
      }
      uvs.set(uv, i * 8);
      const base = i * 4;
      const index = i * 6;
      indices[index] = base;
      indices[index + 1] = base + 1;
      indices[index + 2] = base + 2;
      indices[index + 3] = base;
      indices[index + 4] = base + 2;
      indices[index + 5] = base + 3;
   }
   const geometry = new BufferGeometry();
   geometry.setAttribute('position', new BufferAttribute(positions, 3));
   if (normals) geometry.setAttribute('normal', new BufferAttribute(normals, 3, true));
   geometry.setAttribute('color', new BufferAttribute(colors, 3, true));
   geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
   geometry.setIndex(new BufferAttribute(indices, 1));
   geometry.computeBoundingBox();
   geometry.computeBoundingSphere();
   return { geometry, positions };
}
