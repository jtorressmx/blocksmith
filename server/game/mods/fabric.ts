import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { compareVersions } from 'compare-versions';
import { zipSync } from 'fflate';

import type { BlockSpec, ModTarget } from '../../../shared/block-mod.ts';
import { type Side, sides } from '../../../shared/faces.ts';
import { entrypoint, fabricClasses } from './fabric-runtime.ts';
import { json, testFunction } from './pack.ts';
import { clients } from '../resources/installations.ts';
import { manifest, record } from '../resources/json.ts';

const version = '1.21.1';
const minLoader = '0.19.3';
export const fabricApi = '0.116.13';
type FabricProfile = { target: ModTarget; loaderJar: string };

/** Resolve a launcher library using validated coordinates, independent of profile URLs.
 * @param root Configured game directory.
 * @param artifact Fabric library name.
 * @param release Numeric version from the supported game or loader.
 * @returns Path to a locally installed archive or undefined for incomplete profiles.
 */
function library(root: string, artifact: string, release: string) {
   const path = join(
      root,
      'libraries',
      'net',
      'fabricmc',
      artifact,
      release,
      artifact + '-' + release + '.jar'
   );
   const info = lstatSync(path, { throwIfNoEntry: false });
   if (info?.isFile() && info.size > 0 && info.size <= 16 * 1024 * 1024) return path;
}

/** Match complete local Java clients with their installed Fabric launcher profiles. No inputs.
 * @returns One trusted compiler classpath per supported game and loader pair.
 */
export function fabricProfiles(): FabricProfile[] {
   const client = clients().find(({ installation }) => installation.id === version);
   if (!client || !library(client.root, 'intermediary', version)) return [];
   const directory = join(client.root, 'versions');
   const profiles = new Map<string, FabricProfile>();
   for (const folder of readdirSync(directory, { withFileTypes: true })) {
      if (!folder.isDirectory()) continue;
      const meta = manifest(join(directory, folder.name, folder.name + '.json'));
      if (
         meta.inheritsFrom !== version ||
         meta.mainClass !== 'net.fabricmc.loader.impl.launch.knot.KnotClient' ||
         !Array.isArray(meta.libraries)
      )
         continue;
      const entries: unknown[] = meta.libraries;
      const libraries = entries.flatMap((entry) =>
         record(entry) && typeof entry.name === 'string' ? [entry.name] : []
      );
      if (!libraries.includes('net.fabricmc:intermediary:' + version)) continue;
      const loader = libraries
         .find((name) => /^net\.fabricmc:fabric-loader:\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(name))
         ?.split(':')[2];
      if (!loader || compareVersions(loader, minLoader) < 0) continue;
      const loaderJar = library(client.root, 'fabric-loader', loader);
      if (!loaderJar) continue;
      const id = 'fabric:' + version + ':' + loader;
      profiles.set(id, { target: { id, edition: 'java', version, loader, fabricApi }, loaderJar });
   }
   return [...profiles.values()];
}

/** Register a placeable full block, its inventory model, native sounds and survival drop.
 * @param profile Local loader and matching Java version.
 * @param spec Validated registration, physics and display settings.
 * @param textures Unshaded 16-pixel PNG for each outward face.
 * @param revision Published workshop revision used for the mod version.
 * @returns A ready-to-install mod archive with no third-party classes.
 */
export async function fabricMod(
   profile: FabricProfile,
   spec: BlockSpec,
   textures: Record<Side, Uint8Array>,
   revision: number
) {
   const { namespace, path, sound, name } = spec;
   const id = namespace + ':' + path;
   const model = namespace + ':block/' + path;
   const assets = 'assets/' + namespace + '/';
   const data = 'data/' + namespace + '/';
   const language = json({ ['block.' + namespace + '.' + path]: name });
   const faces = Object.fromEntries(sides.map((side) => [side, model + '_' + side]));
   const files: Record<string, Uint8Array> = {
      ...(await fabricClasses(profile.loaderJar, spec)),
      'fabric.mod.json': json({
         schemaVersion: 1,
         id: namespace,
         version: '1.0.' + revision,
         name,
         environment: '*',
         entrypoints: { main: [entrypoint(namespace)] },
         depends: {
            fabricloader: '>=' + minLoader,
            'fabric-api': '>=' + fabricApi,
            minecraft: version,
            java: '>=21',
         },
      }),
      [assets + 'blockstates/' + path + '.json']: json({ variants: { '': { model } } }),
      [assets + 'models/block/' + path + '.json']: json({
         parent: 'minecraft:block/cube',
         textures: { ...faces, particle: faces.up },
      }),
      [assets + 'models/item/' + path + '.json']: json({ parent: model }),
      [assets + 'lang/en_us.json']: language,
      [assets + 'lang/es_mx.json']: language,
      [assets + 'lang/es_es.json']: language,
      [data + 'loot_table/blocks/' + path + '.json']: json({
         type: 'minecraft:block',
         pools: [
            {
               rolls: 1,
               conditions: [{ condition: 'minecraft:survives_explosion' }],
               entries: [{ type: 'minecraft:item', name: id }],
            },
         ],
      }),
      [data + 'function/test.mcfunction']: testFunction(id),
   };
   for (const side of sides)
      files[assets + 'textures/block/' + path + '_' + side + '.png'] = textures[side];
   const tool = sound === 'wood' ? 'axe' : sound === 'stone' ? 'pickaxe' : 'shovel';
   files['data/minecraft/tags/block/mineable/' + tool + '.json'] = json({
      replace: false,
      values: [id],
   });
   return Buffer.from(zipSync(files));
}
