import type { Quad, Shape } from './palette.ts';
import type { Block, Region, Space } from './space.ts';

export type Surfaces = { faces: Quad[]; owners: Block[]; shapes: Shape[] };

/**
 * Cull internal boundaries across regions and connect liquid layers below the visible cut.
 * @param region Chunk under construction.
 * @param space Occupancy index shared by all chunks.
 * @param shapes Preprocessed palette.
 * @param maxY Highest visible block coordinate, inclusive.
 * @returns Opaque and translucent passes with their owning cells and shared palette.
 */
export function visibleSurfaces(region: Region, space: Space, shapes: Shape[], maxY: number) {
   const solid: Surfaces = { faces: [], owners: [], shapes };
   const blend: Surfaces = { faces: [], owners: [], shapes };
   for (const cell of region.cells) {
      const [x, y, z, id] = cell;
      if (y > maxY) continue;
      const { faces, liquid } = shapes[id];
      const submerged =
         liquid && y < maxY && shapes[space.at(x, y + 1, z)]?.liquid?.type === liquid.type;
      const visible = liquid ? (submerged ? liquid.submerged : liquid.surface) : faces;
      for (const face of visible) {
         const step = face.cull;
         if (step && y + step[1] <= maxY) {
            const other = space.at(x + step[0], y + step[1], z + step[2]);
            if (
               other >= 0 &&
               (shapes[other].opaque ||
                  (other === id && face.translucent) ||
                  (face.fluid && shapes[other].liquid?.type === face.fluid))
            )
               continue;
         }
         const list = face.translucent ? blend : solid;
         list.faces.push(face);
         list.owners.push(cell);
      }
   }
   return { solid, blend };
}
