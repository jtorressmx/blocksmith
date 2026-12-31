import { createHash } from 'node:crypto';

import { zipSync } from 'fflate';
import { PNG } from 'pngjs';

import type { BlockSpec } from '../../../shared/block-mod.ts';
import { type Side, sides } from '../../../shared/faces.ts';
import { UserError } from '../../core/limits.ts';

/** Check the native releases with a known full-block texture orientation.
 * @param version Unqualified Bedrock catalog release.
 * @returns Whether this adapter can target that exact engine version.
 */
export function supportsBedrock(version: string): boolean {
   return ['1.21.80', '1.26.30', '1.26.70'].includes(version);
}

/** Derive a stable UUIDv8 for one pack or module across publication revisions.
 * @param identifier Namespaced block identifier.
 * @param role Unique pack or module role within the add-on.
 * @returns A distinct UUID for manifest references and upgrades.
 */
function packId(identifier: string, role: string): string {
   const bytes = createHash('sha256')
      .update('blocksmith/' + identifier + '/' + role)
      .digest();
   bytes[6] = (bytes[6] & 15) | 128;
   bytes[8] = (bytes[8] & 63) | 128;
   const hex = bytes.toString('hex', 0, 16);
   return [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20),
   ].join('-');
}

/** Compensate for the pre-1.26 full cube's inverted bottom texture.
 * @param bytes Workshop PNG using Java face orientation.
 * @returns The same texels rotated by half a turn.
 */
function legacyBottom(bytes: Uint8Array): Buffer {
   const image = PNG.sync.read(Buffer.from(bytes));
   const pixels = new Uint32Array(image.data.buffer, image.data.byteOffset, image.data.length / 4);
   pixels.reverse();
   return PNG.sync.write(image);
}

/** Encode a pack descriptor without a byte order mark.
 * @param document JSON-compatible pack data.
 * @returns UTF-8 bytes for the archive entry.
 */
function json(document: object): Buffer {
   return Buffer.from(JSON.stringify(document));
}

/** Package a static full block and a manual demonstration function as two linked Bedrock packs.
 * @param spec Validated portable block settings.
 * @param textures Opaque native-resolution PNGs indexed by outward face.
 * @param version Unqualified supported catalog release.
 * @param revision Published model revision used to update both packs together.
 * @returns A .mcaddon containing the resource and behavior .mcpack archives.
 */
export function bedrockAddon(
   spec: BlockSpec,
   textures: Record<Side, Uint8Array>,
   version: string,
   revision: number
): Buffer {
   if (!supportsBedrock(version))
      throw new UserError('Selecciona una versión de Bedrock compatible con los complementos.');
   const { namespace, path, name, sound, hardness, light } = spec;
   const identifier = namespace + ':' + path;
   const packVersion = [1, Math.floor(revision / 65536), revision % 65536];

   /** Build a manifest with the behavior pack depending on the matching resource pack.
    * @param type Bedrock module kind.
    * @returns Serialized root manifest.
    */
   function manifest(type: 'data' | 'resources'): Buffer {
      return json({
         format_version: 2,
         header: {
            name: name + (type === 'data' ? ' · BP' : ' · RP'),
            description: identifier,
            uuid: packId(identifier, type),
            version: packVersion,
            min_engine_version: version.split('.').map(Number),
         },
         modules: [{ type, uuid: packId(identifier, type + '/module'), version: packVersion }],
         dependencies:
            type === 'data'
               ? [{ uuid: packId(identifier, 'resources'), version: packVersion }]
               : undefined,
      });
   }

   const languages = ['en_US', 'es_ES', 'es_MX'];
   const assets: Record<string, Uint8Array> = {
      'manifest.json': manifest('resources'),
      'pack_icon.png': textures.up,
      'blocks.json': json({
         format_version: '1.19.30',
         [identifier]: { sound: sound === 'moss' ? 'moss_block' : sound },
      }),
      'texts/languages.json': json(languages),
   };
   for (const language of languages)
      assets['texts/' + language + '.lang'] = Buffer.from(
         'tile.' + identifier + '.name=' + name + '\n'
      );
   const materials: Partial<Record<Side, { texture: string }>> = {};
   const atlas: Record<string, { textures: string }> = {};
   for (const side of sides) {
      const texture = namespace + '_' + side;
      const file = 'textures/blocks/' + texture;
      materials[side] = { texture };
      atlas[texture] = { textures: file };
      assets[file + '.png'] =
         version === '1.21.80' && side === 'down' ? legacyBottom(textures.down) : textures[side];
   }
   assets['textures/terrain_texture.json'] = json({
      resource_pack_name: namespace,
      texture_name: 'atlas.terrain',
      padding: 8,
      num_mip_levels: 4,
      texture_data: atlas,
   });

   const geometry = 'minecraft:geometry.full_block';
   const loot = 'loot_tables/blocks/' + namespace + '_block.json';
   const behavior = zipSync({
      'manifest.json': manifest('data'),
      'pack_icon.png': textures.up,
      ['blocks/' + namespace + '_block.json']: json({
         format_version: version,
         'minecraft:block': {
            description: { identifier, menu_category: { category: 'construction' } },
            components: {
               'minecraft:geometry': geometry,
               'minecraft:material_instances': materials,
               'minecraft:item_visual': { geometry, material_instances: materials },
               'minecraft:destructible_by_mining': { seconds_to_destroy: hardness },
               'minecraft:light_emission': light,
               'minecraft:loot': loot,
            },
         },
      }),
      [loot]: json({ pools: [{ rolls: 1, entries: [{ type: 'item', name: identifier }] }] }),
      ['functions/' + namespace + '/test.mcfunction']: Buffer.from(
         'fill ~-2 ~-1 ~ ~2 ~-1 ~10 ' + identifier + '\nsetblock ~ ~ ~12 ' + identifier + ' keep\n'
      ),
   });
   return Buffer.from(
      zipSync(
         {
            [namespace + '_RP.mcpack']: zipSync(assets),
            [namespace + '_BP.mcpack']: behavior,
         },
         { level: 0 }
      )
   );
}
