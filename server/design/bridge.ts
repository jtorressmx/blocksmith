import { Draft } from './draft.ts';

/** Connect two banks with a stepped, lantern-lit crossing. No inputs.
 * @returns Arched stone bridge over a blue channel.
 */
export function bridge() {
   const d = new Draft();
   for (let x = -13; x <= 13; x++) {
      const ax = Math.abs(x);
      const y = 6 - Math.floor((ax * ax) / 32);
      const low = Math.max(0, y - (ax > 7 ? ax - 5 : 1));
      d.box([x, -1, -6], [x, -1, 6], 'gravel');
      d.box([x, 0, -6], [x, 0, 6], ax > 9 ? 'grass_block' : 'blue_stained_glass');
      d.box([x, low, -2], [x, y, 2], 'stone_bricks');
      d.box([x, y, -1], [x, y, 1], 'spruce_planks');
      for (const s of [-2, 2]) {
         d.put(x, y + 1, s, 'stone_brick_wall[east=low,west=low,up=false]');
         if (ax % 5 === 0) {
            d.box([x, y + 1, s], [x, y + 3, s], 'stripped_dark_oak_log');
            d.put(x, y + 4, s, 'lantern');
         }
      }
   }
   return d.finish();
}
