import {
   directions,
   offsets,
   opposite,
   sturdy,
   type Direction,
   type Neighbor,
} from './neighbors.ts';
import type { State } from './state.ts';

const sources = new Set([
   'calibrated_sculk_sensor',
   'comparator',
   'daylight_detector',
   'detector_rail',
   'jukebox',
   'lectern',
   'lever',
   'redstone_block',
   'redstone_torch',
   'redstone_wall_torch',
   'redstone_wire',
   'sculk_sensor',
   'target',
   'trapped_chest',
   'tripwire_hook',
]);
const insulators = new Set([
   'glowstone',
   'observer',
   'piston',
   'redstone_block',
   'sea_lantern',
   'sticky_piston',
]);

/**
 * Test whether a block interrupts a diagonal dust connection.
 * @param block Block between the upper and lower wire, or air.
 * @returns Whether the block conducts redstone.
 */
function conducts(block: State | undefined): boolean {
   if (!block || insulators.has(block.id)) return false;
   if (['soul_sand', 'mud', 'mangrove_roots', 'barrier'].includes(block.id)) return true;
   return !block.entry.transparent && sturdy(block, 'up') && sturdy(block, 'down');
}

/**
 * Identify same-level components that redirect a wire toward them.
 * @param block Candidate neighbor, or air.
 * @param side Direction from the wire to the neighbor.
 * @returns Whether the neighbor exposes a connection on this side.
 */
function connects(block: State | undefined, side: Direction): boolean {
   if (!block) return false;
   const { id, fields } = block;
   if (id === 'observer') return fields.facing === side;
   if (id === 'repeater') return fields.facing === side || fields.facing === opposite(side);
   return sources.has(id) || /(?:_button|_pressure_plate|lightning_rod)$/.test(id);
}

/**
 * Route dust across steps, extending a single connection into a line and isolated dust into a cross.
 * @param near Lookup receiving relative X, Y and Z coordinates.
 * @returns The four visual arms, without changing signal strength.
 */
function dust(near: Neighbor): Record<string, string> {
   const fields: Record<string, string> = {};
   const clear = !conducts(near(0, 1, 0));
   for (const side of directions) {
      const [x, z] = offsets[side];
      const block = near(x, 0, z);
      if (
         clear &&
         near(x, 1, z)?.id === 'redstone_wire' &&
         (sturdy(block, 'up') || block?.id === 'hopper' || block?.id.endsWith('_trapdoor'))
      ) {
         fields[side] = sturdy(block, opposite(side)) ? 'up' : 'side';
      } else if (
         connects(block, side) ||
         (near(x, -1, z)?.id === 'redstone_wire' && !conducts(block))
      ) {
         fields[side] = 'side';
      } else fields[side] = 'none';
   }
   const noX = fields.east === 'none' && fields.west === 'none';
   const noZ = fields.north === 'none' && fields.south === 'none';
   for (const side of directions) {
      const perpendicularClear = offsets[side][0] ? noZ : noX;
      if (perpendicularClear && fields[side] === 'none') fields[side] = 'side';
   }
   return fields;
}

/**
 * Trace an uninterrupted line of armed string up to an inward-facing hook.
 * @param near Lookup receiving relative X, Y and Z coordinates.
 * @param side Direction along the string.
 * @param limit Remaining distance in blocks, including the hook.
 * @returns Hook distance, or zero for a broken or overlong span.
 */
function hookDistance(near: Neighbor, side: Direction, limit: number): number {
   const [x, z] = offsets[side];
   for (let i = 1; i <= limit; i++) {
      const block = near(x * i, 0, z * i);
      if (block?.id === 'tripwire_hook') return block.fields.facing === opposite(side) ? i : 0;
      if (block?.id !== 'tripwire' || block.fields.disarmed === 'true') break;
   }
   return 0;
}

/**
 * Test an axis for a complete span of one to forty pieces of string.
 * @param near Lookup receiving relative X, Y and Z coordinates.
 * @param side First direction along the axis.
 * @returns Whether both ends meet correctly oriented hooks within the shared distance limit.
 */
function spans(near: Neighbor, side: Direction): boolean {
   const start = hookDistance(near, side, 40);
   return start > 0 && hookDistance(near, opposite(side), 41 - start) > 0;
}

/**
 * Resolve static wire geometry and string attachment without simulating power updates.
 * @param state Wire, hook or other block at the current position.
 * @param near Lookup receiving relative X, Y and Z coordinates.
 * @returns Derived state fields, empty for unrelated blocks.
 */
export function wiring(state: State, near: Neighbor): Record<string, string> {
   if (state.id === 'redstone_wire') return dust(near);
   if (state.id === 'tripwire_hook') {
      for (const side of directions) {
         if (side === state.fields.facing)
            return { attached: String(hookDistance(near, side, 41) > 1) };
      }
   }
   if (state.id !== 'tripwire') return {};
   const fields: Record<string, string> = {};
   for (const side of directions) {
      const [x, z] = offsets[side];
      const block = near(x, 0, z);
      fields[side] = String(
         block?.id === 'tripwire' ||
            (block?.id === 'tripwire_hook' && block.fields.facing === opposite(side))
      );
   }
   fields.attached = String(
      state.fields.disarmed !== 'true' && (spans(near, 'north') || spans(near, 'east'))
   );
   return fields;
}
