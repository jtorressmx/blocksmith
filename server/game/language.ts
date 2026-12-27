import { lstatSync } from 'node:fs';
import { join } from 'node:path';

import { clients, type Client } from './installations.ts';
import { json, manifest, record } from './json.ts';

/** Locate language files and their metadata in the launcher's asset index.
 * @param client Installed version and profile paths.
 * @param codes Restrict file checks to these codes when loading a dictionary.
 * @returns Locale codes and optional pack metadata mapped to local object paths.
 */
function paths(client: Client, codes?: string[]) {
   const { root, installation } = client;
   const result = new Map<string, string>();
   for (const folder of new Set([installation.id, installation.source])) {
      if (folder === '.' || folder === '..') continue;
      const data = manifest(join(root, 'versions', folder, folder + '.json'));
      const index = record(data.assetIndex) && data.assetIndex.id;
      if (typeof index !== 'string' || !/^[\w.-]+$/.test(index)) continue;
      const { objects } = manifest(join(root, 'assets', 'indexes', index + '.json'));
      if (!record(objects)) continue;
      for (const [key, asset] of Object.entries(objects)) {
         const code =
            key === 'pack.mcmeta' ? key : /^minecraft\/lang\/([a-z0-9_]+)\.json$/.exec(key)?.[1];
         if (!code || result.has(code) || (codes && !codes.includes(code))) continue;
         const hash = record(asset) && asset.hash;
         if (typeof hash !== 'string' || !/^[a-f0-9]{40}$/.test(hash)) continue;
         const file = join(root, 'assets', 'objects', hash.slice(0, 2), hash);
         try {
            if (lstatSync(file, { throwIfNoEntry: false })?.isFile()) result.set(code, file);
         } catch {
            continue;
         }
      }
   }
   return result;
}

/** List installed dictionaries using Minecraft's native language and region names. No inputs.
 * @returns Sorted choices keyed by Java release, including bundled US English.
 */
export function languages() {
   const result: Record<string, { code: string; label: string }[]> = {};
   for (const client of clients()) {
      const files = paths(client);
      const pack = files.get('pack.mcmeta');
      const metadata = pack && manifest(pack).language;
      files.delete('pack.mcmeta');
      const options = [];
      for (const code of new Set(['en_us', ...files.keys()])) {
         const entry = record(metadata) && metadata[code];
         const label =
            record(entry) && typeof entry.name === 'string' && typeof entry.region === 'string'
               ? entry.name + ' (' + entry.region + ')'
               : code === 'en_us'
                 ? 'English (US)'
                 : code;
         options.push({ code, label });
      }
      result[client.installation.id] = options.sort((a, b) => a.label.localeCompare(b.label, 'es'));
   }
   return result;
}

/** Resolve a local dictionary with bundled English for untranslated keys.
 * @param client Installed version and profile paths.
 * @param files Game assets including bundled English.
 * @param locale Preferred code, falling back to Mexican then European Spanish if absent.
 * @returns Translation keys mapped to local language strings.
 */
export function language(
   client: Client,
   files: Map<string, Uint8Array>,
   locale?: string
): Record<string, unknown> {
   const english = json(files.get('assets/minecraft/lang/en_us.json'));
   if (locale === 'en_us') return english;
   const codes = [...new Set([locale ?? 'es_mx', 'es_mx', 'es_es'])];
   const available = paths(client, codes);
   for (const code of codes) {
      const file = available.get(code);
      if (!file) continue;
      const words = manifest(file);
      if (Object.keys(words).length) return { ...english, ...words };
   }
   return english;
}
