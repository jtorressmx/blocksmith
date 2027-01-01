import { zipSync } from 'fflate';

import type { BlockSpec } from '../../../shared/block-mod.ts';
import { type Side, sides } from '../../../shared/faces.ts';
import { fabric1_21_1, fabric1_21_11, type FabricRelease } from '../../../shared/mod-releases.ts';
import type { EntitySpec } from '../../../shared/mod-rules.ts';
import { UserError } from '../../core/limits.ts';
import { type EntityMesh, javaElement, paintedTexture } from './entity-mesh.ts';
import { animalLoot } from './fabric-animal.ts';
import { entityEntrypoints, fabricEntityClasses, speciesPaths } from './fabric-entity.ts';
import type { Hostile } from './fabric-hostile.ts';
import { motionBytes } from './fabric-motion.ts';
import { type Ore, oreFiles } from './fabric-ores.ts';
import { entrypoint, fabricClasses, type Registration } from './fabric-runtime.ts';
import { animalTest, json, testFunction } from './pack.ts';

/** Stamp Fabric metadata and localized names for a single game registry.
 * @param spec Registered element and display name.
 * @param revision Published workshop revision.
 * @param release Exact engine and dependencies supported by this builder.
 * @param materials Full registration list for a shared block pack, if applicable.
 * @returns Shared JAR manifest and language files with version-locked game requirements.
 */
function metadata(
   spec: BlockSpec | EntitySpec,
   revision: number,
   release: FabricRelease,
   materials?: Registration[]
): Record<string, Uint8Array> {
   const { namespace, path, name } = spec;
   const block = 'sound' in spec;
   const language = json(
      materials
         ? Object.fromEntries(
              materials.map(({ spec }) => ['block.' + namespace + '.' + spec.path, spec.name])
           )
         : { [(block ? 'block.' : 'entity.') + namespace + '.' + path]: name }
   );
   const translucent = materials?.some((m) => m.shape === 'glass');
   const rulesVersion = 'bindings' in spec ? 3 : 'panic' in spec ? 2 : 1;
   const entrypoints = block
      ? {
           main: [entrypoint(namespace)],
           client: translucent ? [entrypoint(namespace) + '$Client'] : undefined,
        }
      : entityEntrypoints(namespace);
   return manifest({ namespace, name }, revision, release, entrypoints, language, {
      rulesVersion,
      kind: block ? 'block' : 'entity',
   });
}

/** Share a version-locked manifest and language assets across all Fabric packages.
 * @param identity Validated mod identifier and display name.
 * @param revision Package release number.
 * @param release Exact Fabric and game requirements.
 * @param entrypoints Common and optional client initializers.
 * @param language Encoded translations.
 * @param rules Export contract metadata.
 * @returns Manifest and localized entries keyed by archive path.
 */
export function manifest(
   identity: Pick<BlockSpec, 'namespace' | 'name'>,
   revision: number,
   release: FabricRelease,
   entrypoints: { main: string[]; client?: string[] },
   language: Buffer,
   rules: object
) {
   const { namespace, name } = identity;
   const assets = 'assets/' + namespace + '/lang/';
   const { loader, fabricApi, version, java, id } = release;
   return {
      'fabric.mod.json': json({
         schemaVersion: 1,
         id: namespace,
         version: '1.0.' + revision,
         name,
         environment: '*',
         entrypoints,
         depends: {
            fabricloader: '>=' + loader,
            'fabric-api': '>=' + fabricApi,
            minecraft: version,
            java: '>=' + java,
         },
         custom: {
            'blocksmith:rules': { target: id, ...rules },
         },
      }),
      [assets + 'en_us.json']: language,
      [assets + 'es_mx.json']: language,
      [assets + 'es_es.json']: language,
   };
}

/** Build a summonable creature with server-side AI and a client-only renderer.
 * @param spec Validated attributes and behavior settings.
 * @param mesh Selected rigid geometry and native texture.
 * @param revision Published workshop revision.
 * @param version Exact game version of the requested creature profile.
 * @returns Installable JAR containing only generated resources and classes.
 */
export async function fabricEntity(
   spec: EntitySpec,
   mesh: EntityMesh,
   revision: number,
   version: string
) {
   if (version !== fabric1_21_1.version)
      throw new UserError('Versión de Fabric sin exportador de criaturas.');
   return Buffer.from(
      zipSync({
         ...metadata(spec, revision, fabric1_21_1),
         ...(await entityFiles(spec, mesh)),
      })
   );
}

/** Compile an entity with independent resources in standalone or project mode.
 * @param spec Validated creature profile.
 * @param mesh Selected geometry and optional baked animation.
 * @param project Whether to isolate species resources in a combined project.
 * @param hostile Optional native melee behavior.
 * @returns Generated common and client classes and species resources.
 */
export async function entityFiles(
   spec: EntitySpec,
   mesh: EntityMesh,
   project = false,
   hostile?: Hostile
) {
   const assets = 'assets/' + spec.namespace + '/';
   const test = project ? 'test/entity/' + spec.path : 'test';
   const { motionRoot } = speciesPaths(spec, project);
   return {
      ...(await fabricEntityClasses(spec, mesh, hostile, project)),
      ...(mesh.motion
         ? { ['assets/' + motionRoot + '/motion.bin']: motionBytes(mesh.motion) }
         : {}),
      ...('panic' in spec
         ? {
              ...animalLoot(spec),
              ['data/' + spec.namespace + '/function/' + test + '.mcfunction']: animalTest(spec),
           }
         : {}),
      [assets + 'textures/entity/' + spec.path + '.png']: mesh.png,
   };
}

/** Register a placeable full block, its inventory model, native sounds and survival drop.
 * @param spec Validated registration, physics and display settings.
 * @param textures Unshaded 16-pixel PNG for each outward face.
 * @param revision Published workshop revision used for the mod version.
 * @param version Exact Minecraft release selected by the export adapter.
 * @returns A ready-to-install mod archive with no third-party classes.
 */
export async function fabricMod(
   spec: BlockSpec,
   textures: Record<Side, Uint8Array>,
   revision: number,
   version: string
) {
   return fabricSet(spec.name, [{ spec, textures }], revision, version);
}

type Material =
   | Extract<Registration, { shape: 'cuboids' }>
   | (Exclude<Registration, { shape: 'cuboids' }> & { textures: Record<Side, Uint8Array> });

/** Package multiple published blocks under one namespace and one initializer.
 * @param name Localized mod title.
 * @param entries Nonempty bounded registrations sharing one namespace.
 * @param revision Package release number.
 * @param version Exact Fabric target release.
 * @returns JAR bytes containing merged translations, tool tags and per-block loot and test functions.
 */
export async function fabricSet(
   name: string,
   entries: Material[],
   revision: number,
   version: string
) {
   if (!entries.length || entries.length > 64) throw new UserError('Incluye entre 1 y 64 bloques.');
   const first = entries[0].spec;
   if (
      entries.some((e) => e.spec.namespace !== first.namespace) ||
      new Set(entries.map((e) => e.spec.path)).size !== entries.length
   )
      throw new UserError('Usa el mismo namespace y un path distinto para cada bloque.');
   const release = [fabric1_21_1, fabric1_21_11].find((item) => item.version === version);
   if (!release) throw new UserError('Versión de Fabric sin exportador de bloques.');
   return Buffer.from(
      zipSync({
         ...metadata({ ...first, name }, revision, release, entries),
         ...(await blockFiles(entries, release)),
      })
   );
}

/** Generate block classes and resources without writing a package manifest.
 * @param entries Checked blocks with distinct IDs in one namespace.
 * @param release Engine contract for item registration.
 * @param ores Optional native features targeting registered cubes.
 * @returns Archive entries including the native item models, loot and tools.
 */
export async function blockFiles(entries: Material[], release: FabricRelease, ores: Ore[] = []) {
   const keyed = release.id === fabric1_21_11.id;
   const files: Record<string, Uint8Array> = {
      ...oreFiles(entries[0].spec.namespace, ores),
      ...(await fabricClasses(entries, keyed, ores)),
   };
   const tools = new Map<string, string[]>();
   for (const entry of entries) {
      const { spec, shape } = entry;
      const { namespace, path, sound } = spec;
      const id = namespace + ':' + path;
      const model = namespace + ':block/' + path;
      const assets = 'assets/' + namespace + '/';
      const data = 'data/' + namespace + '/';
      const modelPath = assets + 'models/block/' + path + '.json';
      if (entry.shape === 'cuboids') {
         const { cuboids, palette, size } = entry.design;
         const atlas = paintedTexture(cuboids, palette);
         const texture = namespace + ':block/cuboids/' + path;
         files[modelPath] = json({
            parent: 'minecraft:block/block',
            textures: { palette: texture, particle: texture },
            elements: atlas.elements.map((box) => javaElement(box, size, atlas.size)),
         });
         files[assets + 'textures/block/cuboids/' + path + '.png'] = atlas.png;
      } else {
         const faces = Object.fromEntries(sides.map((side) => [side, model + '_' + side]));
         files[modelPath] = json({
            parent: 'minecraft:block/cube',
            textures: { ...faces, particle: faces.up },
         });
         for (const side of sides)
            files[assets + 'textures/block/' + path + '_' + side + '.png'] = entry.textures[side];
      }

      const variants =
         shape === 'pillar'
            ? { 'axis=y': { model }, 'axis=x': { model, x: 90, y: 90 }, 'axis=z': { model, x: 90 } }
            : { '': { model } };
      Object.assign(files, {
         [assets + 'blockstates/' + path + '.json']: json({ variants }),
         [assets + 'models/item/' + path + '.json']: json({ parent: model }),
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
         [data +
         (entries.length === 1
            ? 'function/test.mcfunction'
            : 'function/test/' + path + '.mcfunction')]: testFunction(id),
      });
      if (keyed)
         files[assets + 'items/' + path + '.json'] = json({
            model: { type: 'minecraft:model', model: namespace + ':item/' + path },
         });
      const tool = sound === 'wood' ? 'axe' : sound === 'stone' ? 'pickaxe' : 'shovel';

      const values = tools.get(tool) ?? [];
      values.push(id);
      tools.set(tool, values);
   }
   for (const [tool, values] of tools)
      files['data/minecraft/tags/block/mineable/' + tool + '.json'] = json({
         replace: false,
         values,
      });
   return files;
}
