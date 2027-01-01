import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { z } from 'zod';

import {
   bedrockWorldVersion,
   type Overworld,
   terrainWidth,
   voidAir,
} from '../../shared/overworld.ts';
import { UserError } from '../core/limits.ts';
import { readBedrockPalette, readStructure } from '../core/schematics/reader.ts';
import { bedrockFields, fromBedrock } from '../game/resources/bedrock.ts';
import { record } from '../game/resources/json.ts';
import { resources } from '../game/resources/resources.ts';
import { formatState, parse } from '../game/states/state.ts';
import { readKeys } from './leveldb.ts';

const block = z.object({
   name: z.string().regex(/^minecraft:[a-z0-9_]+$/),
   states: z.record(
      z.string().regex(/^(?:minecraft:)?[a-z0-9_]+$/),
      z.union([z.int(), z.string().regex(/^[a-z0-9_]+$/)])
   ),
});

/** List real subdirectories without resolving links to other player data.
 * @param path Directory to inspect.
 * @returns Direct folder names, empty when the installation is absent.
 */
function folders(path: string) {
   if (!lstatSync(path, { throwIfNoEntry: false })?.isDirectory()) return [];
   return readdirSync(path, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
}

/** Discover Windows GDK, legacy UWP and explicitly configured local saves. No inputs.
 * @returns Unique display labels mapped to directories kept private to the server.
 */
export function bedrockSaves() {
   const saves = new Map<string, string>();
   try {
      const roots: string[] = [];
      const { APPDATA, LOCALAPPDATA, BLOCKSMITH_BEDROCK_WORLDS } = process.env;
      if (BLOCKSMITH_BEDROCK_WORLDS) roots.push(BLOCKSMITH_BEDROCK_WORLDS);
      if (APPDATA) {
         const users = join(APPDATA, 'Minecraft Bedrock', 'Users');
         for (const user of folders(users))
            roots.push(join(users, user, 'games', 'com.mojang', 'minecraftWorlds'));
      }
      if (LOCALAPPDATA)
         roots.push(
            join(
               LOCALAPPDATA,
               'Packages',
               'Microsoft.MinecraftUWP_8wekyb3d8bbwe',
               'LocalState',
               'games',
               'com.mojang',
               'minecraftWorlds'
            )
         );
      for (const root of new Set(roots)) {
         for (const folder of folders(root)) {
            const path = join(root, folder);
            if (
               !lstatSync(join(path, 'db'), { throwIfNoEntry: false })?.isDirectory() ||
               !lstatSync(join(path, 'db', 'CURRENT'), { throwIfNoEntry: false })?.isFile() ||
               !lstatSync(join(path, 'level.dat'), { throwIfNoEntry: false })?.isFile()
            )
               continue;
            const file = join(path, 'levelname.txt');
            const stat = lstatSync(file, { throwIfNoEntry: false });
            const name =
               stat?.isFile() && stat.size <= 4096
                  ? readFileSync(file, 'utf8').replace(/§./gu, '').replace(/\s+/gu, ' ').trim()
                  : '';
            const base = (name || folder).slice(0, 120);
            let label = base;
            for (let i = 2; saves.has(label); i++) label = base + ' (' + i + ')';
            saves.set(label, path);
         }
      }
      return saves;
   } catch {
      throw new UserError('No se pudieron consultar los mundos locales de Minecraft Bedrock.');
   }
}

/** Read the selected save's level header without loading packs or entities.
 * @param path World root, already selected from the local inventory.
 * @returns Header with the original signed seed and optional spawn information.
 */
export function bedrockHeader(path: string) {
   const file = join(path, 'level.dat');
   const stat = lstatSync(file);
   if (!stat.isFile() || stat.size > 8 * 1024 * 1024) throw new RangeError();
   const bytes = readFileSync(file);
   if (bytes.readUInt32LE(4) !== bytes.length - 8) throw new RangeError();
   const root = readStructure(bytes.subarray(8));
   if (!record(root) || typeof root.RandomSeed !== 'bigint') throw new RangeError();
   return { ...root, RandomSeed: root.RandomSeed } as Record<string, unknown> & {
      RandomSeed: bigint;
   };
}

/** Extract the generation seed from a verified Bedrock header.
 * @param path Selected world directory.
 * @returns Exact signed decimal seed.
 */
export function bedrockSeed(path: string) {
   return bedrockHeader(path).RandomSeed.toString();
}

/** Address the completed chunk flag or an Overworld subchunk, without dimension bytes.
 * @param x Absolute east chunk coordinate.
 * @param z Absolute south chunk coordinate.
 * @param y Signed section index or undefined for the finalization flag.
 * @returns Binary LevelDB key.
 */
function key(x: number, z: number, y?: number) {
   const bytes = Buffer.alloc(y === undefined ? 9 : 10);
   bytes.writeInt32LE(x);
   bytes.writeInt32LE(z, 4);
   bytes[8] = y === undefined ? 54 : 47;
   if (y !== undefined) bytes.writeInt8(y, 9);
   return bytes;
}

/** Decode one or two persisted paletted storages in Bedrock X,Z,Y order.
 * @param bytes Saved subchunk record.
 * @param section Absolute section height.
 * @param identify Assign an ID to one native palette tag, with zero reserved for air.
 * @returns Primary cells and optional liquid overlay.
 */
function decode(bytes: Buffer, section: number, identify: (entry: unknown) => number) {
   const version = bytes.readUInt8();
   const count = bytes.readUInt8(1);
   if (
      (version !== 8 && version !== 9) ||
      count > 2 ||
      (version === 9 && bytes.readInt8(2) !== section)
   )
      throw new RangeError();
   let offset = version === 9 ? 3 : 2;
   const layers: Uint16Array[] = [];
   for (let layer = 0; layer < count; layer++) {
      const encoding = bytes.readUInt8(offset++),
         bits = encoding >>> 1;
      if (encoding & 1 || ![0, 1, 2, 3, 4, 5, 6, 8, 16].includes(bits)) throw new RangeError();
      const perWord = bits ? Math.floor(32 / bits) : 4096;
      const start = offset;
      if (bits) offset += Math.ceil(4096 / perWord) * 4;
      const length = bits ? bytes.readInt32LE(offset) : 1;
      if (bits) offset += 4;
      if (length > 2 ** bits) throw new RangeError();
      const tags = readBedrockPalette(bytes.subarray(offset), length);
      offset += tags.length;
      const palette = tags.blocks.map(identify);
      const cells = new Uint16Array(4096);
      if (!bits) cells.fill(palette[0]);
      else
         for (let i = 0; i < 4096; i++) {
            const word = bytes.readUInt32LE(start + Math.floor(i / perWord) * 4);
            const index = (word >>> ((i % perWord) * bits)) & ((1 << bits) - 1);
            if (index >= length) throw new RangeError();
            cells[i] = palette[index];
         }
      layers.push(cells);
   }
   if (offset !== bytes.length) throw new RangeError();
   return layers;
}

/** Read complete Bedrock columns without opening a writable database.
 * @param directory Verified LevelDB folder of a closed save or isolated generation.
 * @param world Absolute northwest origin and requested site.
 * @param signal Optional client cancellation.
 * @param requested Optional row-major indices to read from a save or generation job.
 * @returns Native and visual palettes, biome records and missing column indices.
 */
export async function bedrockArea(
   directory: string,
   world: Overworld,
   signal?: AbortSignal,
   requested?: Set<number>
) {
   const width = terrainWidth(world),
      plane = width * width,
      volume = plane * 384;
   const keys: Buffer[] = [];
   const columns = [];
   const missing: number[] = [];
   const biomes = Array<string>(plane / 256).fill('');
   for (let z = 0; z < width; z += 16)
      for (let x = 0; x < width; x += 16) {
         const column = (z * width + x * 16) / 256;
         if (requested && !requested.has(column)) continue;
         const cx = (world.x + x) / 16,
            cz = (world.z + z) / 16;
         const biomeKey = key(cx, cz);
         biomeKey[8] = 43;
         keys.push(biomeKey);
         columns.push({ x, z, cx, cz, biomeKey, column });
         keys.push(key(cx, cz));
         for (let y = -4; y < 20; y++) keys.push(key(cx, cz, y));
      }
   const records = keys.length
      ? await readKeys(directory, keys, signal)
      : new Map<string, Buffer>();
   const assets = resources(bedrockWorldVersion);
   const catalog = assets.bedrock;
   if (!catalog) throw new RangeError();
   const ids = new Map<string, number>();
   const states: string[] = [],
      placements: string[] = [];
   const cells = Buffer.alloc(volume * 2);
   /** Share exact native states and distinct visual equivalents across subchunks.
    * @param native Original palette state.
    * @param placement Canonical Blocksmith state used for viewing and placement.
    * @returns One-based compact palette index.
    */
   function register(native: string, placement: string) {
      if (states.length >= voidAir - 1) throw new RangeError();
      const id = states.push(native);
      placements.push(placement);
      ids.set(native, id);
      return id;
   }
   /** Translate block tags once, preserving unmapped native data for inspection.
    * @param value Untrusted little-endian palette entry.
    * @returns Palette ID, including zero for air.
    */
   function identify(value: unknown) {
      if (!catalog) throw new RangeError();
      const entry = block.parse(value);
      if (entry.name === 'minecraft:air') return 0;
      const name = entry.name.slice(10);
      const fields = bedrockFields(catalog, name, entry.states);
      const native = formatState(entry.name, fields);
      const known = ids.get(native);
      if (known) return known;
      let placement;
      try {
         placement = fromBedrock(catalog, name, fields);
      } catch (error) {
         if (!(error instanceof UserError)) throw error;
         const fallback = catalog.native.get(name)?.placement ?? 'magenta_concrete';
         placement = parse(assets, fallback).canonical;
      }
      return register(native, placement);
   }
   const wet = new Map<number, number>();
   /** Merge source water into compatible model states while retaining the native block.
    * @param primary One-based solid ID or zero.
    * @param secondary One-based liquid ID or zero.
    * @returns A palette index for the two-layer cell.
    */
   function combine(primary: number, secondary: number) {
      if (!primary || !secondary) return primary || secondary;
      const pair = primary * 65536 + secondary;
      const known = wet.get(pair);
      if (known) return known;
      const state = placements[primary - 1];
      const soaked = state.replace('waterlogged=false', 'waterlogged=true');
      const visual = catalog?.forward.has(soaked) ? soaked : state;
      const native = states[primary - 1] + '+' + states[secondary - 1];
      const id = register(native, visual);
      wet.set(pair, id);
      return id;
   }
   for (const { x, z, cx, cz, biomeKey, column } of columns) {
      signal?.throwIfAborted();
      const status = records.get(key(cx, cz).toString('hex'))?.readInt32LE();
      const record = records.get(biomeKey.toString('hex'));
      if (status === undefined) {
         for (let y = -4; y < 20; y++)
            if (records.has(key(cx, cz, y).toString('hex')))
               throw new UserError(
                  'El chunk de Bedrock (' +
                     cx +
                     ', ' +
                     cz +
                     ') no está finalizado. Cierra la partida antes de cargarla.'
               );
         if (record) throw new RangeError();
         missing.push(column);
         continue;
      }
      if (status === 0 || status === 1) {
         missing.push(column);
         continue;
      }
      if (status !== 2 || (record && record.length > 65536)) throw new RangeError();
      biomes[column] = record?.subarray(512).toString('base64') ?? '';
      for (let y = -4; y < 20; y++) {
         const bytes = records.get(key(cx, cz, y).toString('hex'));
         if (!bytes) continue;
         const [main, liquid] = decode(bytes, y, identify);
         if (!main) continue;
         for (let i = 0; i < 4096; i++) {
            const id = combine(main[i], liquid?.[i] ?? 0);
            if (!id) continue;
            const index =
               x + (i >> 8) + (z + ((i >> 4) & 15)) * width + ((y + 4) * 16 + (i & 15)) * plane;
            cells.writeUInt16LE(id, 2 * index);
         }
      }
   }
   if (world.seed !== undefined) {
      if (missing.length) throw new UserError('El servidor no completó los chunks solicitados.');
      for (const { x, z } of columns)
         for (let row = 0; row < 16; row++)
            for (let i = 0; i < 16; i++) {
               const index = (z + row) * width + x + i;
               if (states[cells.readUInt16LE(2 * index) - 1]?.split('[')[0] !== 'minecraft:bedrock')
                  throw new RangeError();
            }
   }
   return { cells, states, placements, biomes, missing };
}
