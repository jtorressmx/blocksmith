import type { Point } from '../../shared/types.ts';
import type { Quad, Shape } from './palette.ts';
import type { Block, Space } from './space.ts';

/**
 * Prepare a corner light sampler scoped to the current layer cut.
 * @param space Indexed project cells.
 * @param shapes Baked palette and opacity flags.
 * @param maxY Highest visible layer.
 * @returns A function sampling the three neighbors outside each voxel corner.
 */
export function cornerSampler(space: Space, shapes: Shape[], maxY: number) {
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
    * @returns A linear brightness multiplier.
    */
   function brightness(cell: Block, face: Quad, vertex: Point) {
      const normal = face.cull;
      if (!normal || face.translucent) return 1;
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

   return brightness;
}
