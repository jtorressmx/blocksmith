import { Draft } from './draft.ts';
import { meadow } from './garden.ts';

/** Assemble a two-tiered pavilion with altar candles and flowering cherry trees. No inputs.
 * @returns A traversable open shrine.
 */
export function shrine() {
   const d = new Draft();
   meadow(d, 15, 11);
   for (const s of [-1, 1]) {
      const x = s * 11;
      d.box([x, 1, -1], [x, 7, -1], 'cherry_log');
      d.box([x - 2, 5, -1], [x + 2, 5, -1], 'cherry_log[axis=x]');
      for (let a = -4; a <= 4; a++)
         for (let b = -4; b <= 4; b++) {
            const distance = Math.abs(a) + Math.abs(b);
            if (distance > 6) continue;
            const y = 9 - Math.floor(distance / 3);
            d.box(
               [x + a, y - 2 + ((a * b) % 2), b - 1],
               [x + a, y, b - 1],
               'cherry_leaves[persistent=true]'
            );
         }
      d.box([s * 4, 1, 8], [s * 4, 2, 8], 'stone_brick_wall');
      d.put(s * 4, 3, 8, 'lantern');
   }
   d.box([-6, 1, -5], [6, 1, 5], 'stone_bricks');
   d.box([-6, 2, -5], [6, 2, 5], 'dark_oak_planks');
   d.box([-2, 1, 7], [2, 1, 7], 'stone_brick_stairs[facing=north]');
   d.box([-2, 1, 6], [2, 1, 6], 'stone_bricks');
   d.box([-2, 2, 6], [2, 2, 6], 'stone_brick_stairs[facing=north]');
   for (const y of [3, 10]) {
      const r = y === 3 ? 5 : 3;
      for (const s of [-1, 1]) {
         d.box([-r, y + 3, s * r], [r, y + 3, s * r], 'red_terracotta');
         d.box([s * r, y + 3, -r], [s * r, y + 3, r], 'red_terracotta');
         for (const t of [-r, 0, r]) {
            d.box([s * r, y, t], [s * r, y + 3, t], 'stripped_mangrove_log');
            if (t !== 0) d.box([t, y, s * r], [t, y + 3, s * r], 'stripped_mangrove_log');
         }
         for (const t of [-1, 1]) {
            d.put(s * (r + 1), y + 3, t * (r + 1), 'lantern[hanging=true]');
            d.put(s * (r + 2), y + 5, t * (r + 2), 'gold_block');
         }
      }
      for (let i = 0; i < 4; i++) {
         const side = r + 2 - i;
         d.box(
            [-side, y + 4 + i, -side],
            [side, y + 4 + i, side],
            i === 0 ? 'deepslate_tile_slab[type=top]' : 'deepslate_tiles'
         );
         for (const x of [-side, side])
            for (const z of [-side, side])
               d.put(x, y + 5 + i, z, i ? 'deepslate_tile_slab' : 'gold_block');
      }
      for (const x of [-r - 1, r + 1])
         for (const z of [-r - 1, r + 1]) d.put(x, y + 4, z, 'deepslate_tiles');
   }
   d.box([-1, 3, -3], [1, 4, -2], 'gold_block');
   d.put(-1, 5, -2, 'pink_candle[candles=2,lit=true]');
   d.put(1, 5, -2, 'white_candle[candles=2,lit=true]');
   d.put(-3, 3, 3, 'bell[attachment=floor,facing=south]');
   d.put(3, 3, 3, 'decorated_pot[facing=south]');
   d.box([0, 18, 0], [0, 20, 0], 'dark_oak_fence');
   d.put(0, 21, 0, 'gold_block');
   return d.finish([{ id: 'cat', position: [3.5, 3, 1.5], yaw: -55 }]);
}
