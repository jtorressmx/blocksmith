import { directions, offsets, sturdy, type Neighbor } from './neighbors.ts';
import { companion } from './pairs.ts';
import type { State } from './state.ts';
import { tagged } from '../resources/tags.ts';

const garden = new Set([
   'grass',
   'short_grass',
   'tall_grass',
   'fern',
   'large_fern',
   'pink_petals',
   'wildflowers',
   'bush',
   'sweet_berry_bush',
]);
const soil = new Set([
   'dirt',
   'grass_block',
   'podzol',
   'coarse_dirt',
   'mycelium',
   'rooted_dirt',
   'moss_block',
   'mud',
   'muddy_mangrove_roots',
]);
const crops = new Set([
   'wheat',
   'carrots',
   'beetroots',
   'potatoes',
   'torchflower_crop',
   'pitcher_crop',
   'pumpkin_stem',
   'melon_stem',
]);
const thin = /(?:^|_)(?:rail|door|repeater|comparator|redstone_wire)$/;
const attached = /(?:^wall_torch|_wall_torch|^ladder|^tripwire_hook)$/;
const small = /(?:^lantern|^soul_lantern|(?:^|_)(?:torch|candle|pressure_plate))$/;

/**
 * Check structural requirements and version-specific planting surfaces without removing blocks.
 * @param state Resolved block and its installation's catalog entry.
 * @param near Lookup by relative east, height and south offsets.
 * @param ground Whether terrain outside the bottom of this plan could provide support.
 * @returns A correction in Spanish for the first known problem, or undefined.
 */
export function supportIssue(state: State, near: Neighbor, ground: boolean): string | undefined {
   const { id, fields } = state;
   const pair = companion(state);
   if (pair) {
      const other = near(...pair.delta);
      if (other?.id !== id || other.fields[pair.key] !== pair.part)
         return 'Completa la segunda parte del bloque.';
      for (const key of ['facing', 'open', 'hinge', 'powered', 'age'])
         if (fields[key] !== other.fields[key]) return 'Iguala las propiedades de las dos partes.';
      if (fields.half === 'upper' || fields.part === 'head') return;
   }
   if (fields.type === 'double' && fields.waterlogged === 'true')
      return 'Quita el agua de la losa doble.';
   if (
      id === 'spore_blossom' ||
      ((id === 'lantern' || id === 'soul_lantern') && fields.hanging === 'true')
   ) {
      const above = near(0, 1, 0);
      if (
         !sturdy(above, 'down', [7, 7, 9, 9]) &&
         !above?.id.endsWith('_leaves') &&
         !above?.id.endsWith('chain')
      )
         return 'Añade un soporte encima.';
      return;
   }
   if (attached.test(id)) {
      const side = directions.find((side) => side === fields.facing);
      if (!side) return;
      const [x, z] = offsets[side];
      if (!sturdy(near(-x, 0, -z), side)) return 'Revisa la orientación y la cara de apoyo.';
      return;
   }
   if (ground) return;
   if (id === 'scaffolding' && fields.distance === '7')
      return 'Acerca una columna de apoyo al andamio.';
   const below = near(0, -1, 0);
   if (id === 'snow') {
      if (below?.id === 'snow' && below.fields.layers === '8') return;
      if (
         tagged(
            below,
            'support_override_snow_layer',
            ['honey_block', 'soul_sand', 'mud'].includes(below?.id ?? '')
         )
      )
         return;
      if (
         tagged(
            below,
            'cannot_support_snow_layer',
            below?.id === 'ice' || below?.id === 'barrier'
         ) ||
         !sturdy(below, 'up')
      )
         return 'Coloca la nieve sobre una superficie completa o sobre ocho capas de nieve.';
   }
   if (thin.test(id) && !sturdy(below, 'up') && !(id === 'redstone_wire' && below?.id === 'hopper'))
      return 'Coloca debajo un bloque con la cara superior completa.';
   if (small.test(id) && !sturdy(below, 'up', [7, 7, 9, 9]) && !below?.id.match(/_(?:wall|fence)$/))
      return 'Añade un apoyo bajo el centro del bloque.';
   if (!below && (id === 'flower_pot' || id.startsWith('potted_') || id.endsWith('_carpet')))
      return 'Añade un bloque debajo.';
   if (tagged(state, 'crops', crops.has(id)) && below?.id !== 'farmland')
      return 'Planta el cultivo sobre tierra de cultivo.';
   if (id === 'nether_wart' && below?.id !== 'soul_sand') return 'Usa arena de almas como base.';
   if (
      id === 'cactus' &&
      below?.id !== 'cactus' &&
      !tagged(below, 'sand', below?.id.endsWith('sand'))
   )
      return 'Coloca el cactus sobre arena u otro cactus.';
   if (
      garden.has(id) ||
      tagged(state, 'small_flowers') ||
      tagged(state, 'tall_flowers') ||
      id.endsWith('_sapling')
   ) {
      if (
         below &&
         tagged(
            below,
            'supports_vegetation',
            below.id === 'farmland' || tagged(below, 'dirt', soil.has(below.id))
         )
      )
         return;
      if (
         id === 'wither_rose' &&
         below &&
         ['netherrack', 'soul_sand', 'soul_soil'].includes(below.id)
      )
         return;
      if (id === 'bamboo_sapling' && tagged(below, 'bamboo_plantable_on')) return;
      return 'Usa tierra o césped como base para la planta.';
   }
}
