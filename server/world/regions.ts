import { type FileHandle, lstat, open } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync, inflateSync } from 'node:zlib';
import { z } from 'zod';

import { caveAir, type Overworld, terrainWidth, voidAir } from '../../shared/overworld.ts';
import { UserError } from '../core/limits.ts';
import { readRegionNbt } from '../core/schematics/reader.ts';
import { formatState } from '../game/states/state-key.ts';

const name = z.string().regex(/^minecraft:[a-z0-9_]+$/);
const properties = z.record(z.string().regex(/^[a-z0-9_]+$/), z.string().regex(/^[a-z0-9_]+$/));
const state = z.union([
   name,
   z.object({ '': name }).transform((wrapped) => wrapped['']),
   z
      .object({ Name: name, Properties: properties.optional() })
      .transform((value) => formatState(value.Name, value.Properties ?? {})),
   z
      .object({ id: name, properties: properties.optional() })
      .transform((value) => formatState(value.id, value.properties ?? {})),
]);
const packed = z.instanceof(Buffer).optional();
const height = z.object({ Y: z.int() });
const section = z.object({
   Y: z.int(),
   block_states: z.object({ palette: z.array(state).min(1).max(4096), data: packed }),
   biomes: z.object({ palette: z.array(name).min(1).max(256), data: packed }),
});
const chunk = z.object({
   xPos: z.int(),
   zPos: z.int(),
   DataVersion: z.int().min(2860),
   Status: z.string().optional(),
   status: z.string().optional(),
   sections: z.array(z.unknown()).max(32).optional(),
});

/** Read a bounded sector slice without touching the rest of the region.
 * @param file Open read-only region handle.
 * @param position Byte offset in the region.
 * @param length Requested record length.
 * @returns Exact bytes, rejecting short reads.
 */
async function range(file: FileHandle, position: number, length: number) {
   const bytes = Buffer.alloc(length);
   const result = await file.read(bytes, 0, length, position);
   if (result.bytesRead !== length) throw new RangeError();
   return bytes;
}

/** Decode a single located record and reject unsupported compression before parsing.
 * @param file Open region handle.
 * @param location Anvil sector address and allocation length.
 * @returns Validated chunk header with untrusted sections.
 */
async function readChunk(file: FileHandle, location: number) {
   const start = (location >>> 8) * 4096,
      size = (location & 255) * 4096;
   if (start < 8192 || !size) throw new RangeError();
   const header = await range(file, start, 5);
   const length = header.readUInt32BE() - 1;
   if (length <= 0 || length + 5 > size) throw new RangeError();
   const bytes = await range(file, start + 5, length);
   const limits = { maxOutputLength: 16 * 1024 * 1024 };
   const raw =
      header[4] === 2
         ? inflateSync(bytes, limits)
         : header[4] === 1
           ? gunzipSync(bytes, limits)
           : header[4] === 3
             ? bytes
             : null;
   if (!raw)
      throw new UserError(
         'Compresión de región no compatible. Usa una copia de la partida guardada con la compresión predeterminada.'
      );
   return chunk.parse(readRegionNbt(raw));
}

/** Decode non-spanning Anvil palette indices for blocks or either biome resolution.
 * @param count Number of palette entries.
 * @param words Raw big-endian long array.
 * @param blocks Select the four-bit minimum for blocks.
 * @returns YZX indices, preserving one uniform entry without a data array.
 */
function indices(count: number, words: Buffer | undefined, blocks = false) {
   const out = new Uint16Array(4096);
   if (count === 1) return out;
   if (!words) throw new RangeError();
   const bits = Math.max(blocks ? 4 : 1, Math.ceil(Math.log2(count))),
      per = Math.floor(64 / bits);
   const n = !blocks && words.length === Math.ceil(64 / per) * 8 ? 64 : 4096;
   if (words.length !== Math.ceil(n / per) * 8) throw new RangeError();
   const mask = 2 ** bits - 1;
   for (let i = 0; i < n; i++) {
      const step = (i % per) * bits,
         offset = Math.floor(i / per) * 8;
      const value =
         step < 32
            ? words.readUInt32BE(offset + 4) >>> step
            : words.readUInt32BE(offset) >>> (step - 32);
      const high = step < 32 && step + bits > 32 ? words.readUInt32BE(offset) << (32 - step) : 0;
      const index = (value | high) & mask;
      if (index >= count) throw new RangeError();
      out[i] = index;
   }
   if (n === 64)
      for (let i = 4095; i >= 0; i--)
         out[i] = out[((i >> 2) & 3) + ((i >> 4) & 12) + ((i >> 6) & 48)];
   return out;
}

/** Load saved Java columns directly from legacy or modern Anvil without launching Minecraft.
 * @param directory Verified Overworld region directory.
 * @param world Chunk-aligned bounds.
 * @param signal Cancellation between reads.
 * @param requested Optional row-major chunk indices to read from disk.
 * @returns Exact states, packed biomes and indices needing generation, in row-major order.
 */
export async function javaArea(
   directory: string,
   world: Overworld,
   signal?: AbortSignal,
   requested?: Set<number>
) {
   const width = terrainWidth(world),
      side = width / 16;
   const cells = Buffer.alloc(width * width * 384 * 2);
   const states: string[] = [],
      biomes = Array<string>(side * side * 24).fill(''),
      missing: number[] = [];
   const ids = new Map<string, number>([
      ['minecraft:air', 0],
      ['minecraft:cave_air', caveAir],
      ['minecraft:void_air', voidAir],
   ]);
   const files = new Map<string, { file: FileHandle; header: Buffer; stamp: bigint } | null>();
   try {
      for (let index = 0; index < side * side; index++) {
         if (requested && !requested.has(index)) continue;
         signal?.throwIfAborted();
         const cx = index % side,
            cz = Math.floor(index / side),
            x = world.x / 16 + cx,
            z = world.z / 16 + cz;
         const path = join(directory, 'r.' + (x >> 5) + '.' + (z >> 5) + '.mca');
         let region = files.get(path);
         if (region === undefined) {
            const stat = await lstat(path, { bigint: true }).catch((e: NodeJS.ErrnoException) => {
               if (e.code !== 'ENOENT') throw e;
            });
            if (stat) {
               if (!stat.isFile() || stat.size < 8192n) throw new RangeError();
               const file = await open(path, 'r');
               region = { file, stamp: stat.mtimeNs, header: Buffer.alloc(0) };
               files.set(path, region);
               region.header = await range(file, 0, 4096);
            } else files.set(path, null);
         }
         const location = region?.header.readUInt32BE(((x & 31) + (z & 31) * 32) * 4);
         if (!region || !location) {
            missing.push(index);
            continue;
         }
         const data = await readChunk(region.file, location);
         if (data.xPos !== x || data.zPos !== z) throw new RangeError();
         const status = (data.status ?? data.Status)?.replace(/^minecraft:/, '');
         if (!status) throw new RangeError();
         if (status !== 'full') {
            if (
               !/^(empty|structure_starts|structure_references|noise_biomes|biomes|noise|surface|terrain|carvers|features|initialize_light|light|spawn)$/.test(
                  status
               )
            )
               throw new RangeError();
            missing.push(index);
            continue;
         }
         const seen = new Set<number>();
         for (const raw of data.sections ?? []) {
            const s = height.parse(raw).Y + 4;
            if (s < 0 || s >= 24) continue;
            if (seen.has(s)) throw new RangeError();
            seen.add(s);
            const { block_states: blocks, biomes: climate } = section.parse(raw);
            const palette = blocks.palette.map((key) => {
               const known = ids.get(key);
               if (known !== undefined) return known;
               if (states.length >= voidAir - 1) throw new RangeError();
               const id = states.push(key);
               ids.set(key, id);
               return id;
            });
            const indicesYZX = indices(palette.length, blocks.data, true);
            for (let row = 0; row < 256; row++) {
               const offset =
                  ((s * 16 + (row >> 4)) * width + cz * 16 + (row & 15)) * width + cx * 16;
               for (let i = 0; i < 16; i++)
                  cells.writeUInt16LE(palette[indicesYZX[row * 16 + i]], 2 * (offset + i));
            }
            const names = climate.palette;
            biomes[index * 24 + s] =
               names.join(',') +
               '|' +
               (names.length === 1
                  ? ''
                  : Buffer.from(indices(names.length, climate.data)).toString('base64'));
         }
         if (seen.size !== 24)
            throw new UserError(
               'El chunk de Java (' +
                  x +
                  ', ' +
                  z +
                  ') está incompleto. No se ha sustituido por terreno nuevo.'
            );
      }
      for (const [path, region] of files)
         if (region && (await lstat(path, { bigint: true })).mtimeNs !== region.stamp)
            throw new UserError('La partida cambió mientras se leía. Guarda y cierra Minecraft.');
      return { cells, states, biomes, missing };
   } finally {
      for (const region of files.values()) await region?.file.close();
   }
}
