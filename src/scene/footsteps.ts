import type { SoundEvent } from '../../shared/sounds.ts';

export type Footstep = (surface: number, level: number, water: boolean) => void;

const surfaces: [RegExp, string][] = [
   [/leaves|cherry_sapling/, 'grass'],
   [/^(cherry|bamboo)_/, 'wood'],
   [/^(crimson|warped)_(?!nylium|roots|fungus|wart)/, 'nether_wood'],
   [
      /(_planks|_log|_wood|_hyphae|_stem|bookshelf|chest|barrel|crafting_table|composter|beehive|bee_nest|scaffolding)|^(?:stripped_)?(?:oak|pale_oak|dark_oak|birch|spruce|jungle|acacia|mangrove)_/,
      'wood',
   ],
   [/snow/, 'snow'],
   [/^(?:red_)?sand$|^suspicious_sand$/, 'sand'],
   [/soul_sand/, 'soul_sand'],
   [/gravel|dirt|farmland|podzol|mycelium|^clay$/, 'gravel'],
   [/^mud$|^muddy_/, 'mud'],
   [/moss/, 'moss'],
   [/grass|hay_block|azalea|wart_block|melon|pumpkin/, 'grass'],
   [/wool|carpet|_bed$/, 'wool'],
   [/glass|ice$|^sea_lantern$/, 'glass'],
   [/copper/, 'copper'],
   [/^(iron|gold|netherite)_|^anvil|^chain$|^hopper$|^cauldron$/, 'metal'],
   [/deepslate/, 'deepslate'],
   [/amethyst/, 'amethyst_block'],
   [/^slime_block$/, 'slime_block'],
   [/^honey_block$/, 'honey_block'],
   [/^netherrack$/, 'netherrack'],
   [/^basalt|_basalt$/, 'basalt'],
];

/** Match common building materials to Java steps, using stone for other solid surfaces.
 * @param state Canonical block state with optional properties and namespace.
 * @returns A sound registry event, independent of the selected display language.
 */
export function stepEvent(state: string): SoundEvent {
   const id = state.split('[')[0].replace(/^minecraft:/, '');
   const material = surfaces.find(([pattern]) => pattern.test(id))?.[1] ?? 'stone';
   return `block.${material}.step`;
}
