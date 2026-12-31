import type { CollisionBox, Point } from '../../../shared/types.ts';

type Offset = 'plant' | 'grass' | 'dripleaf' | 'spike' | 'bamboo';

const plants = new Set([
   'mangrove_propagule',
   'dandelion',
   'golden_dandelion',
   'torchflower',
   'poppy',
   'blue_orchid',
   'allium',
   'azure_bluet',
   'red_tulip',
   'orange_tulip',
   'white_tulip',
   'pink_tulip',
   'oxeye_daisy',
   'cornflower',
   'wither_rose',
   'lily_of_the_valley',
   'bamboo_sapling',
   'sunflower',
   'lilac',
   'rose_bush',
   'peony',
   'tall_grass',
   'large_fern',
   'pitcher_plant',
   'warped_roots',
   'nether_sprouts',
   'crimson_roots',
   'hanging_roots',
   'tall_seagrass',
]);
const centered: Point = [0, 0, 0];

/** Identify Java models that shift by position, excluding potted and fixed variants.
 * @param state Canonical block state from the build palette.
 * @returns The position rule or undefined for grid-aligned geometry.
 */
export function offsetType(state: string): Offset | undefined {
   const id = state.split('[')[0].replace(/^minecraft:/, '');
   if (plants.has(id)) return 'plant';
   if (['grass', 'short_grass', 'fern', 'short_dry_grass', 'tall_dry_grass'].includes(id))
      return 'grass';
   if (id === 'small_dripleaf') return 'dripleaf';
   if (id === 'pointed_dripstone' || id === 'sulfur_spike') return 'spike';
   if (id === 'bamboo') return 'bamboo';
}

/** Sample Java's column seed, retaining the low 28 bits used for model displacement.
 * @param type Palette displacement rule, absent for fixed geometry.
 * @param x East coordinate of the owning voxel.
 * @param z South coordinate of the owning voxel.
 * @returns Block-relative translation shared by all parts in this column. Treat as immutable.
 */
export function blockOffset(type: Offset | undefined, x: number, z: number): Point {
   if (!type) return centered;
   const seed = Math.imul(x, 3129871) ^ Math.imul(z, 116129781);
   const bits = (Math.imul(Math.imul(seed, seed), 42317861) + Math.imul(seed, 11)) >>> 16;
   const limit = type === 'spike' ? 0.125 : 0.25;
   const drop = type === 'grass' ? 0.2 : type === 'dripleaf' ? 0.1 : 0;
   const dx = (bits & 15) / 30 - 0.25;
   const dz = ((bits >>> 8) & 15) / 30 - 0.25;
   return [
      Math.max(-limit, Math.min(limit, dx)),
      drop ? (((bits >>> 4) & 15) / 15 - 1) * drop : 0,
      Math.max(-limit, Math.min(limit, dz)),
   ];
}

/** Recenter solid stems whose registry bounds were sampled at the origin.
 * @param type Palette displacement rule.
 * @param boxes Registry collision prisms in block units.
 * @returns Unshifted local prisms ready for placement at any column.
 */
export function localBoxes(type: Offset | undefined, boxes: CollisionBox[]): CollisionBox[] {
   if (type !== 'bamboo' && type !== 'spike') return boxes;
   const result: CollisionBox[] = [];
   for (const [x, y, z, u, v, w] of boxes) {
      const dx = (1 - x - u) / 2;
      const dz = (1 - z - w) / 2;
      result.push([x + dx, y, z + dz, u + dx, v, w + dz]);
   }
   return result;
}
