import { type BufferAttribute, MathUtils } from 'three';

import { lightField } from './lightField.ts';
import type { Shape } from './palette.ts';
import type { Space } from '../space.ts';
import type { Surfaces } from './visibility.ts';

/**
 * Prepare smooth lighting scoped to the current layer cut and shared across chunk seams.
 * @param space Indexed project cells.
 * @param shapes Baked palette and opacity flags.
 * @param maxY Highest visible layer.
 * @returns A writer for vertex light coordinates and corner brightness in a chunk.
 */
export function cornerSampler(space: Space, shapes: Shape[], maxY: number) {
   const { offset, strides, sky, block, filter, barriers } = lightField(space, shapes, maxY);
   const blockCorners = new Uint8Array(4);
   const skyCorners = new Uint8Array(4);
   const occlusion = new Uint8Array(4);

   /** Gather the four cells touching a corner without leaking light through closed edges.
    * @param center Cell in the face's lighting plane.
    * @param u First tangent axis.
    * @param v Second tangent axis.
    * @returns Nothing. Populates the reusable four-corner light and occlusion arrays.
    */
   function gather(center: number, u: number, v: number) {
      const closed = barriers[center];
      for (let corner = 0; corner < 4; corner++) {
         const horizontal = 2 * u + (corner & 1);
         const vertical = 2 * v + (corner >> 1);
         const a = center + strides[horizontal];
         const b = center + strides[vertical];
         const diagonal = a + strides[vertical];
         const wallA = !!(closed & (1 << horizontal)) || filter[a] === 15;
         const wallB = !!(closed & (1 << vertical)) || filter[b] === 15;
         const blocked =
            (wallA || !!(barriers[a] & (1 << vertical))) &&
            (wallB || !!(barriers[b] & (1 << horizontal)));
         const wallC = blocked || filter[diagonal] === 15;
         const i = wallA ? center : a;
         const j = wallB ? center : b;
         const k = wallC ? center : diagonal;
         blockCorners[corner] = 4 * (block[center] + block[i] + block[j] + block[k]);
         skyCorners[corner] = 4 * (sky[center] + sky[i] + sky[j] + sky[k]);
         occlusion[corner] = 255 - 51 * (Number(wallA) + Number(wallB) + Number(wallC));
      }
   }

   /** Interpolate partial faces in their local tangent plane.
    * @param values Samples at the four unit corners.
    * @param s Coordinate along the first tangent from zero to one.
    * @param t Coordinate along the second tangent from zero to one.
    * @returns The interpolated channel in byte units.
    */
   function interpolate(values: Uint8Array, s: number, t: number) {
      return MathUtils.lerp(
         MathUtils.lerp(values[0], values[1], s),
         MathUtils.lerp(values[2], values[3], s),
         t
      );
   }

   /** Update vertex lighting without modifying geometry or inspection data.
    * @param surfaces Visible quads and their owning cells.
    * @param lighting Block and sky in sixteenths of a level plus shaded brightness per vertex.
    * @returns Nothing.
    */
   function illuminate(surfaces: Surfaces, lighting: BufferAttribute) {
      for (let i = 0; i < surfaces.faces.length; i++) {
         const cell = surfaces.owners[i];
         const face = surfaces.faces[i];
         if (shapes[cell[3]].entity || (face.fluid && space.flow.size)) {
            const x = Math.floor(cell[0]),
               y = Math.floor(cell[1]),
               z = Math.floor(cell[2]);
            const { min, max } = space.bounds;
            const inside =
               x >= min.x && x < max.x && y >= min.y && y <= maxY && z >= min.z && z < max.z;
            const index = inside ? offset(x, y, z) : -1;
            const shade = Math.round(face.shade * 255);
            for (let j = 0; j < 4; j++)
               lighting.setXYZ(i * 4 + j, (block[index] ?? 0) * 16, (sky[index] ?? 15) * 16, shade);
            continue;
         }
         const owner = offset(cell[0], cell[1], cell[2]);
         const center = face.flush ? owner + strides[face.side] : owner;
         const minimum = face.light * 16;
         if (!face.smooth) {
            const local = Math.max(minimum, block[center] * 16);
            const shade = Math.round(face.shade * 255);
            for (let j = 0; j < 4; j++) lighting.setXYZ(i * 4 + j, local, sky[center] * 16, shade);
            continue;
         }
         const u = ((face.side >> 1) + 1) % 3;
         const v = (u + 1) % 3;
         gather(center, u, v);
         for (let j = 0; j < 4; j++) {
            const s = MathUtils.clamp(face.corners[j][u], 0, 1);
            const t = MathUtils.clamp(face.corners[j][v], 0, 1);
            const local = Math.max(minimum, Math.round(interpolate(blockCorners, s, t)));
            const ambient = Math.round(interpolate(skyCorners, s, t));
            const shade = face.translucent ? 255 : interpolate(occlusion, s, t);
            lighting.setXYZ(i * 4 + j, local, ambient, Math.round(face.shade * shade));
         }
      }
      lighting.needsUpdate = true;
   }

   return illuminate;
}
