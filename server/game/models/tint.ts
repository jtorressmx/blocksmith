import type { State } from '../states/state.ts';

/**
 * Approximate plains-biome colors on texture layers that request a tint.
 * @param state Validated block including growth or power properties.
 * @returns Packed sRGB multiplier, absent for untinted sprites.
 */
export function tint(state: State): number | undefined {
   const { id, fields } = state;
   if (id === 'cherry_leaves' || id === 'pale_oak_leaves') return;
   if (id === 'spruce_leaves') return 0x619961;
   if (id === 'birch_leaves') return 0x80a755;
   if (id === 'mangrove_leaves') return 0x92c648;
   if (id === 'lily_pad') return 0x208030;
   if (id.endsWith('_leaves') || id === 'vine') return 0x77ab2f;
   if (['water', 'bubble_column', 'water_cauldron'].includes(id)) return 0x3f76e4;
   if (id.endsWith('melon_stem') || id.endsWith('pumpkin_stem')) {
      const age = Number(fields.age ?? 7);
      return ((age * 32) << 16) | ((255 - age * 8) << 8) | (age * 4);
   }
   if (id === 'redstone_wire') {
      const level = Number(fields.power ?? 0) / 15;
      const red = level ? level * 0.6 + 0.4 : 0.3;
      const green = Math.max(0, level * level * 0.7 - 0.5);
      const blue = Math.max(0, level * level * 0.6 - 0.7);
      return (
         (Math.round(red * 255) << 16) | (Math.round(green * 255) << 8) | Math.round(blue * 255)
      );
   }
   if (id.includes('grass') || id.includes('fern') || id === 'sugar_cane' || id === 'pink_petals')
      return 0x91bd59;
}
