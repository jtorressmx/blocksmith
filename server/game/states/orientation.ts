import {
   directions,
   offsets,
   opposite,
   sturdy,
   type Direction,
   type Neighbor,
} from './neighbors.ts';
import type { State } from './state.ts';

const fronts =
   /(?:chest|_shelf|copper_golem_statue|^(?:barrel|furnace|blast_furnace|smoker|lectern|stonecutter|loom|chiseled_bookshelf|beehive|bee_nest|carved_pumpkin|jack_o_lantern|grindstone|vault))$/;
const openings = /_(?:door|fence_gate|wall_hanging_sign)$/;
const hardware = /(?:_button|^lever|^grindstone)$/;
const displays = /_(?:sign|banner|head|skull)$/;

/** Identify placements whose visible front can be inferred without changing their function.
 * @param state Parsed instruction, including user overrides.
 * @returns Whether to evaluate the surrounding room before resolving connections.
 */
export function directional({ id, fields, explicit }: State): boolean {
   if (fields.rotation && !explicit.rotation && displays.test(id)) return true;
   if (hardware.test(id) && !explicit.face) return true;
   return (
      !!fields.facing &&
      !explicit.facing &&
      (fronts.test(id) ||
         openings.test(id) ||
         hardware.test(id) ||
         id.endsWith('_trapdoor') ||
         (id.endsWith('_stairs') && fields.half === 'bottom'))
   );
}

/** Prefer a clear approach with a floor, a solid back and space beyond the first step.
 * @param near Relative lookup receiving east, height and south offsets.
 * @param side Candidate outward normal.
 * @returns Relative accessibility of this face.
 */
function access(near: Neighbor, side: Direction): number {
   const [x, z] = offsets[side];
   const front = near(x, 0, z);
   if (front && !front.id.endsWith('_carpet')) return -100;
   const back = near(-x, 0, -z);
   const wall = back && !fronts.test(back.id);
   let score = wall && sturdy(back, side) ? 8 : wall ? 2 : 0;
   if (near(x, 1, z)) score -= 10;
   if (sturdy(near(x, -1, z), 'up')) score += 4;
   if (!near(2 * x, 0, 2 * z)) score++;
   return score;
}

/** Choose one outward normal for both halves of an isolated chest pair.
 * @param state Chest instruction with no authored facing.
 * @param near Relative lookup receiving east, height and south offsets.
 * @returns Shared facing when the two cells can form a double chest.
 */
function paired(state: State, near: Neighbor): Direction | undefined {
   if (!state.fields.type || state.explicit.type === 'single') return;
   const adjacent = directions.filter((side) => {
      const [x, z] = offsets[side];
      const other = near(x, 0, z);
      return other?.id === state.id && other.explicit.type !== 'single';
   });
   if (adjacent.length !== 1) return;
   const side = adjacent[0];
   const [x, z] = offsets[side];
   const other = near(x, 0, z);
   if (!other) return;
   /** Query relative to the neighboring chest.
    * @param dx East offset.
    * @param dy Vertical offset.
    * @param dz South offset.
    * @returns The adjacent state or air.
    */
   const across: Neighbor = (dx, dy, dz) => near(x + dx, dy, z + dz);
   let best: Direction | undefined;
   let score = -Infinity;
   for (const face of directions) {
      if (face === side || face === opposite(side)) continue;
      if (other.explicit.facing && other.explicit.facing !== face) continue;
      const left = directions[(directions.indexOf(face) + 1) % 4] === side;
      if (state.explicit.type && state.explicit.type !== (left ? 'left' : 'right')) continue;
      if (other.explicit.type && other.explicit.type !== (left ? 'right' : 'left')) continue;
      const value = access(near, face) + access(across, face);
      if (value > score) {
         score = value;
         best = face;
      }
   }
   return best;
}

/** Align openings with their side posts and keep both door panels on the same axis.
 * @param state Door, gate or hanging sign with an unspecified front.
 * @param near Relative lookup receiving east, height and south offsets.
 * @returns Facing along the passage through the opening.
 */
function passage(state: State, near: Neighbor): State['fields'] {
   if (state.id.endsWith('_door')) {
      const other = near(0, state.fields.half === 'upper' ? -1 : 1, 0);
      if (other?.id === state.id && other.explicit.facing) return { facing: other.explicit.facing };
   }
   let best = -Infinity;
   let facing = state.fields.facing;
   for (const side of directions) {
      const [x, z] = offsets[side];
      let score = 0;
      for (const sign of [-1, 1]) {
         const post = near(-z * sign, 0, x * sign);
         if (post?.id === state.id || post?.id.match(/_(?:wall|fence)$/)) score += 4;
         else if (post) score += 2;
         if (near(x * sign, 0, z * sign)) score -= 2;
      }
      if (sturdy(near(x, -1, z), 'up')) score++;
      if (score > best || (score === best && side === state.fields.facing)) {
         best = score;
         facing = side;
      }
   }
   return { facing };
}

/** Follow a unique staircase gradient without forcing turns at landings or roof ridges.
 * @param state Bottom stair with no explicit facing.
 * @param near Relative lookup receiving east, height and south offsets.
 * @returns Uphill direction, or no override when several paths are plausible.
 */
function uphill(state: State, near: Neighbor): State['fields'] {
   let facing: Direction | undefined;
   for (const side of directions) {
      const [x, z] = offsets[side];
      for (const step of [-1, 1]) {
         const stair = near(x * step, step, z * step);
         if (stair?.id !== state.id || stair.fields.half !== 'bottom') continue;
         if (stair.explicit.facing && stair.explicit.facing !== side) continue;
         if (facing && facing !== side) return {};
         facing = side;
      }
   }
   return facing ? { facing } : {};
}

/** Infer visible fronts before evaluating hinges, double chests and wall connections.
 * @param state Placement with an unspecified horizontal front.
 * @param near Relative lookup receiving east, height and south offsets.
 * @returns Inferred facing, preserving installation defaults in ambiguous layouts.
 */
export function orientation(state: State, near: Neighbor): State['fields'] {
   if (state.id.endsWith('_stairs')) return uphill(state, near);
   if (openings.test(state.id)) return passage(state, near);
   const pair = state.id.endsWith('chest') && paired(state, near);
   if (pair) return { facing: pair };
   const rotating = !!state.fields.rotation;
   const initial = rotating
      ? directions[(2 + Number(state.fields.rotation) / 4) % 4]
      : state.fields.facing;
   let facing = initial;
   let best = -Infinity;
   const mounted = hardware.test(state.id);
   let wall: Direction | undefined;
   let support = -Infinity;
   for (const side of directions) {
      const score = access(near, side);
      if (score > best || (score === best && side === initial)) {
         best = score;
         facing = side;
      }
      if (!mounted || (state.explicit.facing && state.explicit.facing !== side)) continue;
      const [x, z] = offsets[side];
      if (score > support && sturdy(near(-x, 0, -z), side)) {
         support = score;
         wall = side;
      }
   }
   if (rotating)
      return { rotation: String((directions.findIndex((side) => side === facing) * 4 + 8) % 16) };
   if (mounted) {
      if (wall && (!state.explicit.face || state.explicit.face === 'wall'))
         return { face: 'wall', facing: wall };
      if (sturdy(near(0, -1, 0), 'up')) return { face: 'floor', facing };
      if (sturdy(near(0, 1, 0), 'down')) return { face: 'ceiling', facing };
   }
   return { facing };
}
