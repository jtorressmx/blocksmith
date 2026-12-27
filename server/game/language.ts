import { join } from 'node:path';

import type { Client } from './installations.ts';
import { json, manifest, record } from './json.ts';

/**
 * Resolve the client's own Spanish dictionary, preferring Mexican Spanish.
 * @param client Installed version and profile paths.
 * @param files Game assets including the bundled English fallback.
 * @returns Translation keys mapped to local language strings, when available.
 */
export function language(client: Client, files: Map<string, Uint8Array>): Record<string, unknown> {
   const { root, installation } = client;
   const english = json(files.get('assets/minecraft/lang/en_us.json'));
   for (const folder of new Set([installation.id, installation.source])) {
      if (folder === '.' || folder === '..') continue;
      const data = manifest(join(root, 'versions', folder, folder + '.json'));
      const index = record(data.assetIndex) && data.assetIndex.id;
      if (typeof index !== 'string' || !/^[\w.-]+$/.test(index)) continue;
      const { objects } = manifest(join(root, 'assets', 'indexes', index + '.json'));
      if (!record(objects)) continue;
      for (const locale of ['es_mx', 'es_es']) {
         const asset = objects['minecraft/lang/' + locale + '.json'];
         const hash = record(asset) && asset.hash;
         if (typeof hash !== 'string' || !/^[a-f0-9]{40}$/.test(hash)) continue;
         const words = manifest(join(root, 'assets', 'objects', hash.slice(0, 2), hash));
         if (Object.keys(words).length) return { ...english, ...words };
      }
   }
   return english;
}
