import { deflateRawSync, inflateRawSync } from 'node:zlib';

import { z } from 'zod';

import { type Blueprint, bounds } from './geometry.ts';
import { MAX_BLOCKS, UserError } from './limits.ts';

const recordSize = 10;
const maxBytes = 32 * 1024 * 1024;
const states = z.array(z.string()).max(MAX_BLOCKS);
const extended = z
   .object({ palette: states, inputs: states })
   .refine(({ palette, inputs }) => palette.length === inputs.length);

/**
 * Encode a UTF-8 palette and fixed-width signed coordinates for local storage.
 * @param build A validated sparse project.
 * @returns Deflated bytes suitable for a SQLite BLOB.
 */
export function encode(build: Blueprint): Buffer {
   const palette = Buffer.from(JSON.stringify(build.palette));
   const length = 4 + palette.length + build.blocks.length * recordSize;
   if (length > maxBytes) throw new UserError('La paleta del proyecto es demasiado grande.');
   const bytes = Buffer.allocUnsafe(length);
   bytes.writeUInt32LE(palette.length);
   palette.copy(bytes, 4);
   let offset = 4 + palette.length;
   for (const [x, y, z, index] of build.blocks) {
      bytes.writeInt16LE(x, offset);
      bytes.writeInt16LE(y, offset + 2);
      bytes.writeInt16LE(z, offset + 4);
      bytes.writeUInt32LE(index, offset + 6);
      offset += recordSize;
   }
   return deflateRawSync(bytes, { level: 1 });
}

/**
 * Decode a saved project and verify its block count and palette references.
 * @param data Deflated project bytes.
 * @param count Expected number of occupied positions.
 * @param inspection Allow viewing resolved states from a newer snapshot without rewriting its metadata.
 * @returns The palette and sparse block tuples.
 */
export function decode(data: Uint8Array, count: number, inspection = false): Blueprint {
   const bytes = inflateRawSync(data, { maxOutputLength: maxBytes });
   let offset = 4 + bytes.readUInt32LE();
   if (count > MAX_BLOCKS || offset + count * recordSize !== bytes.length) {
      throw new UserError('Los datos del proyecto están incompletos.');
   }
   const table: unknown = JSON.parse(bytes.toString('utf8', 4, offset));
   if (!Array.isArray(table) && !inspection)
      throw new UserError(
         'Este proyecto usa un formato más reciente. Usa la versión de Blocksmith que lo guardó para modificarlo o exportarlo.'
      );
   const palette = Array.isArray(table) ? states.parse(table) : extended.parse(table).palette;
   const blocks: Blueprint['blocks'] = [];
   while (offset < bytes.length) {
      const index = bytes.readUInt32LE(offset + 6);
      if (index >= palette.length) throw new UserError('La paleta del proyecto está incompleta.');
      blocks.push([
         bytes.readInt16LE(offset),
         bytes.readInt16LE(offset + 2),
         bytes.readInt16LE(offset + 4),
         index,
      ]);
      offset += recordSize;
   }
   bounds(blocks);
   return { palette, blocks };
}
