import type { TestEvent } from './behavior.ts';
import { type Cuboid, surface } from './cuboids.ts';
import { corners, normals, sides } from './faces.ts';
import type { Structure } from './model-parts.ts';
import type { Point } from './types.ts';

type Hit = NonNullable<TestEvent['hit']>;

/** Locate the sole owner of an already validated rigid prism.
 * @param box Occupied cuboid in the rest grid.
 * @param structure Validated whole-cuboid selections.
 * @returns Direct part ID or undefined for unassigned geometry.
 */
export function blockOwner(box: Cuboid, structure?: Structure) {
   return structure?.parts.find((part) =>
      part.regions?.some(
         ({ at, size, keys }) =>
            (!keys || keys.includes(box.color)) &&
            box.at.every((n, i) => n >= at[i] && n < at[i] + size[i])
      )
   )?.id;
}

/** Project a face texel to its solid voxel, rejecting internal surfaces.
 * @param boxes All prisms of one effective appearance.
 * @param hit Cuboid origin and outward face coordinates.
 * @returns Addressed prism and voxel, or undefined for absent or buried contact.
 */
export function blockContact(boxes: Cuboid[], hit: Hit) {
   const box = boxes.find(({ at }) => at.every((n, i) => n === (hit.at?.[i] ?? 0)));
   if (!box) return;
   const { face, u, v } = hit;
   const { width, height } = surface(box, face);
   if (u >= width || v >= height) return;
   const [x, y, z] = box.at;
   const [w, h, d] = box.size;
   const [start, down, , right] = corners(face, box.at, [x + w, y + h, z + d]);
   const normal = normals[face];
   const voxel: Point = [0, 0, 0];
   for (let i = 0; i < 3; i++)
      voxel[i] = Math.floor(
         start[i] +
            ((right[i] - start[i]) * (u + 0.5)) / width +
            ((down[i] - start[i]) * (v + 0.5)) / height -
            normal[i] * 0.5
      );
   if (
      boxes.some(({ at, size }) =>
         voxel.every((n, i) => n + normal[i] >= at[i] && n + normal[i] < at[i] + size[i])
      )
   )
      return;
   return { box, voxel };
}

/** Pick a concrete surface sample for a part rehearsal.
 * @param boxes Rigid block geometry.
 * @param structure Whole-cuboid ownership.
 * @param partId Direct owner being tested.
 * @returns A face address, or undefined for a hidden or transform-only part.
 */
export function partContact(boxes: Cuboid[], structure: Structure | undefined, partId: string) {
   for (const box of boxes) {
      if (blockOwner(box, structure) !== partId) continue;
      for (const face of sides) {
         const { width, height } = surface(box, face);
         for (let v = 0; v < height; v++)
            for (let u = 0; u < width; u++) {
               const hit = { at: box.at, face, u, v };
               if (blockContact(boxes, hit)) return hit;
            }
      }
   }
}
