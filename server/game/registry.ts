import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { z } from 'zod';

import type { BlockInfo } from '../../shared/types.ts';
import { packaged } from '../runtime.ts';
import { record } from './json.ts';

const load = createRequire(import.meta.url);
const registryRoot = packaged
   ? join(dirname(process.execPath), 'resources', 'registry')
   : 'minecraft-data/minecraft-data/data';
const schema = z.array(
   z.object({
      name: z.string(),
      transparent: z.boolean(),
      emitLight: z.int().min(0).max(15),
      filterLight: z.int().min(0).max(15),
      minStateId: z.number().int(),
      defaultState: z.number().int(),
      states: z.array(
         z.object({
            name: z.string(),
            type: z.string(),
            num_values: z.number().int().positive(),
            values: z.array(z.string()).optional(),
         })
      ),
   })
);

export type Metadata = Pick<BlockInfo, 'defaults' | 'properties'> & {
   transparent: boolean;
   emission?: number;
   filter?: number;
};

/**
 * Look up a versioned data file, including releases sharing an earlier data set.
 * @param version Exact game version identified by the client.
 * @param key Registry file distributed alongside the application.
 * @returns Unvalidated JSON, or undefined if the release has no matching dictionary.
 */
export function dataFile(
   version: string,
   key: 'blocks' | 'items' | 'blockCollisionShapes'
): unknown {
   const paths: unknown = load(registryRoot + '/dataPaths.json');
   if (!record(paths) || !record(paths.pc)) return;
   const row = paths.pc[version];
   const path = record(row) ? row[key] : undefined;
   if (typeof path === 'string' && /^pc\/[\w.-]+$/.test(path) && !path.endsWith('/..'))
      return load(registryRoot + '/' + path + '/' + key + '.json');
}

/** Resolve inventory capacity for each material with a corresponding placement item.
 * @param version Exact Java release.
 * @param palette Canonical project states.
 * @returns Stack sizes keyed by base block ID, omitting unknown or composite materials.
 */
export function stackSizes(version: string, palette: string[]) {
   const items = dataFile(version, 'items');
   const sizes: Record<string, number> = {};
   if (!Array.isArray(items)) return sizes;
   const capacities = new Map<string, number>();
   for (const item of items) {
      if (
         record(item) &&
         typeof item.name === 'string' &&
         typeof item.stackSize === 'number' &&
         Number.isInteger(item.stackSize) &&
         item.stackSize > 0
      )
         capacities.set(item.name, item.stackSize);
   }
   const crops = new Map([
      ['carrots', 'carrot'],
      ['potatoes', 'potato'],
      ['wheat', 'wheat_seeds'],
      ['beetroots', 'beetroot_seeds'],
      ['cocoa', 'cocoa_beans'],
   ]);
   for (const state of palette) {
      const id = state.split('[')[0];
      const name = id.replace(/^minecraft:/, '');
      const item =
         crops.get(name) ??
         name.replace(/(^|_)wall_(?=torch|sign|banner|hanging_sign|head|skull)/, '$1');
      const size = capacities.get(item);
      if (size) sizes[id] = size;
   }
   return sizes;
}

/**
 * Read only the matching physical-state dictionary, never another version's defaults.
 * @param version Base Java release from the local client.
 * @returns State domains, defaults and light levels by bare id, empty for unknown releases.
 */
export function registry(version: string): Map<string, Metadata> {
   const meta = new Map<string, Metadata>();
   const entries = schema.safeParse(dataFile(version, 'blocks'));
   if (!entries.success) return meta;
   for (const block of entries.data) {
      const properties: Metadata['properties'] = {};
      const defaults: Metadata['defaults'] = {};
      let index = block.defaultState - block.minStateId;
      for (const state of block.states.reverse()) {
         const values =
            state.type === 'bool'
               ? ['true', 'false']
               : (state.values ?? Array.from({ length: state.num_values }, (_, i) => String(i)));
         properties[state.name] = values;
         defaults[state.name] = values[index % values.length];
         index = Math.floor(index / values.length);
      }
      meta.set(block.name, {
         defaults,
         properties,
         transparent: block.transparent,
         emission: block.emitLight,
         filter: block.filterLight,
      });
   }
   return meta;
}
