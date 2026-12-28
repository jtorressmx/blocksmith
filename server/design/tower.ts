import { Draft } from './draft.ts';
import { meadow, pine } from './garden.ts';

/** Raise a stone lookout with a gated entrance, a watch bell and a blue spire. No inputs.
 * @returns A hollow castle tower on a spruce hill.
 */
export function tower() {
   const d = new Draft();
   meadow(d, 10, 10);
   pine(d, -7, 0, 14);
   pine(d, 7, -4, 10);
   pine(d, -6, 5, 8);
   for (let y = 1; y <= 19; y++) {
      const r = y < 3 || y === 12 || y === 15 ? 5 : y === 13 || y === 14 ? 6 : 4;
      for (let x = -r; x <= r; x++)
         for (let z = -r; z <= r; z++) {
            const dist = Math.hypot(x, z);
            if (dist > r + 0.43 || (dist < r - 1.12 && y !== 13)) continue;
            const p = Math.abs(x * 19 + z * 5 + y * 7);
            if (y === 14 && p % 2) continue;
            d.put(
               x,
               y,
               z,
               y === 13 || y === 15
                  ? 'polished_andesite'
                  : y > 15
                    ? 'dark_oak_log'
                    : p % 9 === 0
                      ? 'mossy_stone_bricks'
                      : p % 4
                        ? 'stone_bricks'
                        : 'andesite'
            );
         }
   }
   for (const s of [-1, 1]) {
      for (const level of [6, 10, 17]) {
         d.box(
            [0, level - 1, Math.min(3 * s, 4 * s)],
            [0, level, Math.max(3 * s, 4 * s)],
            'yellow_stained_glass'
         );
         d.box(
            [Math.min(3 * s, 4 * s), level - 1, 0],
            [Math.max(3 * s, 4 * s), level, 0],
            'yellow_stained_glass'
         );
      }
      for (const t of [-1, 1]) {
         d.box([s * 3, 1, t * 3], [s * 3, 12, t * 3], 'cobblestone');
         d.box([s * 4, 9, t * 4], [s * 4, 12, t * 4], 'spruce_log');
         d.put(s * 4, 15, t * 4, 'lantern');
      }
   }
   d.box([-1, 1, 3], [1, 3, 5], '');
   d.box([-1, 0, 3], [1, 0, 7], 'stone_bricks');
   for (const x of [-1, 1]) d.box([x, 1, 5], [x, 2, 5], 'stone_bricks');
   d.put(0, 1, 5, 'spruce_fence_gate[facing=south]');
   d.put(0, 1, 6, 'stone_pressure_plate');
   d.put(-2, 2, 6, 'stone_button[face=wall,facing=south]');
   d.put(2, 1, 7, 'stone_bricks');
   d.put(2, 2, 7, 'bell[attachment=floor,facing=south]');
   d.put(2, 1, 2, 'barrel[facing=up]');
   for (let y = 19; y < 29; y++) {
      const r = Math.max(1, 6 - Math.floor((y - 18) * 0.65));
      for (let x = -r; x <= r; x++)
         for (let z = -r; z <= r; z++)
            if (Math.hypot(x, z) <= r + 0.4)
               d.put(
                  x,
                  y,
                  z,
                  y === 19 ? 'dark_oak_planks' : y % 3 ? 'warped_planks' : 'dark_prismarine'
               );
   }
   d.box([0, 29, 0], [0, 33, 0], 'dark_oak_fence');
   d.put(0, 34, 0, 'gold_block');
   d.box([1, 31, 0], [3, 33, 0], 'red_wool');
   d.box([4, 30, 0], [5, 32, 0], 'red_wool');
   return d.finish([{ id: 'villager', position: [2.5, 1, 8.5], yaw: 45 }]);
}
