import { offsets, type Direction, type Neighbor } from './neighbors.ts';
import type { State } from './state.ts';

const rails = new Set(['rail', 'powered_rail', 'detector_rail', 'activator_rail']);

/**
 * Find a reachable track in one adjacent column, preferring the same elevation.
 * @param near Lookup receiving relative X, Y and Z coordinates.
 * @param side Horizontal direction from the current rail.
 * @returns Whether the local rail must rise, stays level or has no neighbor there.
 */
function connection(near: Neighbor, side: Direction): 'up' | 'level' | undefined {
   const [x, z] = offsets[side];
   for (const y of [0, 1, -1]) {
      const neighbor = near(x, y, z);
      if (neighbor && rails.has(neighbor.id)) return y === 1 ? 'up' : 'level';
   }
}

/**
 * Orient track pieces using the unpowered junction preference for south and east.
 * @param state Block whose shape should follow the surrounding track.
 * @param near Lookup receiving relative X, Y and Z coordinates.
 * @returns A rail shape without changing power or waterlogging, or no fields for other blocks.
 */
export function tracks(state: State, near: Neighbor): Record<string, string> {
   if (!rails.has(state.id)) return {};
   const north = connection(near, 'north');
   const south = connection(near, 'south');
   const east = connection(near, 'east');
   const west = connection(near, 'west');
   if (state.id === 'rail' && (north || south) && (east || west)) {
      return { shape: (south ? 'south_' : 'north_') + (east ? 'east' : 'west') };
   }
   if (east || west) {
      if (west === 'up') return { shape: 'ascending_west' };
      if (east === 'up') return { shape: 'ascending_east' };
      return { shape: 'east_west' };
   }
   if (south === 'up') return { shape: 'ascending_south' };
   if (north === 'up') return { shape: 'ascending_north' };
   return { shape: 'north_south' };
}
