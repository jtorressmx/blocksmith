import { normals } from '../models/faces.ts';
import { directions, offsets, sturdy, type Neighbor } from './neighbors.ts';
import { sides } from '../models/shapes.ts';
import type { State } from './state.ts';
import { tagged } from '../resources/tags.ts';

const trunk = /(?:_log|_wood|(?:crimson|warped)_(?:stem|hyphae))$/;

/**
 * Propagate support by one step, with free vertical travel up supported scaffold columns.
 * @param state Leaf or scaffolding block at this step.
 * @param near Lookup by relative east, height and south coordinates.
 * @returns Capped support distance and the dependent placement flags.
 */
export function distance(state: State, near: Neighbor): State['fields'] {
   let value = 7;
   if (state.id === 'scaffolding') {
      const below = near(0, -1, 0);
      const column = below?.id === state.id;
      if (column) value = Number(below.fields.distance);
      else if (sturdy(below, 'up')) value = 0;
      for (const side of directions) {
         const [dx, dz] = offsets[side];
         const neighbor = near(dx, 0, dz);
         if (neighbor?.id === state.id)
            value = Math.min(value, Number(neighbor.fields.distance) + 1);
      }
      const supported =
         state.explicit.distance === '0' || (!state.explicit.distance && value === 0);
      return { distance: String(value), bottom: String(!column && !supported) };
   }
   for (const side of sides) {
      const neighbor = near(...normals[side]);
      if (!neighbor) continue;
      if (neighbor.id.endsWith('_leaves') && neighbor.fields.distance)
         value = Math.min(value, Number(neighbor.fields.distance) + 1);
      else if (tagged(neighbor, 'logs', trunk.test(neighbor.id))) {
         value = 1;
         break;
      }
   }
   return { distance: String(value), persistent: 'true' };
}
