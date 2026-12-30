import type { Quad, Shape } from './palette.ts';
import { type Block, layerCells, type Region, type Space } from './space.ts';

export type Surfaces = { faces: Quad[]; owners: Block[]; shapes: Shape[] };

/** Test a point against the rendered water surface, including stacked and clipped columns.
 * @param space Indexed cells of the current build.
 * @param shapes Rendered states and fluid faces.
 * @param x East coordinate in blocks.
 * @param y Vertical coordinate in blocks.
 * @param z South coordinate in blocks.
 * @param maxY Highest visible block layer, inclusive.
 * @returns Whether the given point is in visible water.
 */
export function inWater(
   space: Space,
   shapes: Shape[],
   x: number,
   y: number,
   z: number,
   maxY: number
) {
   const cx = Math.floor(x);
   const cy = Math.floor(y);
   const cz = Math.floor(z);
   if (cy > maxY) return false;
   const liquid = shapes[space.at(cx, cy, cz)]?.liquid;
   if (liquid?.type !== 'water') return false;
   if (cy < maxY && shapes[space.at(cx, cy + 1, cz)]?.liquid?.type === 'water') return true;
   return liquid.surface.some(
      (face) => face.fluid === 'water' && face.cull?.[1] === 1 && face.corners[0][1] > y - cy
   );
}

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
   for (const cell of layerCells(region, space, maxY)) {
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
