import type { Point } from '../../../shared/types.ts';
import { directions, offsets } from './neighbors.ts';
import { formatState, type State } from './state.ts';

/**
 * Find the companion position and matching placement for a two-cell item.
 * @param state Authored half, or a single-cell block.
 * @returns Relative coordinates, property name and counterpart instruction when applicable.
 */
export function companion(state: State) {
   const { fields, entry, explicit, id } = state;
   const delta: Point = [0, 0, 0];
   let key: 'half' | 'part';
   let part: string;
   if (entry.info.properties.half?.includes('upper')) {
      if (id === 'pitcher_crop' && Number(fields.age) < 3) return;
      key = 'half';
      const lower = fields.half === 'lower';
      delta[1] = lower ? 1 : -1;
      part = lower ? 'upper' : 'lower';
   } else if (id.endsWith('_bed')) {
      const facing = directions.find((side) => side === fields.facing);
      if (!facing) return;
      const [x, z] = offsets[facing];
      key = 'part';
      const foot = fields.part === 'foot';
      delta[0] = foot ? x : -x;
      delta[2] = foot ? z : -z;
      part = foot ? 'head' : 'foot';
   } else return;
   const input = formatState(entry.info.id, { ...explicit, [key]: part });
   return { delta, input, key, part, automatic: !explicit[key] };
}
