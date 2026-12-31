import { PNG } from 'pngjs';

import type { BlockSpec } from '../../../shared/block-mod.ts';
import { type Side, sides } from '../../../shared/faces.ts';
import { bedrockPacks } from './bedrock-pack.ts';
import { json, testFunction } from './pack.ts';

export { bedrockEntity } from './bedrock-entity.ts';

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
   const { namespace, sound, hardness, light } = spec;
   const { identifier, assets, behavior, archive } = bedrockPacks('block', spec, version, revision);
   assets['pack_icon.png'] = textures.up;
   assets['blocks.json'] = json({
      format_version: '1.19.30',
      [identifier]: { sound: sound === 'moss' ? 'moss_block' : sound },
   });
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
   behavior['pack_icon.png'] = textures.up;
   behavior['blocks/' + namespace + '_block.json'] = json({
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
   });
   behavior[loot] = json({ pools: [{ rolls: 1, entries: [{ type: 'item', name: identifier }] }] });
   behavior['functions/' + namespace + '/test.mcfunction'] = testFunction(identifier);
   return archive();
}
