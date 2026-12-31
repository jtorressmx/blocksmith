import { PNG } from 'pngjs';

const dyes: Record<string, number> = {
   white: 0xe7ebeb,
   orange: 0xe47927,
   magenta: 0xb946b3,
   light_blue: 0x55abd9,
   yellow: 0xefd340,
   lime: 0x88bd39,
   pink: 0xef94b0,
   gray: 0x474c50,
   light_gray: 0x9e9e95,
   cyan: 0x208990,
   purple: 0x8338ac,
   blue: 0x3b4698,
   brown: 0x795338,
   green: 0x566d30,
   red: 0xaa3934,
   black: 0x23242a,
};
const materials: [RegExp, number][] = [
   [/water|bubble_column/, 0xe1edff],
   [/lava|magma|fire/, 0xff6724],
   [/soul_(torch|lantern)/, 0x83edfc],
   [/torch|lantern|glowstone|gold|light|shroomlight/, 0xffc25b],
   [/glass|ice/, 0xb8e0ed],
   [/cherry/, 0xe9bfc6],
   [/grass|leaves|moss|fern|vine|cactus/, 0x719b42],
   [/dark_oak/, 0x4f3322],
   [/spruce|barrel/, 0x805d39],
   [/birch|pale_oak/, 0xdcc998],
   [/jungle|chest|crafting|bookshelf/, 0xab774a],
   [/mangrove|crimson/, 0x793930],
   [/acacia/, 0xb55e39],
   [/warped|oxidized/, 0x398e84],
   [/weathered/, 0x679d79],
   [/oak|poplar|wood|bamboo|ladder/, 0xbb9259],
   [/sand|end_stone|sulfur/, 0xdecf95],
   [/netherrack|nether_brick/, 0x573033],
   [/copper|cinnabar/, 0xbd714b],
   [/snow|quartz|calcite|bone/, 0xeeeae3],
   [/deepslate|basalt|mud/, 0x47474f],
   [/blackstone|obsidian|coal|netherite/, 0x2d2834],
   [/prismarine|diamond/, 0x60b3af],
   [/iron|diorite/, 0xbfc1c2],
   [/dirt|farmland|soul|podzol/, 0x805a3f],
   [/^brick|terracotta|granite/, 0xa8614c],
   [/amethyst|purpur/, 0xa27ab6],
];
const sprites = new Map<string, Buffer>();

/** Draw a small, deterministic material sample for blocks without a local sprite.
 * @param id Validated bare catalog key. The cache is bounded by supported block IDs.
 * @returns An original PNG with visible grain, joints or translucent glazing.
 */
export function previewTexture(id: string): Buffer {
   const known = sprites.get(id);
   if (known) return known;
   const dye =
      /^([a-z]+(?:_gray|_blue)?)_(?:stained|concrete|wool|carpet|terracotta|bed|banner|candle|shulker|glazed)/.exec(
         id
      );
   const color =
      (dye && dyes[dye[1]]) || materials.find(([pattern]) => pattern.test(id))?.[1] || 0x898984;
   const image = new PNG({ width: 16, height: 16 });
   const glass = id.includes('glass');
   const wood = /_(planks|fence|door|trapdoor|gate|sign)|chest/.test(id);
   const brick = /brick|tile/.test(id);
   const log = /_(log|wood|stem)$/.test(id);
   let seed = color;
   for (const char of id) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
   for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
         seed = Math.imul(1664525, seed) + 1013904223;
         const offset = (y * 16 + x) * 4;
         const border = x === 0 || y === 0 || x === 15 || y === 15;
         const joint = y % 4 === 0 || (x + (y & 4)) % (wood ? 16 : 8) === 0;
         let shade = (seed >>> 27) - 15;
         if ((wood || brick) && joint) shade -= 35;
         if (log) shade -= 23 + ((x * 11) % 5) * 7;
         if (glass && (border || x + y === 10)) shade += 30;
         for (let i = 0; i < 3; i++) {
            const channel = (color >> (16 - i * 8)) & 255;
            image.data[offset + i] = Math.min(255, Math.max(0, channel + shade));
         }
         image.data[offset + 3] = glass ? (border ? 210 : 65) : id === 'water' ? 165 : 255;
      }
   }
   const bytes = PNG.sync.write(image);
   sprites.set(id, bytes);
   return bytes;
}
