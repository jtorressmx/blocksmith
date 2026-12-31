import { zipSync } from 'fflate';
import { PNG } from 'pngjs';

import { type Behavior, pixels } from '../../../shared/behavior.ts';
import type { BlockSpec } from '../../../shared/block-mod.ts';
import { type Side, sides } from '../../../shared/faces.ts';
import { fabric1211, type EntitySpec, type ItemSpec } from '../../../shared/mod-rules.ts';
import { type BlockMesh, columnModels } from './block-mesh.ts';
import type { EntityMesh } from './entity-mesh.ts';
import { animalLoot } from './fabric-animal.ts';
import { entityEntrypoints, fabricEntityClasses } from './fabric-entity.ts';
import { motionBytes } from './fabric-motion.ts';
import { entrypoint, fabricClasses, itemClasses } from './fabric-object-runtime.ts';
import { animalTest, json, testFunction } from './pack.ts';

type FabricBlock = BlockSpec & { behavior?: Behavior };

/** Stamp Fabric metadata and localized names for a single game registry.
 * @param spec Registered element and display name.
 * @param revision Published workshop revision.
 * @returns Shared JAR manifest and language files with version-locked game requirements.
 */
function metadata(
   spec: FabricBlock | EntitySpec | ItemSpec,
   revision: number
): Record<string, Uint8Array> {
   const { namespace, path, name } = spec;
   const block = 'sound' in spec;
   const kind = block ? 'block' : 'width' in spec ? 'entity' : 'item';
   const assets = 'assets/' + namespace + '/lang/';
   const language = json({ [kind + '.' + namespace + '.' + path]: name });
   const { loader, fabricApi, version, java, id } = fabric1211;
   const rulesVersion = 'behavior' in spec ? 4 : 'bindings' in spec ? 3 : 'panic' in spec ? 2 : 1;
   return {
      'fabric.mod.json': json({
         schemaVersion: 1,
         id: namespace,
         version: '1.0.' + revision,
         name,
         environment: '*',
         entrypoints: block
            ? { main: [entrypoint(namespace)] }
            : kind === 'item'
              ? { main: ['blocksmith.generated.Item_' + namespace] }
              : entityEntrypoints(namespace),
         depends: {
            fabricloader: '>=' + loader,
            'fabric-api': '>=' + fabricApi,
            minecraft: version,
            java: '>=' + java,
         },
         custom: {
            'blocksmith:rules': { target: id, rulesVersion, kind },
         },
      }),
      ...('behavior' in spec && spec.behavior
         ? { ['data/' + namespace + '/blocksmith/behavior.json']: json(spec.behavior) }
         : {}),
      [assets + 'en_us.json']: language,
      [assets + 'es_mx.json']: language,
      [assets + 'es_es.json']: language,
   };
}

/** Package a registered item with the same Java artwork as the static exporter.
 * @param spec Validated item name and inventory behavior.
 * @param geometry Java cuboid elements.
 * @param png Original model atlas.
 * @param revision Published revision.
 * @returns Independent Fabric archive.
 */
export async function fabricItem(
   spec: ItemSpec,
   geometry: object,
   png: Uint8Array,
   revision: number
) {
   const assets = 'assets/' + spec.namespace + '/';
   const resource = spec.namespace + ':item/' + spec.path;
   return Buffer.from(
      zipSync({
         ...metadata(spec, revision),
         ...(await itemClasses(spec)),
         [assets + 'models/item/' + spec.path + '.json']: json({
            ...geometry,
            textures: { palette: resource, particle: resource },
         }),
         [assets + 'textures/item/' + spec.path + '.png']: png,
      })
   );
}

/** Bake every reachable texture mask using the same UVs as the generated mesh.
 * @param spec Registered object and optional pixel switches.
 * @param mesh Atlas with independent rectangles for mutable faces.
 * @param kind Texture directory of the owning registry.
 * @returns Extra PNGs indexed by the tracked mask.
 */
function textureColors(spec: EntitySpec | FabricBlock, mesh: EntityMesh, kind: 'entity' | 'block') {
   const files: Record<string, Uint8Array> = {};
   const colors = pixels('behavior' in spec ? spec.behavior : undefined);
   for (let mask = 1; mask < 1 << colors.length; mask++) {
      const image = PNG.sync.read(Buffer.from(mesh.png));
      for (const [i, p] of colors.entries()) {
         if (!(mask & (1 << i))) continue;
         const box = mesh.boxes.find((b) => p.at.every((n, j) => b.at[j] === n));
         if (!box) throw new Error('Missing validated texture region');
         const r = box.faces[p.face];
         image.data.writeUInt32BE(
            parseInt(p.color.slice(1) + 'ff', 16),
            4 * ((p.v + r.v) * image.width + r.u + p.u)
         );
      }
      files[
         'assets/' + spec.namespace + '/textures/' + kind + '/' + spec.path + '_' + mask + '.png'
      ] = PNG.sync.write(image);
   }
   return files;
}

/** Build a summonable creature with server-side AI and a client-only renderer.
 * @param spec Validated attributes and behavior settings.
 * @param mesh Selected rigid geometry and native texture.
 * @param revision Published workshop revision.
 * @returns Installable JAR containing only generated resources and classes.
 */
export async function fabricObjectEntity(spec: EntitySpec, mesh: EntityMesh, revision: number) {
   return Buffer.from(
      zipSync({
         ...metadata(spec, revision),
         ...(await fabricEntityClasses(spec, mesh)),
         ...textureColors(spec, mesh, 'entity'),
         ...(mesh.motion
            ? { ['assets/' + spec.namespace + '/motion.bin']: motionBytes(mesh.motion) }
            : {}),
         ...('panic' in spec
            ? {
                 ...animalLoot(spec),
                 ['data/' + spec.namespace + '/function/test.mcfunction']: animalTest(spec),
              }
            : {}),
         ['assets/' + spec.namespace + '/textures/entity/' + spec.path + '.png']: mesh.png,
      })
   );
}

/** Register a placeable block, its inventory model, native sounds and survival drop.
 * @param spec Validated registration, physics and display settings.
 * @param textures Six full cube PNGs or painted native cell fragments.
 * @param revision Published workshop revision used for the mod version.
 * @returns A ready-to-install mod archive with no third-party classes.
 */
export async function fabricObjectBlock(
   spec: FabricBlock,
   textures: Record<Side, Uint8Array> | BlockMesh,
   revision: number
) {
   const { namespace, path, sound } = spec;
   const id = namespace + ':' + path;
   const model = namespace + ':block/' + path;
   const assets = 'assets/' + namespace + '/';
   const data = 'data/' + namespace + '/';
   const shape = 'sections' in textures ? textures : undefined;
   const files: Record<string, Uint8Array> = {
      ...metadata(spec, revision),
      ...(await fabricClasses(spec, shape)),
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
   };
   if ('sections' in textures) {
      if (!spec.behavior) throw new Error('Missing column program');
      Object.assign(
         files,
         columnModels(textures, namespace, path, spec.behavior),
         textureColors(spec, textures.mesh, 'block')
      );
   } else {
      const faces = Object.fromEntries(sides.map((side) => [side, model + '_' + side]));
      files[assets + 'blockstates/' + path + '.json'] = json({ variants: { '': { model } } });
      files[assets + 'models/block/' + path + '.json'] = json({
         parent: 'minecraft:block/cube',
         textures: { ...faces, particle: faces.up },
      });
      files[assets + 'models/item/' + path + '.json'] = json({ parent: model });
      files[data + 'function/test.mcfunction'] = testFunction(id);
      for (const side of sides)
         files[assets + 'textures/block/' + path + '_' + side + '.png'] = textures[side];
      const colors = pixels(spec.behavior);
      if (colors.length) {
         const variants: Record<string, { model: string }> = { 'paint=0': { model } };
         for (let mask = 1; mask < 1 << colors.length; mask++) {
            const suffix = '_' + mask;
            const changes: Partial<Record<Side, string>> = {};
            for (const side of sides) {
               const edits = colors.filter((p, i) => p.face === side && mask & (1 << i));
               if (!edits.length) continue;
               const image = PNG.sync.read(Buffer.from(textures[side]));
               for (const p of edits)
                  image.data.writeUInt32BE(
                     parseInt(p.color.slice(1) + 'ff', 16),
                     4 * (p.v * 16 + p.u)
                  );
               changes[side] = model + '_' + side + suffix;
               files[assets + 'textures/block/' + path + '_' + side + suffix + '.png'] =
                  PNG.sync.write(image);
            }
            variants['paint=' + mask] = { model: model + suffix };
            files[assets + 'models/block/' + path + suffix + '.json'] = json({
               parent: model,
               textures: changes,
            });
         }
         files[assets + 'blockstates/' + path + '.json'] = json({ variants });
      }
   }
   const tool = sound === 'wood' ? 'axe' : sound === 'stone' ? 'pickaxe' : 'shovel';
   files['data/minecraft/tags/block/mineable/' + tool + '.json'] = json({
      replace: false,
      values: [id],
   });
   return Buffer.from(zipSync(files));
}
