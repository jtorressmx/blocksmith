import { Draft } from './draft.ts';
import { meadow } from './garden.ts';

/** Frame a windmill with a bell, a mill kitchen and four canvas sails. No inputs.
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
   d.put(0, 0, 4, 'coarse_dirt');
   d.put(0, 1, 4, 'oak_door[facing=north]');
   d.put(0, 2, 4, '');
   d.put(-2, 1, 5, 'bell[attachment=floor,facing=south]');
   d.put(3, 1, 3, 'barrel[facing=up]');
   d.put(-3, 1, 2, 'smoker[facing=east,lit=true]');
   d.put(2, 2, 4, 'oak_trapdoor[facing=north,half=top,open=true]');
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
   return d.finish([
      { id: 'sheep', position: [5.5, 1, 6.5], yaw: 48 },
      { id: 'sheep', position: [7, 1, 4.5], yaw: 15 },
      { id: 'chicken', position: [-4.5, 1, 6.5], yaw: -32 },
   ]);
}
