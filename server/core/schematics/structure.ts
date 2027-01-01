import type { Build } from '../../../shared/types.ts';
import { maxStructureBytes } from '../../../shared/versions.ts';
import {
   bedrock,
   type BedrockCatalog,
   nativeState,
   type Permutation,
} from '../../game/resources/bedrock.ts';
import { normalize } from '../../game/states/state.ts';
import { bounds } from '../geometry.ts';
import { UserError, volume } from '../limits.ts';
import { requireNative } from '../editing/workshop.ts';
import { type Compound, nbt } from './nbt.ts';

export const dyes = [
   'white',
   'orange',
   'magenta',
   'light_blue',
   'yellow',
   'lime',
   'pink',
   'gray',
   'light_gray',
   'cyan',
   'purple',
   'blue',
   'brown',
   'green',
   'red',
   'black',
];

/** Require a Bedrock release for the structure format.
 * @param version Requested game registry.
 * @returns Validated catalog, rejecting Java and unsupported targets.
 */
export function structureCatalog(version: string): BedrockCatalog {
   const target = bedrock(version);
   if (!target) throw new UserError('Elige una versión de Bedrock para usar .mcstructure.');
   return target;
}

/** Translate a permutation into Bedrock's typed NBT palette entry.
 * @param entry Native ID, state tags and compatibility version.
 * @returns Namespaced block with byte booleans and integer or string attributes.
 */
export function paletteTag(entry: Permutation): Compound {
   const states: Compound = {};
   for (const [key, tag] of Object.entries(entry.states))
      states[key] = tag.type === 'byte' ? Boolean(tag.value) : tag.value;
   return { name: 'minecraft:' + entry.name, states, version: entry.version };
}

/** Preserve material variants stored outside Bedrock's palette.
 * @param catalog Target block registry.
 * @param state Shared palette key.
 * @param name Native bare block ID.
 * @returns Per-position block entity fields for beds, banners and planted pots.
 */
function decoration(catalog: BedrockCatalog, state: string, name: string): Compound | undefined {
   const id = state.slice(10).split('[')[0];
   if (name === 'bed') return { id: 'Bed', color: new Int8Array([dyes.indexOf(id.slice(0, -4))]) };
   if (name === 'standing_banner' || name === 'wall_banner')
      return { id: 'Banner', Base: 15 - dyes.indexOf(id.replace(/_(wall_)?banner$/, '')) };
   if (id.startsWith('potted_')) {
      const plant = id.slice(7).replace(/azalea_bush$/, 'azalea');
      const item = nativeState(catalog, normalize(catalog.installation.id, plant));
      return { id: 'FlowerPot', PlantBlock: paletteTag(item) };
   }
}

/** Resolve a project state for either native Bedrock file format.
 * @param catalog Exact release registry.
 * @param state Resolved Blocksmith state.
 * @returns The primary permutation, liquid layer flag and optional decoration.
 */
export function bedrockMaterial(catalog: BedrockCatalog, state: string) {
   const entry = nativeState(catalog, state);
   const wet =
      state.includes('waterlogged=true') || /^(kelp|seagrass|tall_seagrass)$/.test(entry.name);
   return { entry, wet, data: decoration(catalog, state, entry.name) };
}

/** Encode a format 1 structure for every supported Bedrock release.
 * @param build Saved geometry or cropped zone with an edition-qualified project key.
 * @returns Uncompressed little-endian NBT with Z-fastest primary and liquid layers.
 */
export function structure(build: Build): Buffer {
   const figures = requireNative(build);
   if (!figures.every((figure) => 'yaw' in figure))
      throw new UserError('Los marcos de entidad solo se exportan a Java.');
   const catalog = structureCatalog(build.version);
   if (!build.blocks.length) throw new UserError('Añade bloques antes de exportar.');
   const { min, size } = bounds(build.blocks);
   const length = volume(size);
   const tooLarge = 'La estructura supera los 64 MiB. Exporta una zona más pequeña.';
   if (length * 8 >= maxStructureBytes) throw new UserError(tooLarge);
   const primary = new Int32Array(length);
   const secondary = new Int32Array(length).fill(-1);
   const palette: Compound[] = [
      { name: 'minecraft:air', states: {}, version: catalog.installation.blockVersion },
   ];
   const positions: Compound = {};
   const materials = build.palette.map((state) => {
      const { entry, wet, data } = bedrockMaterial(catalog, state);
      const index = palette.push({ ...paletteTag(entry), BlocksmithState: state }) - 1;
      return { index, wet, data };
   });
   const water = materials.some(({ wet }) => wet)
      ? palette.push(paletteTag(nativeState(catalog, 'minecraft:water[level=0]'))) - 1
      : -1;
   for (const [x, y, z, i] of build.blocks) {
      const cell = ((x - min[0]) * size[1] + y - min[1]) * size[2] + z - min[2];
      const material = materials[i];
      primary[cell] = material.index;
      if (material.wet) secondary[cell] = water;
      if (material.data)
         positions[cell] = { block_entity_data: { ...material.data, isMovable: true, x, y, z } };
   }
   const bytes = nbt(
      {
         format_version: 1,
         size: new Int32Array(size),
         structure_world_origin: new Int32Array(min),
         BlocksmithOriginY: build.layers?.seaLevel ?? 0,
         structure: {
            block_indices: [primary, secondary],
            entities: figures.map(({ id, position, yaw }) => ({
               identifier: 'minecraft:' + (id === 'villager' ? 'villager_v2' : id),
               Pos: new Float32Array(position),
               Rotation: new Float32Array([yaw, 0]),
            })),
            palette: { default: { block_palette: palette, block_position_data: positions } },
         },
      },
      true
   );
   if (bytes.length > maxStructureBytes) throw new UserError(tooLarge);
   return bytes;
}
