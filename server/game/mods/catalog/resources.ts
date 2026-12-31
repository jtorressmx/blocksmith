import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import { strFromU8, unzipSync } from 'fflate';
import { z } from 'zod';

import type { Resource } from './schema.ts';
import { fabricTags, minecraft, pin, serverJar } from './sources.ts';

const dictionary = z.record(z.string(), z.record(z.string(), z.unknown()));
const registryDump = z.record(z.string(), z.object({ entries: dictionary }));
const gameData = /^data\/([^/]+)\/((?:worldgen\/|tags\/(?:worldgen\/)?)?[^/]+)\/(.+)\.(json|nbt)$/;
const tag = z.object({
   values: z.array(
      z.union([z.string(), z.object({ id: z.string(), required: z.boolean().optional() })])
   ),
});
const language = z.record(z.string(), z.string());
const translation: Record<string, string> = {
   entity_type: 'entity',
   mob_effect: 'effect',
   'worldgen/biome': 'biome',
   attribute: 'attribute.name',
   custom_stat: 'stat',
   damage_type: 'death.attack',
};

/** Run Mojang's pinned reports provider in an isolated directory. No inputs.
 * @returns Registry IDs, defaults, block state domains, commands and network packet IDs.
 */
function reports(): Resource[] {
   const cwd = mkdtempSync(join(tmpdir(), 'blocksmith-reports-'));
   try {
      execFileSync(
         'java',
         [
            '-DbundlerMainClass=net.minecraft.data.Main',
            '-jar',
            serverJar,
            '--reports',
            '--output',
            'snapshot',
         ],
         { cwd, windowsHide: true, timeout: 120000 }
      );
      /** Read one generated report.
       * @param name Report basename.
       * @returns Untyped JSON for its report-specific schema.
       */
      function read(name: string): unknown {
         return JSON.parse(readFileSync(join(cwd, 'snapshot/reports', name + '.json'), 'utf8'));
      }
      const blocks = dictionary.parse(read('blocks'));
      const items = dictionary.parse(read('items'));
      const result: Resource[] = [];
      for (const [key, { entries }] of Object.entries(registryDump.parse(read('registries')))) {
         const registry = key.replace(/^minecraft:/, '');
         for (const [id, data] of Object.entries(entries)) {
            const details = { ...data };
            if (registry === 'item') Object.assign(details, items[id]);
            if (registry === 'block') {
               const { states, ...settings } = blocks[id];
               const values = z
                  .array(
                     z.object({
                        default: z.boolean().optional(),
                        properties: z.record(z.string(), z.string()).optional(),
                        id: z.int(),
                     })
                  )
                  .parse(states);
               Object.assign(details, settings, {
                  stateCount: values.length,
                  defaultState: values.find((state) => state.default),
               });
            }
            result.push({ registry, id, source: 'minecraft', details });
         }
      }
      const commands = z.object({ children: dictionary }).parse(read('commands')).children;
      for (const [id, details] of Object.entries(commands))
         result.push({ registry: 'command', id, source: 'minecraft', details });
      const packets = z.record(z.string(), z.record(z.string(), dictionary)).parse(read('packets'));
      for (const [phase, directions] of Object.entries(packets))
         for (const [side, packets] of Object.entries(directions))
            for (const [id, details] of Object.entries(packets))
               result.push({
                  registry: 'packet/' + phase + '/' + side,
                  id,
                  source: 'minecraft',
                  details,
               });
      return result;
   } finally {
      rmSync(cwd, { recursive: true, force: true });
   }
}

/** Read only the selected release's Mexican Spanish resource from the local Java installation. No inputs.
 * @returns The verified translation dictionary.
 */
function spanishNames() {
   const hash = pin.spanish;
   const folder = process.env.APPDATA
      ? join(process.env.APPDATA, '.minecraft')
      : join(homedir(), '.minecraft');
   const asset = join('assets', 'objects', hash.slice(0, 2), hash);
   const cache = join(
      process.env.GRADLE_USER_HOME ?? join(homedir(), '.gradle'),
      'caches',
      'fabric-loom',
      asset
   );
   const bytes = readFileSync(existsSync(cache) ? cache : join(folder, asset));
   if (createHash('sha1').update(bytes).digest('hex') !== hash)
      throw new Error('Expected es_mx asset index ' + pin.assetIndex);
   return language.parse(JSON.parse(bytes.toString('utf8')));
}

/** Add data pack identifiers and outgoing references without including game assets.
 * @param result Accumulator of indexed resources.
 * @param source Module contributing this data file.
 * @param path JAR-relative vanilla or Fabric data path.
 * @param bytes File contents for tag membership or reference discovery.
 * @returns Nothing. Optional built-in experiment packs are excluded.
 */
function dataFile(result: Resource[], source: string, path: string, bytes: Uint8Array) {
   const match = gameData.exec(path);
   if (!match || match[2] === 'datapacks') return;
   const [, namespace, registry, name, format] = match;
   const entry: Resource = { registry, id: namespace + ':' + name, source };
   if (format === 'json') {
      const text = strFromU8(bytes);
      if (registry.startsWith('tags/')) {
         const values = tag.parse(JSON.parse(text)).values;
         entry.references = values.map((v) => (typeof v === 'string' ? v : v.id));
         const optional = values.flatMap((v) =>
            typeof v !== 'string' && v.required === false ? [v.id] : []
         );
         if (optional.length) entry.details = { optional };
      } else {
         entry.references = [
            ...new Set([...text.matchAll(/"(#?[a-z0-9_.-]+:[a-z0-9_./-]+)"/g)].map((m) => m[1])),
         ];
         if (registry === 'recipe') {
            const recipe = z
               .object({ type: z.string(), result: z.unknown().optional() })
               .parse(JSON.parse(text));
            entry.details = recipe;
         }
      }
   }
   result.push(entry);
}

/** Merge version-matched reports, translations and base data pack references. No inputs.
 * @returns Stable list keyed by registry, resource ID and contributing module.
 */
export function resources() {
   const result = reports();
   const lang = 'assets/minecraft/lang/en_us.json';
   const files = unzipSync(readFileSync(minecraft), {
      filter: (entry) => entry.name === lang || gameData.test(entry.name),
   });
   const en = language.parse(JSON.parse(strFromU8(files[lang])));
   const es = spanishNames();
   for (const [path, data] of Object.entries(files)) dataFile(result, 'minecraft', path, data);
   for (const [file, data] of fabricTags) {
      const index = file.indexOf('/');
      dataFile(result, file.slice(0, index), file.slice(index + 1), data);
   }
   for (const entry of result) {
      const { registry, id } = entry;
      const key = (translation[registry] ?? registry) + '.' + id.replace(':', '.');
      const block = 'block.' + id.replace(':', '.');
      entry.name = en[key] ?? (registry === 'item' ? en[block] : undefined);
      entry.spanish = es[key] ?? (registry === 'item' ? es[block] : undefined);
   }
   return result.sort((a, b) =>
      a.registry + ' ' + a.id + ' ' + a.source < b.registry + ' ' + b.id + ' ' + b.source ? -1 : 1
   );
}
