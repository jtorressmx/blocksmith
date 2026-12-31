import { type BlockInfo, species } from '../../../shared/types.ts';
import { nativeInfo } from './bedrock.ts';
import { infer } from '../states/infer.ts';
import { json } from './json.ts';
import { language } from './language.ts';
import { type Metadata, registry } from './registry.ts';
import { resources, type Resources } from './resources.ts';

export type Entry = Omit<Metadata, 'defaults' | 'properties'> & {
   assets: Resources;
   info: BlockInfo;
   definition: Record<string, unknown>;
};

const indexes = new WeakMap<Resources, Map<string, Entry>>();

/** Resolve a block label, including banners that share their standing variant's translation.
 * @param words Translations for the requested language.
 * @param key Unqualified block ID.
 * @returns Localized label or a readable ID for unknown blocks.
 */
function blockName(words: Record<string, unknown>, key: string) {
   const title =
      words['block.minecraft.' + key] ??
      words['block.minecraft.' + key.replace(/_wall_banner$/, '_banner')];
   return typeof title === 'string' ? title : key.replaceAll('_', ' ');
}

/**
 * Join edition-specific placement domains with local artwork and translated names.
 * @param assets Resources for a single installed release.
 * @returns Lookup table by unqualified block id, shared for the lifetime of the archive.
 */
export function index(assets: Resources): Map<string, Entry> {
   const cached = indexes.get(assets);
   if (cached) return cached;
   const map = new Map<string, Entry>();
   const { client, files, ids } = assets;
   const words = language(client, files);
   const dictionary = assets.bedrock?.dictionary ?? registry(assets.version);
   for (const key of ids) {
      const definition = json(files.get('assets/minecraft/blockstates/' + key + '.json'));
      const { properties, defaults, ...physical } =
         dictionary.get(key) ?? infer(key, definition, assets.version);
      const name = blockName(words, key);
      const bedrock = assets.bedrock && nativeInfo(assets.bedrock, key, defaults);
      map.set(key, {
         assets,
         definition,
         ...physical,
         info: { id: 'minecraft:' + key, name, properties, defaults, bedrock },
      });
   }
   indexes.set(assets, map);
   return map;
}

/**
 * List valid block ids, labels, states and defaults available to agents and the UI.
 * @param version Selected game registry.
 * @param locale Optional language override, isolated from the shared registry.
 * @returns Catalog in stable id order.
 */
export function catalog(version: string, locale?: string): BlockInfo[] {
   const assets = resources(version);
   const entries = index(assets);
   if (!locale) return Array.from(entries.values(), (entry) => entry.info);
   const words = language(assets.client, assets.files, locale);
   return Array.from(entries, ([key, entry]) => ({ ...entry.info, name: blockName(words, key) }));
}

/** Include air and decorative entities without registering them as placeable blocks.
 * @param version Selected Java or Bedrock release.
 * @param locale Optional Minecraft language override.
 * @returns Namespaced IDs paired with localized display names.
 */
export function blockNames(version: string, locale?: string): [string, string][] {
   const { client, files, ids } = resources(version);
   const words = language(client, files, locale);
   const names = ['air', ...ids].map((key): [string, string] => [
      'minecraft:' + key,
      blockName(words, key),
   ]);
   for (const id of species) {
      const name = words['entity.minecraft.' + id];
      names.push(['entity:' + id, typeof name === 'string' ? name : id.replaceAll('_', ' ')]);
   }
   return names;
}
