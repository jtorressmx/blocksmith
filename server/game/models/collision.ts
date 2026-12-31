import { z } from 'zod';

import type { CollisionBox } from '../../../shared/types.ts';
import { nativeState } from '../resources/bedrock.ts';
import { dataFile } from '../resources/registry.ts';
import type { Resources } from '../resources/resources.ts';
import { shape } from './shapes.ts';
import { special } from './special.ts';
import type { State } from '../states/state.ts';
import { position } from './transform.ts';
import { variants } from './variants.ts';

const coordinate = z.number();
const box = z.tuple([coordinate, coordinate, coordinate, coordinate, coordinate, coordinate]);
const table = z.object({
   blocks: z.record(z.string(), z.union([z.int(), z.array(z.int())])),
   shapes: z.record(z.string(), z.array(box)),
});
const tables = new WeakMap<Resources, z.infer<typeof table> | null>();

/**
 * Look up collisions by native permutation offset or by Java's mixed-radix state index.
 * @param state Validated block with domains in the order provided by the registry.
 * @returns Exact collision bounds, or undefined for unknown or incompatible dictionaries.
 */
function registered(state: State): CollisionBox[] | undefined {
   const { assets, info } = state.entry;
   let data = tables.get(assets);
   if (data === undefined) {
      const source = dataFile(assets.version, 'blockCollisionShapes');
      data = table.safeParse(source).data ?? null;
      tables.set(assets, data);
   }
   if (!data) return;
   if (assets.bedrock) {
      const { name, offset } = nativeState(assets.bedrock, state.canonical);
      const group = data.blocks[name];
      return data.shapes[typeof group === 'number' ? group : group?.[offset]];
   }
   const ids = data.blocks[state.id];
   if (typeof ids === 'number') return data.shapes[ids];
   if (!Array.isArray(ids)) return;
   let index = 0;
   let stride = 1;
   for (const [property, values] of Object.entries(info.properties)) {
      const digit = values.indexOf(state.fields[property]);
      if (digit < 0) return;
      index += digit * stride;
      stride *= values.length;
   }
   if (stride === ids.length) return data.shapes[ids[index]];
}

/**
 * Approximate connected posts and their arms for versions without a collision table.
 * @param state Wall, fence, bars or pane with its resolved connections.
 * @returns Separate vertical prisms in block coordinates.
 */
function posts(state: State): CollisionBox[] {
   const { id, fields } = state;
   const wall = id.endsWith('_wall');
   const fence = id.endsWith('_fence');
   const height = wall || fence ? 1.5 : 1;
   const min = (wall ? 5 : fence ? 6 : 7) / 16;
   const max = 1 - min;
   const boxes: CollisionBox[] = [];
   const center = wall ? 0.25 : min;
   if (!wall || fields.up !== 'false')
      boxes.push([center, 0, center, 1 - center, height, 1 - center]);
   for (const side of ['north', 'south', 'west', 'east']) {
      if (!['true', 'low', 'tall'].includes(fields[side])) continue;
      if (side === 'north') boxes.push([min, 0, 0, max, height, max]);
      if (side === 'south') boxes.push([min, 0, min, max, height, 1]);
      if (side === 'west') boxes.push([0, 0, min, max, height, max]);
      if (side === 'east') boxes.push([min, 0, min, 1, height, max]);
   }
   return boxes;
}

/**
 * Resolve gameplay bounds independently of visible faces, using solid model elements
 * and conventional passability when an installation has no matching physical data.
 * @param state Effective block properties for the selected installation.
 * @returns Local collision boxes, empty for passable blocks and shared by convention.
 */
export function collision(state: State): CollisionBox[] {
   if (state.id.startsWith('workshop:')) return [[0, 0, 0, 1, 1, 1]];
   if (state.entry.assets.bedrock && /(?:_wall|_fence|_bars|_pane)$/.test(state.id))
      return posts(state);
   const exact = registered(state);
   if (exact) return exact;
   const { id, fields } = state;
   if (/(?:_wall|_fence|_bars|_pane)$/.test(id)) return posts(state);
   if (id.endsWith('copper_golem_statue')) return [[3 / 16, 0, 3 / 16, 13 / 16, 14 / 16, 13 / 16]];
   if (id.endsWith('campfire')) return [[0, 0, 0, 1, 7 / 16, 1]];
   if (id.endsWith('_fence_gate')) {
      if (fields.open === 'true') return [];
      return fields.facing === 'east' || fields.facing === 'west'
         ? [[0.375, 0, 0, 0.625, 1.5, 1]]
         : [[0, 0, 0.375, 1, 1.5, 0.625]];
   }
   if (id === 'barrier' || id.endsWith('_mushroom_block') || id === 'mushroom_stem')
      return [[0, 0, 0, 1, 1, 1]];
   if (id === 'ladder') {
      if (fields.facing === 'east') return [[0, 0, 0, 3 / 16, 1, 1]];
      if (fields.facing === 'west') return [[13 / 16, 0, 0, 1, 1, 1]];
      if (fields.facing === 'south') return [[0, 0, 0, 1, 1, 3 / 16]];
      return [[0, 0, 13 / 16, 1, 1, 1]];
   }
   if (id.endsWith('_wall_hanging_sign'))
      return fields.facing === 'east' || fields.facing === 'west'
         ? [[0.375, 0.875, 0, 0.625, 1, 1]]
         : [[0, 0.875, 0.375, 1, 1, 0.625]];
   if (id === 'chain' || id.endsWith('_chain') || id.endsWith('_rod')) {
      const min = id.endsWith('chain') ? 6.5 / 16 : 6 / 16;
      const max = 1 - min;
      if (fields.axis === 'x' || fields.facing === 'east' || fields.facing === 'west')
         return [[0, min, min, 1, max, max]];
      if (fields.axis === 'z' || fields.facing === 'south' || fields.facing === 'north')
         return [[min, min, 0, max, max, 1]];
      return [[min, 0, min, max, 1, max]];
   }
   if (id.startsWith('potted_') || id === 'flower_pot')
      return [[5 / 16, 0, 5 / 16, 11 / 16, 6 / 16, 11 / 16]];
   if (id === 'lily_pad') return [[1 / 16, 0, 1 / 16, 15 / 16, 1.5 / 16, 15 / 16]];
   if (id === 'cactus' || id === 'honey_block')
      return [[1 / 16, 0, 1 / 16, 15 / 16, 15 / 16, 15 / 16]];
   if (id === 'soul_sand' || id === 'mud') return [[0, 0, 0, 1, 0.875, 1]];
   if (id === 'comparator' || id === 'repeater') return [[0, 0, 0, 1, 0.125, 1]];
   if (id === 'snow') {
      const height = (Number(fields.layers) - 1) / 8;
      return height > 0 ? [[0, 0, 0, 1, height, 1]] : [];
   }
   if (
      /(?:^|_)(?:torch|sign|banner|button|pressure_plate|rail|portal|fire)$/.test(id) ||
      [
         'water',
         'lava',
         'bubble_column',
         'powder_snow',
         'lever',
         'end_gateway',
         'tripwire_hook',
      ].includes(id)
   )
      return [];
   const boxes: CollisionBox[] = [];
   for (const part of variants(state)) {
      const model = shape(state.entry.assets, part.model);
      const { elements } = model.elements.length ? model : special(state, model);
      for (const element of elements) {
         if (element.rotation && element.rotation.angle % 90 !== 0) continue;
         const [x, y, z] = position(element.from, element, part);
         const [u, v, w] = position(element.to, element, part);
         if (x === u || y === v || z === w) continue;
         boxes.push([
            Math.min(x, u),
            Math.min(y, v),
            Math.min(z, w),
            Math.max(x, u),
            Math.max(y, v),
            Math.max(z, w),
         ]);
      }
   }
   return boxes;
}
