import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';

import { format, resolveConfig } from 'prettier';

import { bedrockCatalogs } from '../../../../../shared/mod-releases.ts';
import { declarations } from './declarations.ts';
import { indexSamples } from './resources.ts';
import { bedrockIndex, bedrockManifest } from './schema.ts';

const [id, path] = process.argv.slice(2);
const release = bedrockCatalogs.find((b) => b.id === id);
if (!release || !path)
   throw Error('Uso: npm run catalog:bedrock -- bedrock:1.26.70 <archivo-min.zip>');
const data = readFileSync(path);
if (createHash('sha256').update(data).digest('hex') !== release.sha256)
   throw Error('El archivo no coincide con la publicación de Mojang.');
const { api, resources } = declarations(release);
indexSamples(release, data, resources, api);
const inventory = bedrockIndex.parse({ api, resources });
const archive = brotliCompressSync(Buffer.from(JSON.stringify(inventory)), {
   params: { [constants.BROTLI_PARAM_QUALITY]: 7 },
});
/** Count disjoint records for reporting and deterministic validation.
 * @param names One category per record.
 * @returns Totals keyed by category.
 */
function counts(names: string[]) {
   const rows: Record<string, number> = Object.create(null);
   for (const name of names) rows[name] = (rows[name] ?? 0) + 1;
   return rows;
}
const manifest = bedrockManifest.parse({
   target: id,
   samples: release.samples,
   sourceHash: release.sha256,
   sha256: createHash('sha256').update(archive).digest('hex'),
   modules: release.modules,
   license: readFileSync(join(import.meta.dirname, 'MIT.txt'), 'utf8')
      .replaceAll('\r\n', '\n')
      .trim(),
   declarations: api.length,
   resources: resources.length,
   registries: counts(resources.map((r) => r.registry)),
   kinds: counts(api.map((a) => a.kind)),
});
const out = join(import.meta.dirname, '..', id.replace(':', '-'));
const json = await format(JSON.stringify(manifest), {
   ...(await resolveConfig(out + '.json')),
   filepath: out + '.json',
});
writeFileSync(out + '.br', archive);
writeFileSync(out + '.json', json);
process.stdout.write(
   id +
      ' ' +
      manifest.declarations +
      ' declarations, ' +
      manifest.resources +
      ' resources, ' +
      manifest.sha256 +
      '\n'
);
