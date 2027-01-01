import { inflateSync } from 'node:zlib';

import { z } from 'zod';

import { point } from '../core/selection.ts';
import { MAX_COORD, UserError } from '../core/limits.ts';
import { normalize } from '../game/states/state.ts';

export const landscape = z.strictObject({
   mode: z
      .enum(['creative', 'adventure', 'survival'])
      .optional()
      .describe('Initial game mode for this Bedrock landscape. Creative by default.'),
   from: point.describe('Minimum [x,y,z] corner of the export-only background.'),
   size: z.tuple([z.int().min(1).max(512), z.int().min(1).max(384), z.int().min(1).max(512)]),
   palette: z
      .array(z.string().min(1).max(512))
      .min(1)
      .max(255)
      .describe(
         'One-based final block states from search_blocks. Air is byte zero. No neighbor inference.'
      ),
   data: z
      .string()
      .min(4)
      .max(8 * 1024 * 1024)
      .base64()
      .describe(
         'Base64 of zlib-compressed unsigned bytes in YZX order, X fastest. Maximum 32 MiB decoded.'
      ),
});

export type Landscape = z.infer<typeof landscape>;

/** Decode an export-only scene without allocating a project grid or changing its revision.
 * @param input Bounded palette and compressed final cells.
 * @param input.from Absolute northwest bottom corner.
 * @param input.size Dimensions in blocks, X, Y and Z.
 * @param input.palette One-based block keys for the destination edition.
 * @param input.data Base64-encoded zlib stream.
 * @param input.mode Optional game mode used when exporting.
 * @param version Exact project installation key.
 * @returns Inclusive horizontal limits, canonical states and a YZX chunk writer.
 */
export function decodeLandscape(input: Landscape, version: string) {
   const [x, y, z] = input.from;
   const [width, height, depth] = input.size;
   const east = x + width - 1,
      south = z + depth - 1;
   const length = width * height * depth;
   if (
      east > MAX_COORD ||
      south > MAX_COORD ||
      y < -64 ||
      y + height > 320 ||
      length > 32 * 1024 * 1024
   )
      throw new UserError('El paisaje excede las coordenadas, la altura o los 32 MiB permitidos.');
   const palette = input.palette.map((state) => normalize(version, state));
   if (palette.some((state) => state === 'minecraft:air'))
      throw new UserError('Usa el índice cero para el aire del paisaje.');
   let cells: Buffer;
   try {
      cells = inflateSync(Buffer.from(input.data, 'base64'), { maxOutputLength: length });
   } catch {
      throw new UserError('El paisaje comprimido es inválido o excede su tamaño declarado.');
   }
   if (cells.length !== length || cells.some((id) => id > palette.length))
      throw new UserError('El paisaje tiene una longitud o un índice de paleta inválido.');

   /** Fill the intersection with a full-height export column before placing the model.
    * @param output Destination column starting at Y -64.
    * @param west Chunk minimum X.
    * @param north Chunk minimum Z.
    * @param offset Last palette index preceding the background.
    * @returns Nothing.
    */
   function fill(output: Uint32Array, west: number, north: number, offset: number) {
      const left = Math.max(x, west),
         right = Math.min(east, west + 15);
      const top = Math.max(z, north),
         bottom = Math.min(south, north + 15);
      for (let dy = 0; dy < height; dy++)
         for (let row = top; row <= bottom; row++) {
            const src = (dy * depth + row - z) * width - x;
            const dest = (dy + y + 64) * 256 + (row - north) * 16 - west;
            for (let col = left; col <= right; col++) {
               const id = cells[src + col];
               if (id) output[dest + col] = id + offset;
            }
         }
   }
   return { x, z, east, south, palette, fill };
}
