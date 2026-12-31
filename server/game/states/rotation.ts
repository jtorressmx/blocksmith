import { mounts } from '../models/fixtures.ts';
import { directions } from './neighbors.ts';
import { formatState, type State } from './state.ts';

/**
 * Rotate a Java block in a horizontal pattern, keeping inferred connections and paired halves implicit.
 * @param state Local block with both its authored properties and the installed version's defaults.
 * @param turns Clockwise quarter turns from zero to three.
 * @param exact Rotate all properties for an exact replacement mask, including default rail shapes.
 * @returns A placement instruction in project orientation for validation by the normal writer.
 */
export function rotateState(state: State, turns: number, exact: boolean): string {
   const { id, fields, explicit, entry } = state;
   const result: State['fields'] = {};

   /**
    * Rotate a cardinal name in a connection key, facing, rail shape or compound orientation.
    * @param part Single component, without underscores.
    * @returns The new horizontal direction or the unchanged component.
    */
   function turn(part: string): string {
      const index = directions.findIndex((side) => side === part);
      return index < 0 ? part : directions[(index + turns) % 4];
   }

   for (const [key, value] of Object.entries(fields)) {
      const fixed = exact || Object.hasOwn(explicit, key);
      if (!fixed) {
         if (!['axis', 'rotation', 'orientation', 'facing'].includes(key)) continue;
         if (
            key === 'facing' &&
            (mounts.test(id) || (id.endsWith('_door') && fields.half === 'upper'))
         )
            continue;
      }
      let next = value;
      if (key === 'rotation') next = String((Number(value) + 4 * turns) % 16);
      else if (key === 'axis' && turns % 2 && value !== 'y') next = value === 'x' ? 'z' : 'x';
      else if (key === 'facing' || key === 'orientation' || key === 'shape') {
         const parts = value.split('_').map(turn);
         next = parts.join('_');
         if (key === 'shape' && !entry.info.properties.shape.includes(next))
            next = parts.reverse().join('_');
      }
      if (fixed || next !== value) result[turn(key)] = next;
   }
   return formatState(entry.info.id, result);
}
