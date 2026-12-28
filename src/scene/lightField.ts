import type { Shape } from './palette.ts';
import type { Space } from './space.ts';

const steps = [
   [-1, 0, 0],
   [1, 0, 0],
   [0, -1, 0],
   [0, 1, 0],
   [0, 0, -1],
   [0, 0, 1],
];
const west = 1,
   east = 2,
   down = 4,
   up = 8,
   north = 16,
   south = 32;

/** Solve light transport over the visible volume and one layer of exterior air.
 * @param space Indexed project including every render region.
 * @param shapes State-specific emission, filters and partial light barriers.
 * @param maxY Last visible block coordinate, inclusive.
 * @returns A sampler of independent sky and block levels at integer voxel positions.
 */
export function lightField(space: Space, shapes: Shape[], maxY: number) {
   const { min, max } = space.bounds;
   const width = max.x - min.x + 2;
   const plane = width * (max.z - min.z + 2);
   const top = Math.max(min.y, Math.min(maxY + 1, max.y));
   const size = plane * (top - min.y + 2);
   const filter = new Uint8Array(size);
   const barriers = new Uint8Array(size);
   const strides = [-1, 1, -plane, plane, -width, width];
   const block = new Uint8Array(size);
   const sky = new Uint8Array(size).fill(15);
   const buckets: number[][] = Array.from({ length: 16 }, () => []);

   /** Flatten a cell inside the padded volume.
    * @param x East coordinate.
    * @param y Height coordinate.
    * @param z South coordinate.
    * @returns X-fastest cell offset.
    */
   function offset(x: number, y: number, z: number) {
      return (y - min.y + 1) * plane + (z - min.z + 1) * width + x - min.x + 1;
   }

   /** Close a shared boundary when the two opposing shapes cover all four quadrants.
    * @param index Padded cell offset.
    * @param x East coordinate.
    * @param y Height coordinate.
    * @param z South coordinate.
    * @param mask Four coverage bits per side, in the order of the six steps.
    * @returns Nothing.
    */
   function seal(index: number, x: number, y: number, z: number, mask: number) {
      for (let side = 0; side < steps.length; side++) {
         const coverage = (mask >> (side * 4)) & 15;
         if (!coverage) continue;
         const opposite = side ^ 1;
         if (coverage !== 15) {
            const [dx, dy, dz] = steps[side];
            if (y + dy > maxY) continue;
            const other = shapes[space.at(x + dx, y + dy, z + dz)]?.lightMask;
            if (!other || (coverage | ((other >> (opposite * 4)) & 15)) !== 15) continue;
         }
         barriers[index] |= 1 << side;
         barriers[index + strides[side]] |= 1 << opposite;
      }
   }

   /** Diffuse sources from brightest to dimmest through open voxel boundaries.
    * @param levels One channel seeded with its sources and corresponding queued offsets.
    * @returns Nothing.
    */
   function propagate(levels: Uint8Array) {
      /** Queue only improvements, preserving the strongest path across overlapping sources.
       * @param target Neighbor offset within the padded volume.
       * @param source Incoming light level before entering this neighbor.
       * @returns Nothing.
       */
      function spread(target: number, source: number) {
         const level = source - Math.max(1, filter[target]);
         if (level <= levels[target]) return;
         levels[target] = level;
         if (level > 1) buckets[level].push(target);
      }

      for (let level = 15; level > 1; level--) {
         const queue = buckets[level];
         for (const index of queue) {
            if (levels[index] !== level) continue;
            const column = index % plane;
            const x = column % width;
            const closed = barriers[index];
            if (x > 0 && !(closed & west)) spread(index - 1, level);
            if (x < width - 1 && !(closed & east)) spread(index + 1, level);
            if (column >= width && !(closed & north)) spread(index - width, level);
            if (column < plane - width && !(closed & south)) spread(index + width, level);
            if (index >= plane && !(closed & down)) spread(index - plane, level);
            if (index < size - plane && !(closed & up)) spread(index + plane, level);
         }
         queue.length = 0;
      }
   }

   for (const region of space.regions) {
      if (region.bottom > maxY) continue;
      for (const [x, y, z, id] of region.cells) {
         if (y > maxY) continue;
         const index = offset(x, y, z);
         const shape = shapes[id];
         filter[index] = shape.filter;
         block[index] = shape.emission;
         if (shape.emission > 1) buckets[shape.emission].push(index);
         if (shape.lightMask) seal(index, x, y, z, shape.lightMask);
         const closed = barriers[index];
         if (shape.filter || closed & (up | down)) {
            const start = shape.filter || closed & up ? index : index - plane;
            for (let below = start; below >= 0 && sky[below]; below -= plane) sky[below] = 0;
         }
      }
   }
   propagate(block);

   for (let index = 0; index < size - plane; index++) {
      if (sky[index] || filter[index] === 15) continue;
      const closed = barriers[index];
      if (
         (!(closed & up) && sky[index + plane] === 15) ||
         (!(closed & west) && sky[index - 1] === 15) ||
         (!(closed & east) && sky[index + 1] === 15) ||
         (!(closed & north) && sky[index - width] === 15) ||
         (!(closed & south) && sky[index + width] === 15)
      ) {
         const level = 15 - Math.max(1, filter[index]);
         sky[index] = level;
         if (level > 1) buckets[level].push(index);
      }
   }
   propagate(sky);

   /** Read both channels without wrapping across exterior rows or layers.
    * @param x East coordinate.
    * @param y Height coordinate.
    * @param z South coordinate.
    * @returns Sky level in the high byte and block level in the low byte.
    */
   function at(x: number, y: number, z: number) {
      if (x < min.x - 1 || x > max.x || z < min.z - 1 || z > max.z || y < min.y - 1 || y > top)
         return 15 << 8;
      const index = offset(x, y, z);
      return (sky[index] << 8) | block[index];
   }

   return at;
}
