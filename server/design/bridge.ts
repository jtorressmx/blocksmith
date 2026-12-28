import { Draft } from './draft.ts';

/** Connect two banks with gated approaches and a lantern-lit crossing. No inputs.
 * @returns Arched stone bridge over a contained water channel.
 */
export function bridge() {
   const d = new Draft();
   for (let x = -13; x <= 13; x++) {
      const ax = Math.abs(x);
      const y = 6 - Math.floor((ax * ax) / 32);
      const low = Math.max(0, y - (ax > 7 ? ax - 5 : 1));
      d.box([x, -1, -6], [x, -1, 6], 'gravel');
      d.box([x, 0, -6], [x, 0, 6], ax > 9 ? 'grass_block' : 'gravel');
      if (ax <= 9) d.box([x, 0, -5], [x, 0, 5], 'water[level=0]');
      d.box([x, low, -2], [x, y, 2], 'stone_bricks');
      const lower = 6 - Math.floor((ax + 1) ** 2 / 32);
      const deck =
         ax < 13 && lower < y
            ? 'spruce_stairs[facing=' + (x > 0 ? 'west' : 'east') + ']'
            : 'spruce_planks';
      d.box([x, y, -1], [x, y, 1], deck);
      for (const s of [-2, 2]) {
         d.put(x, y + 1, s, 'stone_brick_wall');
         if (ax % 5 === 0) {
            d.box([x, y + 1, s], [x, y + 3, s], 'stripped_dark_oak_log');
            d.put(x, y + 4, s, 'lantern');
         }
      }
   }
   for (const s of [-1, 1]) {
      const facing = s > 0 ? 'west' : 'east';
      d.box([Math.min(s * 14, s * 15), -1, -3], [Math.max(s * 14, s * 15), 0, 7], 'stone_bricks');
      d.box([s * 14, 1, -1], [s * 14, 1, 1], 'stone_brick_stairs[facing=' + facing + ']');
      d.put(s * 10, 4, 0, 'heavy_weighted_pressure_plate');
      d.put(s * 8, 5, 0, 'spruce_fence_gate[facing=' + facing + ']');
      for (const z of [-1, 1]) d.put(s * 8, 5, z, 'spruce_fence');
   }
   d.box([-13, -1, 7], [13, 0, 7], 'gravel');
   return d.finish();
}
