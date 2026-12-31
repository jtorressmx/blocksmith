import type { Point } from '../../../shared/types.ts';
import type { Quad, Shape } from './palette.ts';
import { type Block, layerCells, type Region, type Space } from '../space.ts';

export type Surfaces = { faces: Quad[]; owners: Block[]; shapes: Shape[] };

/** Join exposed water surfaces at one shared grid corner, weighting sources more heavily.
 * @param space Current occupancy including simulated streams.
 * @param shapes Palette containing fluid heights.
 * @param x Integer east coordinate of the corner.
 * @param y Water layer.
 * @param z Integer south coordinate of the corner.
 * @param maxY Highest visible layer.
 * @returns Corner height above the water cell floor.
 */
function cornerHeight(
   space: Space,
   shapes: Shape[],
   x: number,
   y: number,
   z: number,
   maxY: number
) {
   let sum = 0,
      weights = 0;
   for (let i = x - 1; i <= x; i++)
      for (let j = z - 1; j <= z; j++) {
         const liquid = shapes[space.at(i, y, j)]?.liquid;
         if (liquid?.type !== 'water') continue;
         if (y < maxY && shapes[space.at(i, y + 1, j)]?.liquid?.type === 'water') return 1;
         const weight = liquid.height >= 0.8 ? 10 : 1;
         sum += liquid.height * weight;
         weights += weight;
      }
   return weights ? sum / weights : 0;
}

/** Match the adjoining glass surface, including individual arms of stacked panes.
 * @param face Boundary quad with a neighbor in its culling direction.
 * @param adjacent Neighbor of the same glass material.
 * @returns Whether the opposite side covers the same cross section.
 */
function joinsGlass(face: Quad, adjacent: Shape) {
   if (!adjacent.glass?.endsWith('_pane')) return true;
   const [a, , b] = face.corners;
   for (const other of adjacent.faces) {
      if (!other.flush || other.side !== (face.side ^ 1)) continue;
      if (face.side !== 2 && face.side !== 3) return true;
      const [c, , d] = other.corners;
      if (a[0] + b[0] === c[0] + d[0] && a[2] + b[2] === c[2] + d[2]) return true;
   }
   return false;
}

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
   const shape = shapes[space.at(cx, cy, cz)];
   const liquid = shape?.liquid;
   if (liquid?.type !== 'water') return false;
   const u = x - cx,
      v = z - cz,
      h = y - cy;
   if (
      shape.collision.some(
         ([x0, y0, z0, x1, y1, z1]) => u >= x0 && u < x1 && h >= y0 && h < y1 && v >= z0 && v < z1
      )
   )
      return false;
   if (cy < maxY && shapes[space.at(cx, cy + 1, cz)]?.liquid?.type === 'water') return true;
   if (shape.faces !== liquid.surface) return h < liquid.height;
   const a = cornerHeight(space, shapes, cx, cy, cz, maxY);
   const b = cornerHeight(space, shapes, cx + 1, cy, cz + 1, maxY);
   const c = cornerHeight(space, shapes, cx + Number(u > v), cy, cz + Number(v > u), maxY);
   return h < a * (1 - Math.max(u, v)) + b * Math.min(u, v) + c * Math.abs(u - v);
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
      const { faces, glass, liquid } = shapes[id];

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
                  (glass &&
                     !face.fluid &&
                     glass === shapes[other].glass &&
                     joinsGlass(face, shapes[other])) ||
                  (!glass && other === id && face.translucent) ||
                  (face.fluid && shapes[other].liquid?.type === face.fluid))
            )
               continue;
         }
         const list = face.translucent ? blend : solid;
         if (
            face.fluid === 'water' &&
            !submerged &&
            liquid?.surface === faces &&
            step?.[1] !== -1
         ) {
            const corners = face.corners.map(([u, h, v]): Point => [
               u,
               h ? cornerHeight(space, shapes, x + u, y, z + v, maxY) : 0,
               v,
            ]);
            list.faces.push({ ...face, corners });
         } else list.faces.push(face);
         list.owners.push(cell);
      }
   }
   return { solid, blend };
}
