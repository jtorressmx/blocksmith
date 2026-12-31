import { z } from 'zod';

import {
   type Biome,
   biomeMask,
   biomeTypes,
   mapLimit,
   mapRadius,
   perimeter,
   playable,
   type XZ,
} from '../../shared/biome.ts';
import { terrainWidth, worldFormat } from '../../shared/overworld.ts';
import type { Point } from '../../shared/types.ts';
import { UserError } from '../core/limits.ts';
import { nativeInfo } from '../game/resources/bedrock.ts';
import { resources } from '../game/resources/resources.ts';
import { sturdy } from '../game/states/neighbors.ts';
import { formatState, parse } from '../game/states/state.ts';
import { uniformBiomes } from './area.ts';
import { packTerrain } from './storage.ts';

const coord = z.int().min(-mapLimit).max(mapLimit);
const xz = z.tuple([coord, coord]);
const biome = z.enum(biomeTypes);
const outline = z.array(xz).min(3).max(96);
const elevation = z.int().min(-56).max(240);
const surface = z.enum([
   'grass_block',
   'dirt',
   'coarse_dirt',
   'podzol',
   'moss_block',
   'mycelium',
   'mud',
   'sand',
   'sandstone',
   'red_sand',
   'terracotta',
   'gravel',
   'stone',
   'deepslate',
   'snow_block',
   'packed_ice',
   'blue_ice',
]);
type Surface = z.infer<typeof surface>;
const defaults: Record<Biome, [number, Surface]> = {
   snowy_plains: [12, 'snow_block'],
   ice_spikes: [140, 'snow_block'],
   frozen_peaks: [183, 'packed_ice'],
   snowy_taiga: [30, 'snow_block'],
   plains: [1, 'grass_block'],
   forest: [4, 'grass_block'],
   taiga: [5, 'podzol'],
   birch_forest: [27, 'grass_block'],
   jungle: [21, 'grass_block'],
   meadow: [186, 'grass_block'],
   savanna: [35, 'grass_block'],
   swamp: [6, 'grass_block'],
   desert: [2, 'sand'],
   badlands: [37, 'red_sand'],
   stony_peaks: [189, 'stone'],
   mushroom_fields: [14, 'mycelium'],
};

export const biomeSource = z
   .strictObject({
      biomeMap: z.strictObject({
         biome,
         outline,
         columns: z
            .int()
            .positive()
            .max((mapLimit * 2) ** 2),
         spawnY: z.int().min(-55).max(241),
      }),
      x: z.int(),
      z: z.int(),
      radius: z.int().min(1).max(mapRadius),
      target: xz,
   })
   .refine(({ x, z, radius, biomeMap, target }) => {
      const half = radius * 16;
      return (
         x === -half &&
         z === -half &&
         biomeMap.outline.every(([a, b]) => Math.abs(a) < half && Math.abs(b) < half) &&
         target.every((n) => Math.abs(n) < half)
      );
   });

export const biomeDesign = z.strictObject({
   biome: biome.describe(
      'Native climate for the whole map. Add its landmarks and vegetation with edit_blocks.'
   ),
   outline: outline.describe(
      'Simple polygon of XZ grid corners in [-127,127], closed automatically. A block belongs by its center. Leave no crossings or disconnected slivers.'
   ),
   spawn: xz.describe('Interior [x,z] block. Keep this column dry and open to the sky.'),
   height: elevation.default(64).describe('Initial ground Y.'),
   surface: surface.optional().describe('Initial top block. Omit for the biome default.'),
   waterY: elevation
      .optional()
      .describe('Flood lower ground up to this elevation. Maximum water depth 16.'),
   strokes: z
      .array(
         z.strictObject({
            path: z
               .array(xz)
               .min(1)
               .max(32)
               .describe('One XZ block center or an ordered polyline of centers.'),
            radius: z
               .int()
               .min(0)
               .max(128)
               .describe('Distance in blocks receiving full height and surface.'),
            height: elevation.optional().describe('Absolute ground Y inside the stroke.'),
            fade: z
               .int()
               .min(0)
               .max(128)
               .default(0)
               .describe('Additional distance for a smooth transition to the previous height.'),
            surface: surface.optional().describe('Replace the top material inside the radius.'),
         })
      )
      .max(128)
      .default([])
      .describe(
         'Ordered hills, basins, paths and building terraces. Up to 512 path points in total.'
      ),
});
type Design = z.output<typeof biomeDesign>;

/** Measure an oriented triangle for exact segment and reversal checks.
 * @param a First grid corner.
 * @param b Second grid corner.
 * @param c Third grid corner.
 * @returns Signed double area.
 */
function turn(a: XZ, b: XZ, c: XZ) {
   const [x, z] = a,
      [u, v] = b,
      [s, t] = c;
   return (u - x) * (t - z) - (v - z) * (s - x);
}

/** Reject repeated corners, backtracking and crossings before scan conversion.
 * @param vertices Ordered grid corners with implicit closure.
 * @returns Nothing. Touching non-adjacent edges are invalid.
 */
function checkOutline(vertices: XZ[]) {
   const invalid = new UserError('Traza un contorno sencillo sin cruces ni vértices repetidos.');
   const n = vertices.length;
   if (new Set(vertices.map((v) => v.join(','))).size !== n) throw invalid;
   for (let i = 0; i < n; i++) {
      const a = vertices[i],
         b = vertices[(i + 1) % n],
         next = vertices[(i + 2) % n];
      if (
         !turn(a, b, next) &&
         (a[0] - b[0]) * (next[0] - b[0]) + (a[1] - b[1]) * (next[1] - b[1]) > 0
      )
         throw invalid;
      for (let j = i + 2; j < n; j++) {
         if (i === 0 && j === n - 1) continue;
         const c = vertices[j],
            d = vertices[(j + 1) % n];
         if (
            [0, 1].some(
               (k) =>
                  Math.max(a[k], b[k]) < Math.min(c[k], d[k]) ||
                  Math.max(c[k], d[k]) < Math.min(a[k], b[k])
            )
         )
            continue;
         if (turn(a, b, c) * turn(a, b, d) <= 0 && turn(c, d, a) * turn(c, d, b) <= 0)
            throw invalid;
      }
   }
}

/** Verify the rasterized island can be traversed without passing through diagonal corners.
 * @param mask Cell classification with a one-column exterior margin.
 * @param width Number of cells per row.
 * @param start Spawn column index.
 * @returns Playable area or a controlled validation error.
 */
function connectedArea(mask: Uint8Array, width: number, start: number) {
   if (mask[start] !== playable)
      throw new UserError('El punto de aparición debe quedar dentro del contorno.');
   const visited = mask.slice();
   const queue = [start];
   visited[start] = 0;
   for (const i of queue)
      for (const j of [i - 1, i + 1, i - width, i + width])
         if (visited[j] === playable) {
            visited[j] = 0;
            queue.push(j);
         }
   if (visited.includes(playable))
      throw new UserError('El contorno deja zonas aisladas. Ensancha los pasos estrechos.');
   return queue.length;
}

/** Apply a single stroke once per affected cell, including joints in a winding path.
 * @param stroke Ordered absolute-height and material instructions.
 * @param mask Playable column mask.
 * @param width Centered storage width in blocks.
 * @param heights Mutable elevation grid.
 * @param materials Mutable surface grid.
 * @returns Nothing. Rejects instructions missing the map.
 */
function paint(
   stroke: Design['strokes'][number],
   mask: Uint8Array,
   width: number,
   heights: Int16Array,
   materials: Surface[]
) {
   const { path, radius, fade, height, surface } = stroke;
   if (height === undefined && (!surface || fade))
      throw new UserError(
         'Indica una superficie o una altura en cada trazo. El suavizado requiere una altura.'
      );
   const reach = radius + fade;
   const half = width / 2;
   const east = path.map(([x]) => x),
      south = path.map(([, z]) => z);
   const x0 = Math.max(-half, Math.min(...east) - reach),
      x1 = Math.min(half - 1, Math.max(...east) + reach);
   const z0 = Math.max(-half, Math.min(...south) - reach),
      z1 = Math.min(half - 1, Math.max(...south) + reach);
   let touched = false;
   for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) {
         const i = (z + half) * width + x + half;
         if (mask[i] !== playable) continue;
         let squared = (x - east[0]) ** 2 + (z - south[0]) ** 2;
         for (let k = 1; k < path.length; k++) {
            const dx = east[k] - east[k - 1],
               dz = south[k] - south[k - 1];
            const u = x - east[k - 1],
               v = z - south[k - 1];
            const t = Math.max(0, Math.min(1, (u * dx + v * dz) / (dx * dx + dz * dz || 1)));
            squared = Math.min(squared, (u - t * dx) ** 2 + (v - t * dz) ** 2);
         }
         if (squared <= radius * radius) {
            if (surface) materials[i] = surface;
            if (height !== undefined) heights[i] = height;
            touched = true;
         } else if (height !== undefined && squared < reach * reach) {
            const t = (reach - Math.sqrt(squared)) / fade;
            heights[i] += Math.round((height - heights[i]) * t * t * (3 - 2 * t));
            touched = true;
         }
      }
   if (!touched)
      throw new UserError(
         'El trazo que empieza en [' + path[0].join(', ') + '] queda fuera del mapa.'
      );
}

/** Plan a bounded hand-authored landscape without generating Minecraft chunks or writing data.
 * @param version Exact installation key for a native export.
 * @param design Validated biome, footprint, arrival, elevations, materials and water.
 * @returns Reusable column data, checked spawn and public project settings.
 */
export function landscape(version: string, design: Design) {
   if (!worldFormat(version)) throw new UserError('Elige una versión que admita exportar mundos.');
   const { outline, biome, spawn: target, waterY, strokes } = design;
   checkOutline(outline);
   if (strokes.reduce((sum, s) => sum + s.path.length, 0) > 512)
      throw new UserError('Usa un máximo de 512 puntos entre todos los trazos.');
   const radius = Math.ceil((Math.max(...outline.flat().map(Math.abs)) + 1) / 16);
   const width = terrainWidth({ radius }),
      half = width / 2;
   const mask = biomeMask(outline, width);
   const [x, z] = target;
   if (Math.abs(x) >= half || Math.abs(z) >= half)
      throw new UserError('El punto de aparición debe quedar dentro del contorno.');
   const start = (z + half) * width + x + half;
   const columns = connectedArea(mask, width, start);
   const heights = new Int16Array(mask.length).fill(design.height);
   const materials = Array<Surface>(mask.length).fill(design.surface ?? defaults[biome][1]);
   for (const stroke of strokes) paint(stroke, mask, width, heights, materials);
   let low = 320,
      high = -64,
      barriers = 0;
   for (const [i, kind] of mask.entries()) {
      if (kind === perimeter) barriers++;
      if (kind !== playable) continue;
      low = Math.min(low, heights[i]);
      high = Math.max(high, heights[i]);
   }
   if (waterY !== undefined && waterY - low > 16)
      throw new UserError('Reduce la profundidad del agua a 16 bloques como máximo.');
   if (waterY !== undefined && heights[start] < waterY)
      throw new UserError('El punto de aparición está bajo el agua. Elige suelo seco.');
   const assets = resources(version);
   for (const block of new Set(materials)) parse(assets, block);
   if (!sturdy(parse(assets, materials[start]), 'up'))
      throw new UserError('Elige un bloque de apoyo completo para la aparición.');
   const spawnY = heights[start] + 1;
   const spawn: Point = [x, spawnY, z];
   const world = {
      x: -half,
      z: -half,
      radius,
      target,
      biomeMap: { biome, outline, columns, spawnY },
   };
   return {
      version,
      world,
      mask,
      heights,
      materials,
      waterY,
      width,
      spawn,
      barriers,
      range: [low, high],
   };
}

/** Encode solid geology separately from editable construction, retaining native Bedrock states.
 * @param site Validated column plan for one exact edition and version.
 * @returns Immutable terrain ready for the standard project transaction.
 */
export function biomeTerrain(site: ReturnType<typeof landscape>) {
   const { version, world, mask, heights, materials, waterY } = site;
   const assets = resources(version);
   const catalog = assets.bedrock;
   const states: string[] = [],
      placements: string[] = [];
   const indices = new Map<string, number>();
   /** Resolve a block once per project palette.
    * @param block Shared block identifier.
    * @returns One-based terrain index with zero reserved for air.
    */
   function index(block: string) {
      const known = indices.get(block);
      if (known) return known;
      const state = parse(assets, block);
      const id = placements.push(state.canonical);
      if (catalog) {
         const entry = nativeInfo(catalog, state.id, state.fields);
         states.push(formatState(entry.id, entry.defaults));
      } else states.push(state.canonical);
      indices.set(block, id);
      return id;
   }
   const plane = mask.length;
   const cells = Buffer.alloc(plane * 384 * 2);
   const floor = index('bedrock'),
      stone = index('stone');
   const water = waterY === undefined ? 0 : index('water');
   for (let i = 0; i < plane; i++) {
      if (mask[i] !== playable) continue;
      const material = materials[i];
      const top = index(material);
      const soil = index(
         material === 'sand'
            ? 'sandstone'
            : material === 'red_sand'
              ? 'terracotta'
              : /ice|snow/.test(material)
                ? 'packed_ice'
                : /stone|gravel|terracotta|deepslate/.test(material)
                  ? 'stone'
                  : 'dirt'
      );
      const height = heights[i];
      for (let y = -64; y <= Math.max(height, waterY ?? height); y++) {
         const block =
            y === -64
               ? floor
               : y > height
                 ? water
                 : y === height
                   ? top
                   : y >= height - 3
                     ? soil
                     : stone;
         cells.writeUInt16LE(block, 2 * (i + (y + 64) * plane));
      }
   }
   const biome = world.biomeMap.biome;
   const flat = {
      biome: catalog ? defaults[biome][0] : 'minecraft:' + biome,
      layers: [{ block: 'minecraft:air', height: 1 }],
   };
   const data = packTerrain(
      version,
      cells,
      states,
      placements,
      uniformBiomes(flat.biome, plane / 256),
      undefined,
      undefined,
      flat
   );
   return { world, data };
}
