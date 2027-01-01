import { deflateSync } from 'node:zlib';

import type { Landscape } from '../../server/world/landscape.ts';
import type { Point } from '../../shared/types.ts';
import { flower, leaves, limb, noise, type Paint } from './tree.ts';

export const lakes = [
   [-91, -69, 44, 33],
   [89, -51, 39, 30],
   [-123, 98, 52, 42],
   [117, 99, 47, 37],
   [7, 169, 29, 25],
   [3, -145, 38, 27],
];
const size = 500,
   plane = size * size,
   min = 54;
const { cos, sin, hypot, round, abs, min: least, max } = Math;

/** Convert an absolute footprint position into a row offset.
 * @param x East position.
 * @param z South position.
 * @returns X-fastest cell number.
 */
function index(x: number, z: number) {
   return (z + 250) * size + x + 250;
}

/** Measure distance from paths weaving through three concentric groves and out to the lake piers.
 * @param x East position.
 * @param z South position.
 * @returns Distance in blocks.
 */
function road(x: number, z: number) {
   const r = hypot(x, z),
      a = Math.atan2(z, x);
   let path = least(
      abs(r - 47 - 4 * sin(5 * a)),
      abs(r - 139 - 12 * sin(5 * a)),
      abs(r - 205 - 9 * sin(6 * a))
   );
   for (const [lx, lz] of lakes) {
      const length = hypot(lx, lz),
         along = (x * lx + z * lz) / length;
      if (along >= 23 && along <= 210)
         path = least(path, abs((x * lz - z * lx) / length - 5 * sin(along * 0.072)));
   }
   return path;
}

/** Generate the landscape once, including hills, gold-bottom lakes, arched groves and bridges. No inputs.
 * @returns MCP landscape, statistics and a dense cell grid for rendering.
 */
export function forest() {
   const palette: string[] = [],
      lookup = new Map<string, number>();
   const data = Buffer.alloc(plane * 56),
      heights = new Uint8Array(plane),
      paths = new Float32Array(plane),
      shores = new Float32Array(plane);
   const put: Paint = (x, y, z, state) => {
      if (x < -250 || z < -250 || x > 249 || z > 249 || y < min || y >= 110)
         throw Error('Landscape bounds ' + [x, y, z]);
      let key = lookup.get(state);
      if (!key) {
         key = palette.push(state);
         if (key > 255) throw Error('Landscape palette');
         lookup.set(state, key);
      }
      data[(y - min) * plane + index(x, z)] = key;
   };
   const shore = [
      'yellow_concrete',
      'smooth_sandstone',
      'yellow_concrete',
      'yellow_wool',
      'yellow_concrete',
      'gold_block',
   ];
   const ground = [
      'moss_block',
      'grass_block',
      'grass_block',
      'grass_block',
      'grass_block',
      'grass_block',
      'moss_block',
      'podzol',
   ];
   const plants = [
      'short_grass',
      'fern',
      'short_grass',
      'dandelion',
      'orange_tulip',
      'orange_tulip',
      'dandelion',
      'allium',
      'poppy',
   ];
   const path = ['packed_mud', 'coarse_dirt', 'packed_mud', 'rooted_dirt', 'hay_block'];
   let water = 0,
      trees = 0;
   for (let z = -250; z < 250; z++)
      for (let x = -250; x < 250; x++) {
         const p = index(x, z),
            r = hypot(x, z),
            margin = least(249 - x, x + 250, 249 - z, z + 250);
         const track = road(x, z);
         paths[p] = track;
         const speck = noise(x, z),
            detail = noise(z, x, 1);
         let d = 500;
         for (const [cx, cz, rx, rz] of lakes) {
            const a = Math.atan2(z - cz, x - cx);
            const rim = 1 + 0.105 * sin(a * 3 + cz) + 0.076 * cos(a * 5) + 0.04 * sin(a * 11 + cx);
            d = least(d, (hypot((x - cx) / rx, (z - cz) / rz) - rim) * rz);
         }
         shores[p] = d;
         const waves =
            5 +
            2.7 * sin(x * 0.055 + cos(z * 0.052)) +
            2 * cos(z * 0.09) +
            1.8 * sin((x - z) * 0.077) +
            0.68 * cos(0.28 * x + 0.16 * z);
         const rise = max(0, least(1, (r - 48) / 37, d / 22, (track - 2) * 0.055));
         const rim =
            max(0, 1 - margin / 32) ** 1.8 *
            (17 + 3 * cos(x * 0.14) + 3 * sin(z * 0.1) + 2 * sin((x + z) * 0.33));
         const h =
            d < 0 ? 63 - least(5, Math.floor(-d / 4)) : 64 + round(rise * max(0, waves) + rim);
         heights[p] = h;
         put(x, min, z, 'bedrock');
         for (let y = min + 1; y < h; y++)
            put(x, y, z, y < h - 3 ? 'stone' : margin < 16 ? 'andesite' : 'dirt');
         if (d < 0) {
            water++;
            put(x, h, z, detail < 0.06 ? 'ochre_froglight' : shore[Math.floor(speck * 6)]);
            for (let y = h + 1; y <= 64; y++) put(x, y, z, 'water');
            if (track < 2.6) {
               put(x, 65, z, track < 1.6 ? 'spruce_planks' : 'acacia_planks');
               if (track > 1.8 && (x + z) % 9 === 0) {
                  for (let y = h + 1; y <= 65; y++) put(x, y, z, 'dark_oak_wood');
                  put(x, 66, z, 'ochre_froglight');
               }
            } else if (d > -9 && speck < 0.075) put(x, 65, z, 'lily_pad');
            continue;
         }
         const band = sin(x * 0.32 + sin(z * 0.133) * 1.7) + cos(z * 0.29 - x * 0.12);
         const trail = track < 2.25 + speck * 0.6;
         const rock = margin < 21 && h > 69 && detail < 0.74;
         const flat = ground[Math.floor(speck * ground.length)];
         put(
            x,
            h,
            z,
            trail
               ? path[Math.floor(detail * path.length)]
               : d < 2.5
                 ? shore[Math.floor(speck * 6)]
                 : rock
                   ? speck < 0.25
                      ? 'mossy_cobblestone'
                      : 'andesite'
                   : flat
         );
         if (trail || rock || d < 2.5 || r < 24 || (abs(x) < 5 && z >= -50 && z < 0)) continue;
         if (speck < 0.12 + max(0, band) * 0.16) {
            put(x, h, z, 'grass_block');
            put(x, h + 1, z, plants[Math.floor(detail * (plants.length - 1) + (band > 0 ? 1 : 0))]);
         } else if (detail < 0.012) put(x, h + 1, z, 'moss_carpet');
      }
   const planted: Point[] = [];
   for (let i = 0; i < 12500; i++) {
      const x = Math.floor(noise(i, 12) * 462) - 231,
         z = Math.floor(noise(8, i) * 462) - 231;
      const p = index(x, z),
         h = heights[p];
      const scale = noise(i, 23);
      if (
         hypot(x, z) < 38 ||
         shores[p] < 4 ||
         paths[p] < 5.2 ||
         h > 76 ||
         (abs(x) < 11 && z < 0 && z > -62)
      )
         continue;
      if (
         planted.some(
            ([a, , b]) =>
               (x - a) ** 2 + (z - b) ** 2 < (10.2 + scale * 3.1 + sin(x * 0.05) * 1.7) ** 2
         )
      )
         continue;
      const base: Point = [x, h, z];
      planted.push(base);
      trees++;
      const angle = noise(z, x, 8) * 6.28;
      const radius = scale < 0.34 ? 3 : scale > 0.83 ? 5 : 4,
         height = 8 + round(scale * 8);
      const color = noise(x, z, 9) * 1.6 - 0.7;
      const tip: Point = [x + round(cos(angle) * 2), h + height, z + round(sin(angle) * 2)];
      limb(put, [x, h - 1, z], tip, scale > 0.55 ? 1.68 : 1.15, 0);
      const tips: Point[] = [];
      for (let n = 0; n < 4; n++) {
         const a = angle + n * 1.57 + 0.57;
         const dx = round(3 * cos(a)),
            dz = round(3 * sin(a));
         const y = heights[index(x + dx, z + dz)];
         limb(put, [x, h + 2, z], [x + dx, y, z + dz], 0.71, -0.5);
         const tx = x + round((radius + 1) * cos(a)),
            tz = z + round((radius + 1) * sin(a));
         const ty = h + height - 2 - round(noise(z, x, n) * 3);
         limb(
            put,
            [x + round(cos(angle)), h + Math.floor(height * 0.37), z + round(sin(angle))],
            [tx, ty, tz],
            0.88,
            -0.91
         );
         tips.push([tx, ty, tz]);
         for (let u = -2; u <= 2; u++)
            for (let v = -2; v <= 2; v++) {
               if (u * u + v * v > 4) continue;
               put(tx + u, ty - 1, tz + v, leaves);
               if (u * u + v * v === 4 && noise(tx + u, tz + v) < 0.2) {
                  put(tx + u, ty - 2, tz + v, leaves);
                  put(tx + u, ty - 3, tz + v, noise(x, z, n) < 0.2 ? 'shroomlight' : leaves);
               }
            }
      }
      for (const [tx, ty, tz] of tips) flower(put, tx, ty, tz, radius - 1, color);
      flower(put, ...tip, radius, color);
   }
   for (let i = 0; i < 44; i++) {
      const a = (i * Math.PI) / 22,
         r = 47 + 4 * sin(5 * a) + 3.6;
      const x = round(cos(a) * r),
         z = round(sin(a) * r);
      if (shores[index(x, z)] < 3 || (abs(x) < 6 && z < 0)) continue;
      const y = heights[index(x, z)];
      for (let j = 1; j <= 3; j++) put(x, y + j, z, 'stripped_dark_oak_wood');
      put(x, y + 4, z, 'ochre_froglight');
      flower(put, x, y + 5, z, 2, 0);
   }
   const landscape: Landscape = {
      mode: 'adventure',
      from: [-250, min, -250],
      size: [size, 56, size],
      palette,
      data: deflateSync(data, { level: 7 }).toString('base64'),
   };
   return { landscape, data, trees, water };
}
