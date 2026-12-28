import { Draft } from './draft.ts';

/** Form a striped lighthouse with an accessible entrance and a signal station. No inputs.
 * @returns Coastal tower and observation gallery.
 */
export function beacon() {
   const d = new Draft();
   for (let y = -1; y <= 25; y++) {
      const radius =
         y < 1 ? 10 : y < 5 ? 5 : y < 12 ? 4 : y <= 18 ? 3 : y <= 20 ? 5 : y <= 24 ? 3 : 2;
      for (let x = -radius; x <= radius; x++)
         for (let z = -radius; z <= radius; z++) {
            const dist = Math.hypot(x, z);
            if (
               dist > radius + 0.3 ||
               (dist < radius - 1 && y > 0 && y !== 19 && y !== 24 && y !== 25)
            )
               continue;
            const material =
               y < 1
                  ? dist > 8
                     ? 'cyan_terracotta'
                     : (x + z) % 3
                       ? 'andesite'
                       : 'cobblestone'
                  : y === 19 || y >= 24
                    ? 'polished_blackstone'
                    : y === 20
                      ? 'iron_bars'
                      : y > 20
                        ? 'glass'
                        : y % 8 < 4
                          ? 'white_concrete'
                          : 'red_concrete';
            d.put(x, y, z, material);
         }
   }
   d.box([-1, 20, -1], [1, 22, 1], 'sea_lantern');
   d.box([-1, 1, 4], [1, 3, 5], '');
   for (const x of [-1, 1]) d.box([x, 1, 5], [x, 3, 5], 'white_concrete');
   d.put(0, 3, 5, 'white_concrete');
   d.put(0, 1, 5, 'dark_oak_door[facing=north]');
   d.put(-1, 2, 6, 'polished_blackstone_button[face=wall,facing=south]');
   d.put(3, 1, 6, 'polished_blackstone');
   d.put(3, 2, 6, 'daylight_detector');
   d.put(-2, 1, 7, 'bell[attachment=floor,facing=south]');
   d.put(2, 1, 2, 'barrel[facing=up]');
   d.box([0, 26, 0], [0, 28, 0], 'lightning_rod');
   for (let y = 6; y < 19; y += 4) d.put(0, y, y < 12 ? 4 : 3, 'light_blue_stained_glass');
   return d.finish([{ id: 'cat', position: [2.5, 1, 7.5], yaw: 35 }]);
}
