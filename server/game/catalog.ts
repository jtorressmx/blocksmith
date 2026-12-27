import type { BlockInfo } from '../../shared/types.ts';
import { infer } from './infer.ts';
import { json } from './json.ts';
import { language } from './language.ts';
import { registry } from './registry.ts';
import { resources, type Resources } from './resources.ts';

export type Entry = {
   info: BlockInfo;
   transparent: boolean;
   definition: Record<string, unknown>;
};

const indexes = new WeakMap<Resources, Map<string, Entry>>();

/**
 * Join actual game blockstate definitions with matching translated names and physical metadata.
 * @param assets Resources for a single installed release.
 * @returns Lookup table by unqualified block id, shared for the lifetime of the archive.
 */
export function index(assets: Resources): Map<string, Entry> {
   const cached = indexes.get(assets);
   if (cached) return cached;
   const map = new Map<string, Entry>();
   const { client, files, ids } = assets;
   const words = language(client, files);
   const dictionary = registry(client.installation.id);
   for (const key of ids) {
      const definition = json(files.get('assets/minecraft/blockstates/' + key + '.json'));
      const { properties, defaults, transparent } = dictionary.get(key) ?? infer(key, definition);
      const title = words['block.minecraft.' + key];
      const name = typeof title === 'string' ? title : key.replaceAll('_', ' ');
      map.set(key, {
         definition,
         transparent,
         info: { id: 'minecraft:' + key, name, properties, defaults },
      });
   }
   indexes.set(assets, map);
   return map;
}

/**
 * List valid block ids, labels, states and defaults available to agents and the UI.
 * @param version Exact id of a local Java version.
 * @returns Catalog in stable id order.
 */
export function catalog(version: string): BlockInfo[] {
   return Array.from(index(resources(version)).values(), (entry) => entry.info);
}
