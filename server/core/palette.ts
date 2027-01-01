import { z } from 'zod';

import { minecraftVersion } from '../../shared/versions.ts';
import { emission } from '../game/models/light.ts';
import { resources } from '../game/resources/resources.ts';
import { parse } from '../game/states/state.ts';
import { swatch } from './inspection/swatch.ts';

export const family = z.enum([
   'masonry',
   'metal',
   'timber',
   'ceramic',
   'concrete',
   'glass',
   'water',
   'foliage',
   'textile',
   'lighting',
]);
type Family = z.infer<typeof family>;
export const roles = z
   .array(
      z.strictObject({
         role: z
            .string()
            .trim()
            .min(1)
            .max(64)
            .describe('Purpose in this build, e.g. truss, retaining wall or pool.'),
         family: family.describe(
            'Choose by physical use and reference material before choosing a color.'
         ),
         color: z
            .string()
            .regex(/^#[0-9a-fA-F]{6}$/)
            .optional()
            .describe('Target #RRGGBB from the reference. Omit for a range of tones.'),
      })
   )
   .min(1)
   .max(12);

const advice: Record<Family, string> = {
   masonry:
      'Use bonded courses, deep reveals or buttresses. Concentrate weathering at exposed edges and near grade.',
   metal: 'Carry loads through connected posts, braces and joints. Use bars for open lattice. Wax copper to retain its patina. Check the cost of solid metal.',
   timber:
      'Follow the grain along beams and posts. Keep ordinary wood away from heat. Check the species before assuming fire resistance.',
   ceramic:
      'Use tiles or terracotta for inlays and surfaces. Check the orientation of glazed patterns at corners.',
   concrete:
      'Break smooth planes with reveals, joints and setbacks. Reserve the strongest contrast for the focal volume.',
   glass: 'Use as glazing with an intentional frame. Check sightlines, reflections and daylight from inside.',
   water: 'Use water sources. Build a bottom and closed rim first. Inspect the shoreline and route around it. Flow is simulated only in the interactive viewer.',
   foliage:
      'Vary canopy height and density around paths and shade. Check leaf persistence on export.',
   textile:
      'Use soft finishes in occupied spaces, away from ignition sources. Inspect clearances above carpets.',
   lighting:
      'Integrate lights into the structure, reveal an activity or guide a turn. Check the mounting and test at midnight.',
};

/**
 * Group common building blocks and their shaped variants by architectural use.
 * @param id Installed block ID without its namespace or state.
 * @returns The same family for planning and review, or undefined outside the known groups.
 */
export function materialFamily(id: string): Family | undefined {
   if (id === 'water') return 'water';
   if (/^(?:glowstone|shroomlight|end_rod|(?:\w+_)?(?:lantern|froglight|torch))$/.test(id))
      return 'lighting';
   if (/(?:^|_)glass(?:_pane)?$/.test(id)) return 'glass';
   if (/(?:^|_)(?:leaves|moss_block|moss_carpet|vine)$/.test(id)) return 'foliage';
   const base = id.replace(/_(?:stairs|slab|wall)$/, '');
   if (base.endsWith('_concrete')) return 'concrete';
   if (base.endsWith('_wool') || base.endsWith('_carpet')) return 'textile';
   if (base.endsWith('terracotta')) return 'ceramic';
   if (
      /^(?:chain|netherite_block|gold_block|iron_(?:block|bars|chain|door|trapdoor)|(?:waxed_)?(?:(?:exposed|oxidized|weathered)_)?(?:(?:cut|chiseled)_)?copper(?:_block|_bars|_grate|_chain|_door|_trapdoor)?)$/.test(
         base
      )
   )
      return 'metal';
   if (
      /^(?:stripped_)?(?:\w+_(?:log|wood|planks|hyphae)|(?:crimson|warped)_stem|bamboo_(?:block|mosaic))$/.test(
         base
      ) ||
      /^(?:oak|birch|spruce|acacia|jungle|dark_oak|pale_oak|cherry|mangrove|poplar|bamboo|crimson|warped)(?:_(?:door|trapdoor|fence|fence_gate))?$/.test(
         base
      )
   )
      return 'timber';
   if (
      !/^(?:infested|packed_ice|snow|resin|chiseled_resin)_/.test(base) &&
      /(?:^|_)(?:stone|cobblestone|blackstone|sandstone|deepslate|granite|diorite|andesite|tuff|basalt|calcite|dripstone_block|prismarine|purpur_block|purpur_pillar|purpur|bricks?|deepslate_tiles?|quartz|quartz_block|quartz_pillar|obsidian|mud|cinnabar|sulfur)$/.test(
         base
      )
   )
      return 'masonry';
}

/**
 * Find smaller matching profiles and joints in this installation.
 * @param id Unqualified primary block ID.
 * @param ids All blocks provided by this Java release.
 * @returns Available related IDs for the same material.
 */
function details(id: string, ids: Set<string>) {
   const base = id.replace(/_(?:planks|block)$/, '').replace(/(brick|tile)s$/, '$1');
   const choices = [
      'stairs',
      'slab',
      'wall',
      'pane',
      'fence',
      'bars',
      'chain',
      'grate',
      'trapdoor',
   ].map((part) => base + '_' + part);
   if (base === 'iron') choices.push('chain');
   if (base.endsWith('copper') && !base.endsWith('cut_copper'))
      choices.push(base.replace(/copper$/, 'cut_copper'));
   if (id.endsWith('_log')) choices.push(id.replace(/log$/, 'wood'));
   if (id.endsWith('_stem')) choices.push(id.replace(/stem$/, 'hyphae'));
   if (id.endsWith('_wool')) choices.push(id.replace(/wool$/, 'carpet'));
   return choices.filter((candidate) => ids.has(candidate));
}

/**
 * Convert an sRGB swatch to channel values for within-family comparisons.
 * @param hex Six-digit color with a leading hash.
 * @returns Red, green and blue intensities on a 0–255 scale.
 */
function channels(hex: string) {
   const value = Number.parseInt(hex.slice(1), 16);
   return [value >> 16, (value >> 8) & 255, value & 255];
}

/**
 * Suggest installed materials by function first, then by a reference color or tonal range.
 * @param version Target edition and release key.
 * @param requests Architectural roles, their material families and optional sRGB targets.
 * @returns A short per-role selection with texture samples, matching details and usage guidance.
 */
export function planPalette(version: string, requests: z.infer<typeof roles>) {
   const assets = resources(version);
   const ids = new Set(assets.ids);
   const candidates = new Map<Family, string[]>();
   for (const id of ids) {
      const kind = materialFamily(id);
      if (
         !kind ||
         /_(?:wall|slab|stairs|pane|fence|gate|door|trapdoor|bars|chain|carpet|grate|wood|hyphae)$/.test(
            id
         ) ||
         ['chain', 'bamboo', 'reinforced_deepslate', 'redstone_torch'].includes(id) ||
         id.includes('wall_torch') ||
         ids.has('waxed_' + id)
      )
         continue;
      const group = candidates.get(kind) ?? [];
      group.push(id);
      candidates.set(kind, group);
   }
   const palette = requests.map(({ role, family, color }) => {
      const target = color && channels(color);
      const options = (candidates.get(family) ?? [])
         .map((id) => {
            const hex = swatch(version, id);
            const [r, g, b] = hex ? channels(hex) : [0, 0, 0];
            const rank = !hex
               ? Infinity
               : target
                 ? 2 * (r - target[0]) ** 2 + 4 * (g - target[1]) ** 2 + 3 * (b - target[2]) ** 2
                 : 0.2126 * r + 0.7152 * g + 0.0722 * b;
            return { id, hex, rank };
         })
         .sort((a, b) => a.rank - b.rank);
      const selected =
         target || options.length <= 4
            ? options.slice(0, 4)
            : [0, 1, 2, 3].map((i) => options[Math.round((i * (options.length - 1)) / 3)]);
      const blocks = selected.map(({ id, hex }) => ({
         id,
         hex,
         details: details(id, ids),
         light: family === 'lighting' ? emission(parse(assets, id)) : undefined,
      }));
      const lattice =
         family === 'metal'
            ? [
                 'iron_bars',
                 'iron_chain',
                 'chain',
                 'waxed_copper_grate',
                 'waxed_copper_bars',
              ].filter((id) => ids.has(id))
            : undefined;
      return { role, family, color, blocks, lattice, advice: advice[family] };
   });
   return {
      version,
      ...minecraftVersion(version),
      palette,
      next: 'Approximate texture colors before lighting. Compare a trial bay at eye level. Use review_project.materialChecks on the actual frame, surfaces or water volume.',
   };
}
