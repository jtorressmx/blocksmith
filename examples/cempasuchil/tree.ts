import type { Point } from '../../shared/types.ts';

export type Paint = (x: number, y: number, z: number, state: string) => void;
export const leaves = 'azalea_leaves[persistent=true]';
const bark = [
   'dark_oak_wood',
   'spruce_wood',
   'stripped_dark_oak_wood',
   'mangrove_wood',
   'stripped_spruce_wood',
];
const petals = [
   'red_terracotta',
   'orange_terracotta',
   'orange_wool',
   'orange_concrete',
   'honeycomb_block',
   'yellow_wool',
   'yellow_concrete',
   'ochre_froglight',
];

/** Compute repeatable flecks independently of traversal order.
 * @param x East coordinate.
 * @param z South coordinate.
 * @param salt Layer or random stream.
 * @returns Unit fraction.
 */
export function noise(x: number, z: number, salt = 0) {
   let a = Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(salt, 131243);
   a = Math.imul(a ^ (a >>> 13), 1274126177);
   return ((a ^ (a >>> 16)) >>> 0) / 4294967296;
}

/** Draw a multilayered marigold with scalloped petals, a warm underside and a luminous heart.
 * @param put Painter receiving absolute block coordinates and state.
 * @param x Center east.
 * @param y Equator height.
 * @param z Center south.
 * @param r Head radius.
 * @param style Petal color shift.
 * @returns Nothing.
 */
export function flower(put: Paint, x: number, y: number, z: number, r: number, style: number) {
   const h = Math.max(1, r * 0.62);
   for (let dx = -r; dx <= r; dx++)
      for (let dz = -r; dz <= r; dz++) {
         const a = Math.atan2(dz, dx),
            d = Math.hypot(dx, dz) / r;
         const lobe = Math.cos(8 * a + style + 1.8 * d);
         const edge = 0.92 + 0.085 * lobe + 0.04 * noise(x + dx, z + dz);
         if (d > edge) continue;
         const bulb = Math.sqrt(1 - (d / edge) ** 2);
         const ridge = Math.sin(15 * d + 0.8 * lobe);
         const top = Math.round(h * (bulb + 0.12 * ridge + 0.1 * lobe));
         const base = -Math.floor(0.83 * h * bulb);
         for (let dy = base; dy <= top; dy++) {
            const flake = noise(x + dx, z + dz, y + dy);
            const shade = 2.7 + (2.1 * dy) / h + 0.6 * lobe + 0.55 * ridge + style + flake * 1.5;
            const light = (dy === top && d < 0.25) || (dy === base && flake < 0.045);
            put(
               x + dx,
               y + dy,
               z + dz,
               petals[light ? 7 : Math.max(0, Math.min(6, Math.floor(shade)))]
            );
         }
      }
}

/** Sweep a tapered bough along a curved spine, leaving continuous ridges of contrasting bark.
 * @param put Painter receiving position and block.
 * @param start Branch origin.
 * @param end Branch tip.
 * @param radius Starting breadth.
 * @param bend Vertical deflection halfway along the branch.
 * @returns Nothing.
 */
export function limb(put: Paint, start: Point, end: Point, radius: number, bend: number) {
   const [a, b, c] = start,
      dx = end[0] - a,
      dy = end[1] - b,
      dz = end[2] - c;
   const steps = Math.ceil((Math.hypot(dx, dy, dz) + Math.abs(bend) * 2) * 2);
   let last: Point = start;
   for (let i = 0; i <= steps; i++) {
      const t = i / steps,
         x = Math.round(a + dx * t),
         z = Math.round(c + dz * t),
         y = Math.round(b + dy * t + 4 * bend * t * (1 - t));
      const w = radius * (1 - t) + 0.62;
      const limit = Math.floor(w);
      if (last[0] !== x) put(x, last[1], last[2], bark[1]);
      if (last[2] !== z) put(x, last[1], z, bark[1]);
      last = [x, y, z];
      for (let u = -limit; u <= limit; u++)
         for (let v = -limit; v <= limit; v++)
            for (let j = -limit; j <= limit; j++) {
               if (u * u + v * v + j * j > w * w) continue;
               const stripe = Math.sin(3 * u + 2 * v + j + 0.2 * t);
               put(x + u, y + j, z + v, bark[stripe < -0.5 ? 0 : stripe > 0.6 ? 3 : 1]);
            }
   }
}

export const places = [
   { id: 'umbral', name: 'La senda de las luciérnagas', at: [0, 65, -45] },
   { id: 'raiz', name: 'Pie de la escalera', at: [0, 65, -10] },
   { id: 'cenit', name: 'Mirador del Sol', at: [0, 125, 0] },
] satisfies { id: string; name: string; at: Point }[];

/** Compose the editable tree and its route as nonoverlapping stamps for edit_blocks. No inputs.
 * @returns Bounded operation batches, the reviewed voxel grid and route landmarks.
 */
export function giant() {
   const cells = new Map<number, string>();
   const plot: Paint = (x, y, z, state) => {
      if (y < 64) return;
      const pos = (y * 256 + z) * 256 + x;
      if (state) cells.set(pos, state);
      else cells.delete(pos);
   };
   const wood = 'stripped_dark_oak_wood',
      light = 'ochre_froglight',
      gold = 'gold_block';
   const buds: [Point, number][] = [];
   for (let h = 0; h <= 59; h++) {
      for (let x = -11; x <= 11; x++)
         for (let z = -11; z <= 11; z++) {
            const a = Math.atan2(z, x) + h * 0.048;
            const rib = Math.cos(a * 8) + 0.55 * Math.sin(a * 13);
            const d = Math.hypot(x - 1.1 * Math.sin(h / 9), z - 0.7 * Math.cos(h / 7));
            const r = 7.9 - h * 0.067 + rib * 0.76 + Math.cos(h * 0.22) * 0.38;
            if (d > r) continue;
            const n = noise(x, z, Math.floor(h / 6));
            const state =
               Math.sin(5 * a + h * 0.06) > 0.974 && d > r - 1.35
                  ? h % 8 === 0
                     ? light
                     : 'stripped_mangrove_wood'
                  : bark[rib < -0.7 ? 0 : rib > 0.95 ? 4 : n < 0.31 ? 1 : n < 0.53 ? 3 : 2];
            plot(x, h + 64, z, state);
         }
   }
   for (let i = 0; i < 14; i++) {
      const a = (i * Math.PI) / 7 + 0.1;
      const end: Point = [
         Math.round((20 + 6 * noise(i, 3)) * Math.cos(a)),
         64,
         Math.round((22 + 5 * noise(i, 0)) * Math.sin(a)),
      ];
      limb(
         plot,
         [Math.round(4 * Math.cos(a)), 73 + (i % 4), Math.round(4 * Math.sin(a))],
         end,
         3.8,
         -2.8
      );
      limb(
         plot,
         [Math.round(end[0] * 0.57), 66, Math.round(end[2] * 0.57)],
         [end[0] + Math.round(6 * Math.sin(a)), 64, end[2] - Math.round(6 * Math.cos(a))],
         1.75,
         -1
      );
   }
   for (let i = 0; i < 19; i++) {
      const a = 2.4 * i,
         reach = 33 - i * 0.94 + 3 * Math.sin(i * 4);
      const y = 93 + Math.round(i * 1.66 + 2 * Math.sin(i));
      const x = Math.round(reach * Math.cos(a)),
         z = Math.round(reach * Math.sin(a));
      const tip: Point = [x, y, z];
      limb(plot, [0, y - 15, 0], tip, 4.5, -3.2);
      buds.push([tip, 7 + (i % 3)]);
      for (let side = -1; side <= 1; side += 2) {
         const t: Point = [
            Math.round(x * 0.82 + side * 9 * Math.sin(a)),
            y - 4 + side * 2,
            Math.round(z * 0.82 - side * 9 * Math.cos(a)),
         ];
         limb(plot, [Math.round(0.55 * x), y - 10, Math.round(0.55 * z)], t, 2, -1);
         buds.push([t, 4 + (i % 2)]);
         for (let j = -4; j <= 4; j++)
            for (let k = -4; k <= 4; k++) {
               const d = Math.hypot(j, k);
               if (d > 3.5) continue;
               plot(t[0] + j, t[1] - 3, t[2] + k, leaves);
               if (d < 2.7) plot(t[0] + j, t[1] - 4, t[2] + k, leaves);
               if (d > 3 && noise(j, k, i) < 0.1) {
                  const drop = 3 + Math.floor(noise(k, j, i) * 7);
                  for (let q = 1; q <= drop; q++)
                     plot(t[0] + j, t[1] - 3 - q, t[2] + k, q === drop ? 'shroomlight' : leaves);
               }
            }
      }
   }
   for (const [[x, y, z], r] of buds) flower(plot, x, y, z, r, noise(x, z) * 1.35 - 0.55);
   flower(plot, 0, 119, 0, 12, 0.6);
   for (let i = 0; i < 36; i++) {
      const a = (i * Math.PI) / 18;
      const x = Math.round(16 * Math.cos(a)),
         z = Math.round(16 * Math.sin(a));
      let bottom = 74;
      while (bottom < 98 && !cells.has((bottom * 256 + z) * 256 + x)) bottom++;
      if (bottom >= 98 || bottom < 79) continue;
      const y = Math.max(74, bottom - 4 - (i % 6));
      for (let j = y + 2; j < bottom; j++) plot(x, j, z, 'iron_chain');
      plot(x, y + 1, z, 'stripped_mangrove_wood');
      plot(x, y, z, light);
      plot(x, y - 1, z, 'shroomlight');
      plot(x, y - 2, z, 'gold_block');
   }
   for (let h = 1; h < 30; h++)
      for (let i = 0; i < 10; i++) {
         const a = (i * Math.PI) / 5 + h * 0.055;
         for (let r = 13; r >= 2; r--) {
            const x = Math.round(r * Math.cos(a)),
               z = Math.round(r * Math.sin(a));
            if (!cells.has(((64 + h) * 256 + z) * 256 + x)) continue;
            plot(
               x,
               64 + h,
               z,
               h % 5 === 1 ? 'shroomlight' : h % 5 === 2 ? gold : 'stripped_oak_wood'
            );
            break;
         }
      }
   for (let u = -3; u <= 3; u++)
      for (let z = -47; z <= -10; z++) {
         for (let y = 65; y <= 69; y++) plot(u, y, z, '');
         plot(
            u,
            64,
            z,
            Math.abs(u) === 3
               ? z % 5 === 0
                  ? light
                  : wood
               : Math.abs(u) === 2
                 ? 'acacia_planks'
                 : z % 6 === 0
                   ? 'birch_planks'
                   : 'spruce_planks'
         );
      }
   for (const side of [-1, 1])
      for (const z of [-43, -32, -21, -14]) {
         for (let y = 65; y < 69; y++) plot(3 * side, y, z, y === 68 ? light : wood);
         plot(3 * side, 69, z, 'dark_oak_planks');
         for (let t = -1; t <= 1; t++) plot(3 * side + t, 70, z, 'orange_wool');
         plot(3 * side, 71, z, 'yellow_wool');
      }
   for (let x = -13; x <= 13; x++)
      for (let z = -13; z <= 13; z++) {
         const r = Math.hypot(x, z),
            a = Math.atan2(z, x);
         if (r > 11.7 || (z <= -8 && x < 8)) continue;
         for (let y = 125; y <= 134; y++) plot(x, y, z, '');
         plot(x, 123, z, wood);
         plot(
            x,
            124,
            z,
            r < 2.4
               ? light
               : r < 5.8 + 2.2 * Math.cos(a * 8)
                 ? 'yellow_concrete'
                 : r < 8.5
                   ? 'acacia_planks'
                   : r > 10.5
                     ? wood
                     : 'birch_planks'
         );
         if (r > 10.65 || z === -7) plot(x, 125, z, 'spruce_fence');
      }
   let height = 64;
   for (let i = 0; i <= 4; i++) {
      const [dx, dz] = [
         [1, 0],
         [0, 1],
         [-1, 0],
         [0, -1],
      ][i % 4];
      const facing = ['east', 'south', 'west', 'north'][i % 4];
      for (let u = i === 0 ? -2 : -7; u <= 12; u++) {
         const rise = u <= 7 && (i === 0 ? u >= 4 : u !== 0);
         if (rise) height++;
         for (let w = 8; w <= 12; w++) {
            const x = dx * u + dz * w,
               z = dz * u - dx * w;
            for (let v = height + 1; v <= height + 5; v++) plot(x, v, z, '');
            plot(x, height - 2, z, wood);
            plot(x, height - 1, z, w === 12 && u % 6 === 0 ? light : wood);
            const outer = (w === 12 && !(i === 0 && u < 3)) || u === 12;
            const inner = w === 8 && u <= 8 && !(i === 4 && u === 8);
            plot(
               x,
               height,
               z,
               outer || inner
                  ? u % 5 === 0
                     ? light
                     : 'dark_oak_planks'
                  : rise
                    ? 'spruce_stairs[facing=' + facing + ']'
                    : w === 10
                      ? 'birch_planks'
                      : 'spruce_planks'
            );
            if (outer || inner) {
               const post = (u === 12 && w === 12) || (u === 0 && w === 12);
               plot(x, height + 1, z, post ? wood : 'spruce_fence');
               if (post) {
                  plot(x, height + 2, z, light);
                  plot(x, height + 3, z, 'dark_oak_planks');
               }
            }
         }
      }
   }
   for (let x = 8; x <= 11; x++)
      for (let z = -8; z <= -4; z++) {
         plot(x, 123, z, wood);
         plot(x, 124, z, x === 10 && z === -6 ? light : 'birch_planks');
         for (let y = 125; y <= 130; y++) plot(x, y, z, '');
         if (x === 11) plot(x, 125, z, 'spruce_fence');
      }
   if (height !== 124) throw Error('Stair count');
   const runs = new Map<string, Point[]>();
   const blocks: [number, number, number, string][] = [];
   for (const [key, state] of [...cells].sort(([a], [b]) => a - b)) {
      const x = ((key + 128) & 255) - 128;
      const z = (((key - x) / 256 + 128) & 255) - 128;
      const y = (key - x - z * 256) / 65536;
      blocks.push([x, y, z, state]);
   }
   for (let i = 0; i < blocks.length;) {
      const [x, y, z, state] = blocks[i++];
      let w = 1;
      while (
         i < blocks.length &&
         blocks[i][0] === x + w &&
         blocks[i][1] === y &&
         blocks[i][2] === z &&
         blocks[i][3] === state
      ) {
         i++;
         w++;
      }
      const key = state + '|' + w;
      const list = runs.get(key) ?? [];
      list.push([x, y, z]);
      runs.set(key, list);
   }
   const operations = [];
   for (const [key, list] of runs) {
      const [state, w] = key.split('|');
      for (let i = 0; i < list.length; i += 64)
         operations.push({
            pattern: [{ state, from: [0, 0, 0], to: [Number(w) - 1, 0, 0] }],
            stamps: list.slice(i, i + 64).map((at) => ({ at })),
         });
   }
   return { operations, blocks };
}
