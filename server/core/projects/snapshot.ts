import { deflateRawSync, inflateRawSync } from 'node:zlib';

import { z } from 'zod';

import { SEA_LEVEL } from '../../../shared/layers.ts';
import { maxVolume } from '../../../shared/overworld.ts';
import { entities } from '../editing/entity-schema.ts';
import { type Blueprint, bounds } from '../geometry.ts';
import { MAX_BLOCKS, MAX_COORD, MIN_COORD, UserError } from '../limits.ts';
import { mapFile, placeId } from '../editing/map-schema.ts';
import { usedWorkshop, workshopPalette } from '../editing/workshop.ts';

const recordSize = 10;
const maxBytes = 32 * 1024 * 1024;
const states = z.array(z.string()).max(MAX_BLOCKS);
const palettes = z.union([
   states,
   z
      .object({
         excavated: z.array(z.int().min(0).lt(maxVolume)).max(maxVolume).optional(),
         palette: states,
         inputs: states,
         oriented: z.boolean().optional(),
         layers: z
            .object({
               minY: z.int().min(MIN_COORD).max(SEA_LEVEL),
               seaLevel: z.literal(SEA_LEVEL),
               maxY: z.int().min(SEA_LEVEL).max(MAX_COORD),
            })
            .optional(),
         entities: entities.optional(),
         workshop: workshopPalette.optional(),
         map: mapFile.optional(),
         agentPlaces: z.array(placeId).max(384).optional(),
         guideRevision: z.int().positive().optional(),
         builtWithMcp: z.string().max(128).optional(),
      })
      .refine((data) => data.inputs.length === data.palette.length),
]);

/**
 * Store maps with local authorship, world layers and placement instructions alongside blocks.
 * @param build A validated sparse project.
 * @returns Deflated bytes suitable for a SQLite BLOB.
 */
export function encode(build: Blueprint): Buffer {
   const { palette: states, inputs, layers, entities, guideRevision, map, agentPlaces } = build;
   const table =
      inputs ||
      layers ||
      entities?.length ||
      guideRevision ||
      map ||
      build.builtWithMcp ||
      build.workshop
         ? {
              excavated: build.excavated,
              builtWithMcp: build.builtWithMcp,
              palette: states,
              inputs: inputs ?? states,
              oriented: true,
              layers,
              entities,
              workshop: build.workshop,
              guideRevision,
              map,
              agentPlaces,
           }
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
 * Read snapshot metadata independently of the block list for legacy map history.
 * @param data Deflated project bytes.
 * @param count Expected number of occupied positions.
 * @returns Validated tables and the byte range containing block records.
 */
export function snapshotHeader(data: Uint8Array, count: number) {
   const bytes = inflateRawSync(data, { maxOutputLength: maxBytes });
   const offset = 4 + bytes.readUInt32LE();
   if (count > MAX_BLOCKS || offset + count * recordSize !== bytes.length) {
      throw new UserError('Los datos del proyecto están incompletos.');
   }
   const dataSet = palettes.parse(JSON.parse(bytes.toString('utf8', 4, offset)));
   const tables: Omit<Blueprint, 'blocks'> & { oriented?: boolean } = Array.isArray(dataSet)
      ? { palette: dataSet }
      : dataSet;
   tables.workshop = usedWorkshop(tables.palette, tables.entities, tables.workshop);
   return { bytes, offset, tables };
}

/**
 * Decode current and original snapshots and verify palette references, block counts and volume.
 * @param data Deflated project bytes.
 * @param count Expected number of occupied positions.
 * @returns The sparse build and whether its inputs were resolved with room orientation.
 */
export function decode(data: Uint8Array, count: number): Blueprint & { oriented?: boolean } {
   const { bytes, tables, offset: start } = snapshotHeader(data, count);
   const blocks: Blueprint['blocks'] = [];
   for (let offset = start; offset < bytes.length; offset += recordSize) {
      const index = bytes.readUInt32LE(offset + 6);
      if (index >= tables.palette.length)
         throw new UserError('La paleta del proyecto está incompleta.');
      blocks.push([
         bytes.readInt16LE(offset),
         bytes.readInt16LE(offset + 2),
         bytes.readInt16LE(offset + 4),
         index,
      ]);
   }
   bounds(blocks);
   return { ...tables, blocks };
}
