import {
   directions,
   offsets,
   opposite,
   sturdy,
   type Direction,
   type Neighbor,
} from './neighbors.ts';
import type { State } from './state.ts';
import { tagged } from '../resources/tags.ts';

const excluded = new Set(['barrier', 'carved_pumpkin', 'jack_o_lantern', 'melon', 'pumpkin']);
const strips: Record<Direction, [number, number, number, number]> = {
   north: [7, 0, 9, 9],
   east: [7, 7, 16, 9],
   south: [7, 7, 9, 16],
   west: [0, 7, 9, 9],
};

/**
 * Find the shape of a stair by looking ahead for an outer corner, then behind for an inner one.
 * @param state Stair whose upper step points along its facing.
 * @param near Lookup by relative east, height and south offsets.
 * @returns The Java shape including the side of the turn.
 */
export function stairShape(state: State, near: Neighbor): string {
   const { facing, half } = state.fields;
   const forward = directions.find((side) => side === facing);
   if (!forward) return 'straight';
   for (const side of [forward, opposite(forward)]) {
      const [x, z] = offsets[side];
      const step = near(x, 0, z);
      if (!step?.id.endsWith('_stairs') || step.fields.half !== half) continue;
      const turn = directions.find((candidate) => candidate === step.fields.facing);
      if (!turn || turn === forward || turn === opposite(forward)) continue;
      const outer = side === forward;
      const [dx, dz] = offsets[outer ? opposite(turn) : turn];
      const guard = near(dx, 0, dz);
      if (
         guard?.id.endsWith('_stairs') &&
         guard.fields.facing === facing &&
         guard.fields.half === half
      )
         continue;
      const left = directions[(directions.indexOf(forward) + 3) % 4];
      return (outer ? 'outer_' : 'inner_') + (turn === left ? 'left' : 'right');
   }
   return 'straight';
}

/**
 * Check whether this side meets a gate's end post.
 * @param facing Horizontal orientation of the gate.
 * @param side Direction of the connection.
 * @returns Whether the two axes are perpendicular.
 */
function across(facing: string, side: Direction): boolean {
   return facing !== side && facing !== opposite(side);
}

/**
 * Check the shared boundary between two blocks.
 * @param state Originating fence, wall, pane or bars.
 * @param other Adjacent block, absent for air.
 * @param side Direction from the originating block.
 * @returns Whether to extend an arm toward the adjacent cell.
 */
function connects(state: State, other: State | undefined, side: Direction): boolean {
   if (!other) return false;
   const { id } = other;
   const fence = state.id.endsWith('_fence');
   if (id.endsWith('_fence_gate'))
      return (fence || state.id.endsWith('_wall')) && across(other.fields.facing, side);
   if (id.endsWith('_fence'))
      return (
         fence &&
         tagged(state, 'wooden_fences', state.id !== 'nether_brick_fence') ===
            tagged(other, 'wooden_fences', id !== 'nether_brick_fence')
      );
   if (/(?:_wall|_pane|_bars)$/.test(id)) return !fence;
   if (excluded.has(id) || id.endsWith('_leaves') || id.endsWith('shulker_box')) return false;
   return sturdy(other, opposite(side));
}

/**
 * Determine whether a wall needs its central pillar after the side heights are known.
 * @param fields Effective side properties including authored overrides.
 * @param above Resolved block immediately overhead, absent for air.
 * @returns Whether the wall should have a post.
 */
function post(fields: State['fields'], above?: State): boolean {
   if (above?.id.endsWith('_wall') && above.fields.up === 'true') return true;
   const { north, east, south, west } = fields;
   const [n, e, s, w] = [north, east, south, west].map(
      (value) => value !== 'none' && value !== 'false'
   );
   if ((!n && !e && !s && !w) || n !== s || e !== w) return true;
   if ((north === 'tall' && south === 'tall') || (east === 'tall' && west === 'tall')) return false;
   return (
      !!above &&
      (tagged(
         above,
         'wall_post_override',
         /(?:^|_)(?:torch|pressure_plate|banner|sign|tripwire)$/.test(above.id)
      ) ||
         sturdy(above, 'down', [7, 7, 9, 9]))
   );
}

/**
 * Compute gate height and fence, pane and wall connections using resolved blocks above.
 * @param state Current block with authored properties.
 * @param near Lookup by relative east, height and south offsets.
 * @returns Neighbor-dependent fields supported by this family of blocks.
 */
export function joins(state: State, near: Neighbor): State['fields'] {
   if (state.id.endsWith('_fence_gate')) {
      const embedded = directions.some((side) => {
         const [x, z] = offsets[side];
         return across(state.fields.facing, side) && near(x, 0, z)?.id.endsWith('_wall');
      });
      return { in_wall: String(embedded) };
   }
   const wall = state.id.endsWith('_wall');
   const above = wall ? near(0, 1, 0) : undefined;
   const fields: State['fields'] = {};
   for (const side of directions) {
      const [x, z] = offsets[side];
      const linked = connects(state, near(x, 0, z), side);
      fields[side] =
         !wall || !state.entry.info.properties[side]?.includes('low')
            ? String(linked)
            : !linked
              ? 'none'
              : sturdy(above, 'down', strips[side])
                ? 'tall'
                : 'low';
   }
   if (wall) fields.up = String(post({ ...fields, ...state.explicit }, above));
   return fields;
}
