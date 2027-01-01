import { assetFile, assetIndexes } from './assets.ts';
import { bedrockInstallations } from './bedrock.ts';
import { artwork, clients, type Client } from './installations.ts';
import { json, manifest, record } from './json.ts';

/** Locate language files and their metadata in the launcher's asset index.
 * @param client Installed version and profile paths.
 * @param codes Restrict file checks to these codes when loading a dictionary.
 * @returns Locale codes and optional pack metadata mapped to local object paths.
 */
function paths(client: Client, codes?: string[]) {
   const result = new Map<string, string>();
   for (const objects of assetIndexes(client)) {
      for (const [key, asset] of Object.entries(objects)) {
         const code =
            key === 'pack.mcmeta' ? key : /^minecraft\/lang\/([a-z0-9_]+)\.json$/.exec(key)?.[1];
         if (!code || result.has(code) || (codes && !codes.includes(code))) continue;
         const file = assetFile(client, asset);
         if (file) result.set(code, file);
      }
   }
   return result;
}

/** List installed dictionaries using Minecraft's native language and region names. No inputs.
 * @returns Sorted choices for Java clients and Bedrock targets sharing their dictionaries.
 */
export function languages() {
   const result: Record<string, { code: string; label: string }[]> = {};
   const installed = clients();
   for (const client of installed) {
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
   const source = artwork(installed);
   for (const { id } of bedrockInstallations())
      result[id] = source
         ? result[source.installation.id]
         : [{ code: 'en_us', label: 'English (US)' }];
   return result;
}

/** Resolve a local dictionary with bundled English for untranslated keys.
 * @param client Optional installed version and profile paths.
 * @param files Game assets including bundled English.
 * @param locale Preferred code, falling back to Mexican then European Spanish if absent.
 * @returns Translation keys mapped to local language strings.
 */
export function language(
   client: Client | undefined,
   files: Map<string, Uint8Array>,
   locale?: string
): Record<string, unknown> {
   const english = json(files.get('assets/minecraft/lang/en_us.json'));
   if (!client || locale === 'en_us') return english;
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
