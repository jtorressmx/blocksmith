import { lstatSync } from 'node:fs';
import { join } from 'node:path';

import { type Client } from './installations.ts';
import { manifest, record } from './json.ts';

/** Read optional launcher indexes in release then loader order.
 * @param client Installed version and local launcher root.
 * @returns An iterable of object dictionaries from valid manifests.
 */
export function* assetIndexes(client: Client) {
   const { root, installation } = client;
   for (const folder of new Set([installation.id, installation.source])) {
      if (folder === '.' || folder === '..') continue;
      const data = manifest(join(root, 'versions', folder, folder + '.json'));
      const index = record(data.assetIndex) && data.assetIndex.id;
      if (typeof index !== 'string' || !/^[\w.-]+$/.test(index)) continue;
      const { objects } = manifest(join(root, 'assets', 'indexes', index + '.json'));
      if (record(objects)) yield objects;
   }
}

/** Resolve an indexed object without accepting paths from its manifest.
 * @param client Installed version and launcher root.
 * @param asset Untrusted entry from an asset index.
 * @param limit Maximum allowed file size in bytes.
 * @returns A local regular file or undefined for missing or unusable assets.
 */
export function assetFile(client: Client, asset: unknown, limit = 8_388_608) {
   const hash = record(asset) && asset.hash;
   if (typeof hash !== 'string' || !/^[a-f0-9]{40}$/.test(hash)) return;
   const file = join(client.root, 'assets', 'objects', hash.slice(0, 2), hash);
   try {
      const stat = lstatSync(file, { throwIfNoEntry: false });
      if (stat?.isFile() && stat.size <= limit) return file;
   } catch {
      return;
   }
}
