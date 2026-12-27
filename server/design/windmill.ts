import { Draft } from './draft.ts';
import { meadow } from './garden.ts';

/** Frame a windmill with four canvas sails and a tapered tower. No inputs.
 * @returns A mill on a meadow.
 */
export function windmill() {
   const d = new Draft();
   meadow(d, 10, 10);
   for (let y = 1; y <= 18; y++) {
      const r = y <= 5 ? 4 : y <= 13 ? 3 : 18 - y;
      for (let x = -r; x <= r; x++)
         for (let z = -r; z <= r; z++) {
            if (Math.abs(x) !== r && Math.abs(z) !== r && y < 14) continue;
            const timber = (Math.abs(x) === r && Math.abs(z) === r) || y % 5 === 0;
            d.put(
               x,
               y,
               z,
               y >= 14
                  ? 'bricks'
                  : y <= 2
                    ? 'cobblestone'
                    : timber
                      ? 'dark_oak_log'
                      : 'smooth_sandstone'
            );
         }
   }
   d.box([0, 1, 4], [0, 3, 4], '');
   d.box([0, 12, 3], [0, 12, 6], 'dark_oak_log[axis=z]');
   for (const s of [-1, 1])
      for (let i = 1; i <= 10; i++) {
         const k = Math.floor(i / 3);
         d.put(i * s, 12 + k * s, 6, 'spruce_planks');
         d.put(-k * s, 12 + i * s, 6, 'spruce_planks');
         if (i > 2)
            for (const w of [1, 2]) {
               d.put(i * s, 12 + (k - w) * s, 6, 'white_wool');
               d.put((w - k) * s, 12 + i * s, 6, 'white_wool');
            }
      }
   return d.finish();
}
