import type { BufferAttribute } from 'three';

import type { Point } from '../../shared/types.ts';
import { lightField } from './lightField.ts';
import type { Quad, Shape } from './palette.ts';
import type { Block, Space } from './space.ts';
import type { Surfaces } from './visibility.ts';

/**
 * Prepare a corner light sampler scoped to the current layer cut.
 * @param space Indexed project cells.
 * @param shapes Baked palette and opacity flags.
 * @param maxY Highest visible layer.
 * @returns A writer for vertex light coordinates and corner brightness in a chunk.
 */
export function cornerSampler(space: Space, shapes: Shape[], maxY: number) {
   const light = lightField(space, shapes, maxY);

   /**
    * Find a full occluder, accounting for the slice boundary.
    * @param x East coordinate.
    * @param y Height coordinate.
    * @param z South coordinate.
    * @returns One for an opaque cube, zero for open space.
    */
   function covered(x: number, y: number, z: number) {
      return y <= maxY && shapes[space.at(x, y, z)]?.opaque ? 1 : 0;
   }

   /**
    * Darken recessed unit corners while leaving inset details and glass unchanged.
    * @param cell Owning voxel.
    * @param face Quad under construction.
    * @param vertex Local-space corner.
    * @returns A display-space brightness multiplier.
    */
   function brightness(cell: Block, face: Quad, vertex: Point) {
      const normal = face.boundary;
      if (!normal || !face.smooth || face.translucent) return 1;
      const sx = vertex[0] * 2 - 1;
      const sy = vertex[1] * 2 - 1;
      const sz = vertex[2] * 2 - 1;
      if (Math.abs(sx) !== 1 || Math.abs(sy) !== 1 || Math.abs(sz) !== 1) return 1;
      const x = cell[0] + normal[0];
      const y = cell[1] + normal[1];
      const z = cell[2] + normal[2];
      const a = normal[0] ? covered(x, y + sy, z) : covered(x + sx, y, z);
      const b = normal[2] ? covered(x, y + sy, z) : covered(x, y, z + sz);
      if (a && b) return 0.58;
      const diagonal = covered(cell[0] + sx, cell[1] + sy, cell[2] + sz);
      return 1 - 0.14 * (a + b + diagonal);
   }

   /** Update vertex lighting without modifying geometry or inspection data.
    * @param surfaces Visible quads and their owning cells.
    * @param lighting Three bytes per vertex for block, sky and shaded brightness.
    * @returns Nothing.
    */
   function illuminate(surfaces: Surfaces, lighting: BufferAttribute) {
      for (let i = 0; i < surfaces.faces.length; i++) {
         const cell = surfaces.owners[i];
         const face = surfaces.faces[i];
         const step = face.boundary;
         const levels = step
            ? light(cell[0] + step[0], cell[1] + step[1], cell[2] + step[2])
            : light(cell[0], cell[1], cell[2]);
         const block = Math.max(face.light, levels & 255) * 16;
         const sky = (levels >> 8) * 16;
         for (let j = 0; j < 4; j++) {
            const shade = face.shade * brightness(cell, face, face.corners[j]);
            lighting.setXYZ(i * 4 + j, block, sky, Math.round(shade * 255));
         }
      }
      lighting.needsUpdate = true;
   }

   return illuminate;
}
