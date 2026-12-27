import type { Draft } from './draft.ts';

/** Construct a terraced meadow and southern path.
 * @param d Plan to landscape.
 * @param width Half width in blocks.
 * @param depth Half depth in blocks.
 * @returns Nothing.
 */
export function meadow(d: Draft, width: number, depth: number) {
   for (let x = -width; x <= width; x++)
      for (let z = -depth; z <= depth; z++) {
         const edge = width + depth - Math.abs(x) - Math.abs(z);
         const seed = Math.abs(x * 7 + z * 31);
         if (edge < 3 + (seed % 3)) continue;
         d.put(x, -1, z, seed % 4 ? 'dirt' : 'andesite');
         const path = z > 0 && Math.abs(x) < 2;
         d.put(x, 0, z, path ? (seed % 3 ? 'dirt_path' : 'coarse_dirt') : 'grass_block');
         if (!path && (Math.abs(x) > width - 3 || Math.abs(z) > depth - 3) && seed % 4 === 0)
            d.put(x, 1, z, ['poppy', 'dandelion', 'fern', 'azure_bluet', 'short_grass'][seed % 5]);
      }
}

/** Grow a spruce with stepped, persistent boughs.
 * @param d Destination plan.
 * @param x Trunk column.
 * @param z Trunk row.
 * @param height Tree tip elevation.
 * @returns Nothing.
 */
export function pine(d: Draft, x: number, z: number, height: number) {
   for (let y = 3; y <= height; y++) {
      const r = y === height ? 0 : 1 + Math.floor((height - y) / 4) - (y % 3 === 0 ? 1 : 0);
      for (let a = -r; a <= r; a++)
         for (let b = -r; b <= r; b++)
            if (Math.abs(a) + Math.abs(b) <= r + 1)
               d.put(x + a, y, z + b, 'spruce_leaves[persistent=true]');
   }
   d.box([x, 1, z], [x, height - 2, z], 'spruce_log');
}
