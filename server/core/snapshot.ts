import { deflateRawSync, inflateRawSync } from 'node:zlib';

import { z } from 'zod';

import { entities } from './entity-schema.ts';
import { type Blueprint, bounds } from './geometry.ts';
import { MAX_BLOCKS, UserError } from './limits.ts';
import { mapFile } from './map-schema.ts';

const recordSize = 10;
const maxBytes = 32 * 1024 * 1024;
const states = z.array(z.string()).max(MAX_BLOCKS);
const palettes = z.union([
   states,
   z
      .object({
         palette: states,
         inputs: states,
         entities: entities.optional(),
         map: mapFile.optional(),
         guideRevision: z.int().positive().optional(),
      })
      .refine((data) => data.inputs.length === data.palette.length),
]);

/**
 * Store resolved states, placement instructions and the optional map with signed coordinates.
 * @param build A validated sparse project.
 * @returns Deflated bytes suitable for a SQLite BLOB.
 */
export function encode(build: Blueprint): Buffer {
   const { palette: states, inputs, entities, guideRevision, map } = build;
   const table =
      inputs || entities?.length || guideRevision || map
         ? { palette: states, inputs: inputs ?? states, entities, guideRevision, map }
         : states;
   const palette = Buffer.from(JSON.stringify(table));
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
 * Decode current and original snapshots and verify palette references, block counts and volume.
 * @param data Deflated project bytes.
 * @param count Expected number of occupied positions.
 * @returns The palette and sparse block tuples.
 */
export function decode(data: Uint8Array, count: number): Blueprint {
   const bytes = inflateRawSync(data, { maxOutputLength: maxBytes });
   let offset = 4 + bytes.readUInt32LE();
   if (count > MAX_BLOCKS || offset + count * recordSize !== bytes.length) {
      throw new UserError('Los datos del proyecto están incompletos.');
   }
   const dataSet = palettes.parse(JSON.parse(bytes.toString('utf8', 4, offset)));
   const tables = Array.isArray(dataSet) ? { palette: dataSet } : dataSet;
   const blocks: Blueprint['blocks'] = [];
   while (offset < bytes.length) {
      const index = bytes.readUInt32LE(offset + 6);
      if (index >= tables.palette.length)
         throw new UserError('La paleta del proyecto está incompleta.');
      blocks.push([
         bytes.readInt16LE(offset),
         bytes.readInt16LE(offset + 2),
         bytes.readInt16LE(offset + 4),
         index,
      ]);
      offset += recordSize;
   }
   bounds(blocks);
   return { ...tables, blocks };
}
