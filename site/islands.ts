import type { Brush, VoxelDesign } from '../shared/voxels.ts';

const colors = {
   g: '#91cf42',
   G: '#71b336',
   l: '#b4e457',
   L: '#5f9e33',
   v: '#387c43',
   V: '#21594a',
   p: '#ff98b7',
   P: '#dc547f',
   j: '#ffcbdb',
   d: '#965439',
   D: '#693c32',
   h: '#bf7544',
   s: '#69717e',
   S: '#505365',
   b: '#858e98',
   B: '#b2baba',
   w: '#37cbe9',
   W: '#2278c7',
   a: '#71f3ed',
   A: '#239cdd',
   i: '#e0fcff',
   t: '#6a3824',
   T: '#47282a',
   o: '#af6234',
   O: '#dc9551',
   m: '#ffc375',
   f: '#fff1d1',
   r: '#de5426',
   R: '#9b3126',
   e: '#ff802f',
   E: '#ffb33b',
   y: '#ffdf64',
   Y: '#fff8ab',
   k: '#29334d',
   C: '#2d9997',
   u: '#ff4b43',
};

type Pigment = keyof typeof colors;
export const scenes = ['Cabaña del bosque', 'Faro de la costa', 'Templo de los cerezos'] as const;
export type Scene = (typeof scenes)[number];

/** Compose an original island on the workshop grid, with ground at local Y zero.
 * @param scene Landmark and seasonal palette to draw.
 * @returns Ordered voxel brushes with a common coordinate system.
 */
export function island(scene: Scene): VoxelDesign {
   const paint: Brush[] = [];
   /** Paint a box relative to the center of the meadow.
    * @param color Palette symbol.
    * @param x Left edge.
    * @param y Bottom edge above the meadow.
    * @param z Back edge.
    * @param width Horizontal span.
    * @param height Vertical span.
    * @param depth Front-to-back span.
    * @returns Nothing.
    */
   function box(color: Pigment, x: number, y: number, z: number, width = 1, height = 1, depth = 1) {
      paint.push({ color, at: [x + 32, y + 20, z + 32], size: [width, height, depth] });
   }

   let seed = 970;
   /** Choose a repeatable accent. No inputs.
    * @returns Fraction below one.
    */
   function noise() {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
   }

   const coast = scene === 'Faro de la costa';
   const spring = scene === 'Templo de los cerezos';
   /** Form the rock base, meadow and water surface. No inputs.
    * @returns Nothing.
    */
   function terrain() {
      for (let x = -7; x <= 7; x++)
         for (let z = -6; z <= 6; z++) {
            const radius = Math.hypot(x / 8, z / 7);
            if (radius > 1.15 || (radius > 1.03 && noise() < 0.4)) continue;
            const X = x * 3 - 1,
               Z = z * 3 - 1;
            const bottom = -6 - 3 * Math.floor(noise() * 2.3 + 3 * (1 - radius));
            const water = coast
               ? radius > 0.74
               : (x === -3 || x === -2 || (x === -4 && z > 2)) && z >= -1;
            for (let y = bottom; y < -6; y += 3) {
               box(noise() < 0.5 ? 'S' : noise() < 0.6 ? 's' : 'b', X, y, Z, 3, 3, 3);
            }
            box(noise() < 0.6 ? 'D' : 'd', X, -6, Z, 3, 3, 3);
            box(noise() < 0.6 ? 'd' : 'h', X, -3, Z, 3, 2, 3);
            const top = water
               ? noise() < 0.5
                  ? 'a'
                  : 'w'
               : coast && radius > 0.58
                 ? 'm'
                 : noise() < 0.55
                   ? 'g'
                   : 'G';
            box(top, X, -1, Z, 3, 1, 3);
            if (noise() < 0.6)
               box(water ? 'i' : top === 'g' ? 'l' : top === 'G' ? 'g' : 'f', X + 1, -1, Z + 1, 2);
            if (!water && !coast && radius > 0.69 && noise() < 0.74) {
               box('L', X + 1, 0, Z, 1, 2);
               box('G', X, 0, Z + 1);
               if (noise() < 0.6) box(noise() < 0.5 ? 'f' : spring ? 'p' : 'u', X + 1, 2, Z);
            }
         }
      if (!coast) {
         for (let x = -13; x <= -5; x++) {
            const length = 11 + Math.floor(noise() * 8);
            box(x % 3 ? 'A' : 'W', x, -length, 20, 1, length, 2);
            box(x % 2 ? 'w' : 'a', x, -5 - Math.floor(noise() * 5), 21, 1, 5, 1);
            box(x % 3 ? 'w' : 'a', x, -2, 20, 1, 2, 2);
            if (x % 3 === 0) box('a', x, -length - 2, 21);
         }
      }
   }

   /** Layer branches and clusters of foliage around a trunk.
    * @param x Trunk center column.
    * @param z Trunk center row.
    * @param height Top of canopy.
    * @param pine Whether to taper the branches into a spire.
    * @returns Nothing.
    */
   function tree(x: number, z: number, height: number, pine = false) {
      box('t', x - 1, 0, z - 1, 3, height - 2, 3);
      box('o', x - 1, 1, z + 1, 1, 5);
      for (let layer = 0; layer < 4; layer++) {
         const size = layer === 0 ? 4 : layer === 3 ? 5 : 6;
         const y = height - 3 - layer * 3;
         const radius = pine ? layer + 1 : size;
         const shade = pine
            ? layer < 2
               ? 'v'
               : 'V'
            : spring
              ? layer < 2
                 ? 'p'
                 : 'P'
              : layer < 2
                ? 'g'
                : 'L';
         box(shade, x - radius, y, z - radius + 2, 2 * radius + 1, 3, Math.max(1, 2 * radius - 3));
         box(shade, x - radius + 1, y, z - radius, 2 * radius - 1, 3, 2 * radius + 1);
         for (let n = 0; n < 7; n++) {
            const dx = Math.round((noise() - 0.5) * 2 * radius);
            const dz = Math.round((noise() - 0.5) * 2 * radius);
            box(
               pine ? 'v' : spring ? (noise() < 0.5 ? 'j' : 'p') : noise() < 0.5 ? 'l' : 'G',
               x + dx - 1,
               y + 1,
               z + dz - 1,
               3,
               3,
               3
            );
         }
      }
   }

   /** Build a striped lighthouse with a pier and pines. No inputs.
    * @returns Nothing.
    */
   function lighthouse() {
      for (let i = 0; i < 4; i++) {
         const size = 7 - i;
         box(i % 2 ? 'u' : 'f', -size, i * 6, -size, 2 * size + 1, 6, 2 * size + 1);
         box('k', -1, i * 6 + 2, size, 3, 3);
         box('y', 0, i * 6 + 2, size, 1, 2);
         box('k', size, i * 6 + 2, -1, 1, 3, 3);
      }
      box('k', -8, 24, -8, 17, 2, 17);
      box('y', -4, 26, -4, 9, 6, 9);
      for (const x of [-5, 5]) for (const z of [-5, 5]) box('T', x, 26, z, 1, 6);
      for (let i = 0; i < 4; i++)
         box(i === 0 ? 'R' : 'r', -7 + i * 2, 32 + i * 2, -7 + i * 2, 15 - i * 4, 2, 15 - i * 4);
      box('k', 0, 40, 0, 1, 4);
      box('o', -2, 0, 7, 5, 6);
      for (let x = -2; x <= 2; x++) box(x % 2 ? 'h' : 'O', x, 0, 8, 1, 1, 15);
      for (const x of [-3, 3]) for (const z of [11, 16, 21]) box('t', x, -3, z, 1, 6);
      tree(-12, -4, 18, true);
      tree(10, -8, 21, true);
   }

   /** Connect the riverbanks with a footbridge. No inputs.
    * @returns Nothing.
    */
   function garden() {
      tree(-16, -7, spring ? 24 : 21);
      tree(15, -12, 24, !spring);
      tree(-7, -15, 26, true);
      for (let z = 8; z <= 18; z += 2) box(noise() < 0.5 ? 'O' : 'm', 0, -1, z, 6, 1, 2);
      for (let x = -15; x <= 0; x++) box(x % 2 ? 'o' : 'O', x, 0, 8, 1, 1, 5);
      for (const x of [-15, -10, -5, 0]) for (const z of [8, 12]) box('t', x, 0, z, 1, 3);
      for (const z of [8, 12]) box('O', -15, 3, z, 16);
   }
   /** Stack the temple floors with flared eaves. No inputs.
    * @returns Nothing.
    */
   function temple() {
      box('b', -7, 0, -12, 21, 2, 21);
      for (let i = 0; i < 3; i++) {
         const y = 2 + i * 10,
            r = 9 - i * 2;
         box('f', 4 - r, y, -2 - r, 2 * r - 1, 6, 2 * r - 1);
         for (const x of [3 - r, 3, 3 + r])
            for (const z of [-3 - r, -3 + r]) box('R', x, y, z, 2, 6, 2);
         box('t', 3 - r, y + 5, -3 - r, 2 * r + 2, 1, 2 * r + 2);
         for (let j = 0; j < 4; j++) {
            const edge = r + 3 - j * 2;
            box(j === 0 ? 'C' : 'k', 3 - edge, y + 6 + j, -3 - edge, 2 * edge + 1, 1, 2 * edge + 1);
         }
         for (const x of [3 - r - 3, 3 + r + 2])
            for (const z of [-3 - r - 3, -3 + r + 2]) box('E', x, y + 7, z, 2, 1, 2);
      }
      box('E', 3, 32, -3, 1, 6);
      box('y', 2, 34, -4, 3, 2, 3);
   }

   /** Frame a cottage, tile its roof and plant the window boxes. No inputs.
    * @returns Nothing.
    */
   function cottage() {
      box('s', -6, 0, -12, 19, 3, 19);
      box('f', -6, 3, -12, 19, 10, 19);
      for (const x of [-6, 11]) for (const z of [-12, 5]) box('t', x, 1, z, 2, 13, 2);
      for (const y of [3, 11]) box('o', -6, y, -12, 19, 1, 19);
      for (const x of [-4, 7]) {
         box('T', x, 5, 7, 4, 5);
         box('y', x, 6, 7, 4, 3);
         box('o', x + 2, 6, 7, 1, 3);
         box('O', x - 1, 4, 7, 6, 1, 2);
         box('G', x, 5, 8, 4);
         box('u', x + 1, 6, 8);
         box('f', x + 3, 6, 8);
      }
      box('t', 0, 2, 7, 6, 9);
      box('O', 1, 2, 7, 4, 8);
      box('y', 2, 6, 7, 2, 3);
      box('T', 4, 4, 7);
      box('b', 0, 0, 8, 6, 2, 2);
      box('B', 0, 0, 10, 6);
      for (const z of [-9, -2]) {
         box('T', 13, 4, z, 1, 6, 5);
         box('E', 13, 5, z + 1, 1, 4, 3);
         box('t', 13, 5, z + 2, 1, 4);
         box('O', 13, 4, z - 1, 2, 1, 7);
      }
      for (let layer = 0; layer <= 6; layer++) {
         const x = -9 + layer * 2,
            y = 11 + layer * 2;
         if (layer < 6) box('o', x + 2, y, -12, 21 - layer * 4, 2, 19);
         for (const left of layer === 6 ? [2] : [x, 13 - layer * 2]) {
            box('T', left, y, -15, 3, 2, 25);
            box('R', left, y + 1, -15, 3, 2, 25);
            for (let z = -14; z < 9; z += 3)
               box(noise() < 0.7 ? 'r' : 'e', left, y + 2, z, 3, 1, 3);
            box('m', left, y + 1, 9, 2, 1);
         }
      }
      box('t', -1, 13, 7, 8, 6);
      box('y', 0, 14, 7, 6, 4);
      box('o', 2, 14, 7, 2, 4);
      box('m', -1, 12, 7, 8, 1, 2);
      box('s', 7, 17, -10, 4, 10, 4);
      box('b', 6, 26, -11, 6, 2, 6);
      box('T', 7, 28, -10, 4, 1, 4);
      box('B', 8, 30, -9, 2, 2, 2);
      box('i', 9, 33, -10, 3, 2, 3);
      box('B', 12, 36, -10, 2, 2, 2);
      for (let i = 0; i < 3; i++) {
         box('L', 14 + i, 0, i * 4 - 5, 4, 3 + i, 4);
         box('g', 14 + i, 3 + i, i * 4 - 5, 4, 1, 4);
      }
      for (const x of [8, 12, 16]) box('t', x, 0, 13, 1, 4);
      for (const y of [1, 3]) box('O', 8, y, 13, 9);
   }
   terrain();
   if (coast) lighthouse();
   else {
      garden();
      if (spring) temple();
      else cottage();
   }
   return { size: [64, 64, 64], palette: colors, steps: [{ label: scene, paint }] };
}
