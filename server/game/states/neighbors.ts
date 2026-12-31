import { collision } from '../models/collision.ts';
import type { Side } from '../models/shapes.ts';
import type { State } from './state.ts';

export type Neighbor = (dx: number, dy: number, dz: number) => State | undefined;
export const directions = ['north', 'east', 'south', 'west'] as const;
export type Direction = (typeof directions)[number];
export const offsets: Record<Direction, [number, number]> = {
   north: [0, -1],
   east: [1, 0],
   south: [0, 1],
   west: [-1, 0],
};
const supports = new WeakMap<State, Map<string, boolean>>();

/**
 * Reverse one horizontal step.
 * @param side Direction from the origin.
 * @returns Face pointing back towards the origin.
 */
export function opposite(side: Direction): Direction {
   return directions[(directions.indexOf(side) + 2) % 4];
}

/**
 * Test a rectangle against the union of block collision faces at sixteenth-block resolution.
 * @param state Neighboring state, absent for air.
 * @param face Side of the neighbor facing the requesting block.
 * @param area Inclusive lower and exclusive upper bounds in model units, defaulting to the full face.
 * @returns Whether all pixels in the requested patch have support.
 */
export function sturdy(
   state: State | undefined,
   face: Side,
   area: [number, number, number, number] = [0, 0, 16, 16]
): boolean {
   if (!state) return false;
   const known = supports.get(state) ?? new Map<string, boolean>();
   const key = face + area.join(',');
   const cached = known.get(key);
   if (cached !== undefined) return cached;
   const axis = face === 'east' || face === 'west' ? 0 : face === 'up' || face === 'down' ? 1 : 2;
   const u = axis === 0 ? 2 : 0;
   const v = axis === 1 ? 2 : 1;
   const positive = face === 'east' || face === 'up' || face === 'south';
   const boxes = collision(state).filter((box) =>
      positive ? box[axis + 3] === 1 : box[axis] === 0
   );
   const [left, top, right, bottom] = area;
   let full = true;
   for (let y = top; full && y < bottom; y++) {
      for (let x = left; x < right; x++) {
         if (
            !boxes.some(
               (box) =>
                  box[u] * 16 <= x &&
                  box[u + 3] * 16 >= x + 1 &&
                  box[v] * 16 <= y &&
                  box[v + 3] * 16 >= y + 1
            )
         ) {
            full = false;
            break;
         }
      }
   }
   known.set(key, full);
   supports.set(state, known);
   return full;
}
