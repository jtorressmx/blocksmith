import { deflateRawSync, inflateRawSync } from 'node:zlib';

import { z } from 'zod';

import { mapRadius } from '../../shared/biome.ts';
import {
   type FlatSource,
   caveAir,
   cellIndex,
   type Overworld,
   type TerrainData,
   unpackTerrain,
   validSeed,
   voidAir,
   maxVolume,
   maxRadius,
   defaultRadius,
   terrainMarker,
   terrainChunks,
   terrainWidth,
   width,
} from '../../shared/overworld.ts';
import type { Build } from '../../shared/types.ts';
import { database } from '../core/projects/database.ts';
import { UserError } from '../core/limits.ts';
import { index } from '../game/resources/catalog.ts';
import { resources } from '../game/resources/resources.ts';
import { formatState, parse, type State } from '../game/states/state.ts';

const coordinate = z
   .int()
   .min(-32768 + width / 2)
   .max(32768 - width / 2)
   .default(0);
export const chunkList = z
   .array(z.tuple([z.int(), z.int()]))
   .min(1)
   .max((2 * maxRadius) ** 2);
export const worldInput = z
   .object({
      chunks: chunkList
         .optional()
         .describe(
            'Only these absolute [chunkX,chunkZ] pairs inside the selected save radius. Use floor(block coordinate / 16). Omit for the full square.'
         ),
      savedOnly: z
         .boolean()
         .optional()
         .describe('Load only existing chunks. Never start generation. Requires save.'),
      radius: z
         .int()
         .min(1)
         .max(maxRadius)
         .default(defaultRadius)
         .describe('Half of the square side in chunks. Radius 2 loads 64 by 64 blocks.'),
      seed: z
         .string()
         .trim()
         .refine(validSeed)
         .optional()
         .describe('Signed 64-bit decimal seed. Omit for a random seed.'),
      save: z
         .string()
         .min(1)
         .max(255)
         .optional()
         .describe('Exact save label from list_saved_worlds for this edition. Omit seed.'),
      x: coordinate.describe(
         'Exact east coordinate of the build site. Only the fragment origin is chunk-aligned.'
      ),
      z: coordinate.describe(
         'Exact south coordinate of the build site. Only the fragment origin is chunk-aligned.'
      ),
   })
   .strict()
   .refine(({ save, chunks, savedOnly }) => !!save || (!chunks && !savedOnly), {
      message: 'La selección de chunks requiere un mundo guardado.',
   })
   .refine(({ seed, save }) => seed === undefined || save === undefined, {
      message: 'Elige un mundo guardado o una semilla.',
   });

/** Store every original state separately from its supported visual properties.
 * @param version Project registry used for rendering and support checks.
 * @param cells Little-endian full-height block indices.
 * @param states Canonical Minecraft state strings in index order.
 * @param placements Shared placements for native palettes that use a different vocabulary.
 * @param biomes Java section palettes or Bedrock biome payloads in chunk order.
 * @param sourceSeed Original seed of an imported save, kept separate from the generation cache.
 * @param border Compressed vanilla Anvil records surrounding a generated Java site.
 * @param flat Original flat world layers for extending existing saves.
 * @returns Compressed immutable payload for SQLite and the local binary endpoint.
 */
export function packTerrain(
   version: string,
   cells: Buffer,
   states: string[],
   placements?: string[],
   biomes?: string[],
   sourceSeed?: string,
   border?: string[],
   flat?: FlatSource
) {
   const side = Math.sqrt(cells.length / (384 * 2));
   if (!side || side % 32 || side > mapRadius * 32)
      throw new UserError('El generador devolvió un terreno incompleto.');
   const assets = resources(version);
   const entries = index(assets);
   const palette = (placements ?? states).map((state) => {
      const [name, properties] = state.replace(/\]$/, '').split('[');
      const info = entries.get(name.replace(/^minecraft:/, ''))?.info;
      if (!info) throw new UserError('Falta el bloque ' + name + ' en el catálogo local.');
      const fields: Record<string, string> = {};
      for (const part of properties?.split(',') ?? []) {
         const [key, value] = part.split('=');
         if (info.properties[key]?.includes(value)) fields[key] = value;
      }
      return parse(assets, formatState(info.id, fields)).canonical;
   });
   const header = Buffer.alloc(side === width ? 0 : 8);
   if (header.length) {
      header.writeUInt32LE(terrainMarker);
      header.writeUInt32LE(side, 4);
   }
   const payload = Buffer.concat([
      header,
      cells,
      Buffer.from(JSON.stringify({ palette, states, biomes, sourceSeed, border, flat })),
   ]);
   unpackTerrain(payload);
   return deflateRawSync(payload, { level: 3 });
}

/** Read the current base for duplication and rendering.
 * @param id Project UUID.
 * @returns Compressed terrain bytes.
 */
export function terrainBytes(id: string) {
   const data = database.prepare('SELECT data FROM overworlds WHERE id=?').get(id)?.data;
   if (!(data instanceof Uint8Array))
      throw new UserError('No se encontró el terreno del proyecto.');
   return data;
}

/** Decode an independent terrain buffer for a new cache entry or an additive update.
 * @param id Project UUID.
 * @returns A private copy of all persisted terrain data.
 */
export function readTerrain(id: string) {
   return unpackTerrain(
      inflateRawSync(terrainBytes(id), { maxOutputLength: maxVolume * 2 + 24 * 1024 * 1024 })
   );
}

let cached: { id: string; chunks: number; terrain: TerrainData } | undefined;

/** Reuse decoded terrain until another process adds saved columns.
 * @param build Project and current coverage. A full square omits its chunk list.
 * @returns Base cells without user modifications.
 */
export function terrainData(build: Pick<Build, 'id' | 'world'>) {
   const chunks = terrainChunks(build.world);
   if (cached?.id !== build.id || cached.chunks !== chunks)
      cached = { id: build.id, chunks, terrain: readTerrain(build.id) };
   return cached.terrain;
}

/** Bind terrain lookup to one saved revision or draft.
 * @param build Project identity, version, origin and explicit removals.
 * @returns A base lookup with mutable excavation mask, absent for flat projects.
 */
export function groundFor(build: Pick<Build, 'id' | 'version' | 'world' | 'excavated'>) {
   if (!build.world) return;
   const world = build.world;
   const data = terrainData(build);
   const excavated = new Set(build.excavated);
   /** Find one visible terrain state below authored changes.
    * @param x East block.
    * @param y Elevation.
    * @param z South block.
    * @param exact Return original properties, including nonstandard air for individual probes.
    * @returns Canonical block or undefined for empty space.
    */
   function at(x: number, y: number, z: number, exact: 'probe' | 'region' | 'model' = 'model') {
      const offset = cellIndex(world, x, y, z);
      if (offset < 0 || excavated.has(offset)) return;
      const state = data.cells[offset];
      if (state >= voidAir) {
         if (exact !== 'probe') return;
         return state === caveAir ? 'minecraft:cave_air' : 'minecraft:void_air';
      }
      return (exact === 'model' ? data.palette : data.states)[state - 1];
   }
   /** Mark a terrain cell as explicitly removed.
    * @param x East coordinate.
    * @param y Elevation.
    * @param z South coordinate.
    * @returns True for a newly excavated block.
    */
   function remove(x: number, y: number, z: number) {
      if (!at(x, y, z)) return false;
      excavated.add(cellIndex(world, x, y, z));
      return true;
   }
   /** Change only the preview's terrain mask, including cells hidden under the model.
    * @param x East coordinate within the loaded fragment.
    * @param y Elevation within the loaded fragment.
    * @param z South coordinate within the loaded fragment.
    * @param action Hide or recover the original state without changing authored blocks.
    * @param only Optional fully qualified block IDs, ignoring their properties.
    * @returns True when an original terrain cell changed visibility.
    */
   function change(
      x: number,
      y: number,
      z: number,
      action: 'clear' | 'restore',
      only?: Set<string>
   ) {
      const offset = cellIndex(world, x, y, z);
      if (offset < 0) throw new UserError('La selección sale del fragmento de terreno.');
      const state = data.cells[offset];
      if (!state || state >= voidAir) return false;
      if (only && !only.has(data.states[state - 1].split(/[[+]/)[0])) return false;
      return action === 'restore' ? excavated.delete(offset) : remove(x, y, z);
   }
   const cache = new Map<string, State>();
   /** Resolve physical properties only for queried terrain neighbors.
    * @param x East coordinate.
    * @param y Elevation.
    * @param z South coordinate.
    * @returns Physical state or undefined for air.
    */
   function state(x: number, y: number, z: number) {
      const key = at(x, y, z);
      if (!key) return;
      const known = cache.get(key);
      if (known) return known;
      const current = parse(resources(build.version), key);
      cache.set(key, current);
      return current;
   }
   return { at, remove, change, excavated, state, world };
}

/** Reuse a generated fragment for any target in the same central chunk.
 * @param version Exact edition and release, isolating equal seeds across generators.
 * @param world Seed and northwestern origin of the selected Overworld.
 * @returns Stored bytes from a matching project that includes biome capture.
 */
export function matchingTerrain(version: string, world: Overworld) {
   if (world.seed === undefined) return;
   const result = database
      .prepare(
         `SELECT data FROM overworlds JOIN projects USING(id) WHERE version=?
            AND json_extract(settings,'$.seed')=? AND json_extract(settings,'$.x')=?
            AND json_extract(settings,'$.z')=? AND COALESCE(json_extract(settings,'$.radius'),2)=? ORDER BY overworlds.rowid DESC LIMIT 1`
      )
      .get(version, world.seed, world.x, world.z, terrainWidth(world) / 32)?.data;
   if (!(result instanceof Uint8Array)) return;
   const source = unpackTerrain(
      inflateRawSync(result, { maxOutputLength: maxVolume * 2 + 24 * 1024 * 1024 })
   );
   if (source.biomes) return result;
}
