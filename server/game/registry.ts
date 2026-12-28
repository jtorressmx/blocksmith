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
      emitLight: z.int().min(0).max(15).optional(),
      filterLight: z.int().min(0).max(15).optional(),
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
 * Read only the matching physical-state dictionary, never another version's defaults.
 * @param version Base Java release from the local client.
 * @returns State domains, defaults and light levels by bare id, empty for unknown releases.
 */
export function registry(version: string): Map<string, Metadata> {
   const meta = new Map<string, Metadata>();
   const paths: unknown = load(registryRoot + '/dataPaths.json');
   if (!record(paths) || !record(paths.pc)) return meta;
   const row = paths.pc[version];
   if (!record(row) || typeof row.blocks !== 'string' || !/^pc\/[\w.-]+$/.test(row.blocks))
      return meta;
   const entries = schema.safeParse(load(registryRoot + '/' + row.blocks + '/blocks.json'));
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
