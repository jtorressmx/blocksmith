import { join } from 'node:path';

import type { Client } from './installations.ts';
import { manifest, record } from './json.ts';

/** Read the base installation's asset index before any loader-specific additions.
 * @param client Installed release and launcher profile.
 * @returns Local object paths keyed by logical asset names, without testing availability.
 */
export function assetPaths(client: Client) {
   const { root, installation } = client;
   const paths = new Map<string, string>();
   for (const folder of new Set([installation.id, installation.source])) {
      if (folder === '.' || folder === '..') continue;
      const data = manifest(join(root, 'versions', folder, folder + '.json'));
      const index = record(data.assetIndex) && data.assetIndex.id;
      if (typeof index !== 'string' || !/^[\w.-]+$/.test(index)) continue;
      const { objects } = manifest(join(root, 'assets', 'indexes', index + '.json'));
      if (!record(objects)) continue;
      for (const [key, asset] of Object.entries(objects)) {
         const hash = record(asset) && asset.hash;
         if (typeof hash !== 'string' || !/^[a-f0-9]{40}$/.test(hash) || paths.has(key)) continue;
         paths.set(key, join(root, 'assets', 'objects', hash.slice(0, 2), hash));
      }
   }
   return paths;
}
