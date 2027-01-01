import type { SoundEvent } from '../../../shared/sounds.ts';

export type Footstep = (surface: number, level: number, water: boolean) => void;

const surfaces: [RegExp, string][] = [
   [/leaves|cherry_sapling/, 'grass'],
   [/^(cherry|bamboo)_/, 'wood'],
   [/^(crimson|warped)_(?!nylium|roots|fungus|wart)/, 'nether_wood'],
   [
      /(_planks|_log|_wood|_hyphae|_stem|bookshelf|chest|barrel|crafting_table|ladder|sign|composter|beehive|bee_nest|scaffolding)|^(?:stripped_)?(?:oak|pale_oak|dark_oak|birch|spruce|jungle|acacia|mangrove)_/,
      'wood',
   ],
   [/snow/, 'snow'],
   [/^(?:red_)?sand$|^suspicious_sand$/, 'sand'],
   [/soul_sand/, 'soul_sand'],
   [/gravel|dirt|farmland|podzol|mycelium|^clay$/, 'gravel'],
   [/^mud$|^muddy_/, 'mud'],
   [/moss/, 'moss'],
   [/grass|flower|vine|hay_block|azalea|wart_block|melon|pumpkin/, 'grass'],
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

/** Match steps and taps to the same Java material family.
 * @param state Canonical block state with optional properties and namespace.
 * @returns A material family, defaulting to stone for other solid surfaces.
 */
export function materialSound(state: string) {
   const id = state.split('[')[0].replace(/^minecraft:/, '');
   return surfaces.find(([pattern]) => pattern.test(id))?.[1] ?? 'stone';
}

/** Resolve the footstep of a real supporting surface.
 * @param state Canonical block state with optional properties and namespace.
 * @returns The material-specific Java step event.
 */
export function stepEvent(state: string): SoundEvent {
   return `block.${materialSound(state)}.step`;
}
