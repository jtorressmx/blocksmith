import { z } from 'zod';

import { SEA_LEVEL } from '../../shared/layers.ts';
import type { Point } from '../../shared/types.ts';
import { MAX_COORD, MIN_COORD } from './limits.ts';

const coordinate = z.int().min(MIN_COORD).max(MAX_COORD);
export const point = z
   .array(coordinate)
   .length(3)
   .pipe(z.tuple([coordinate, coordinate, coordinate]))
   .describe(
      `Integer [x, y, z] in project coordinates. +X east, +Y up, +Z south. Use Y=${SEA_LEVEL} for sea-level terrain in new projects.`
   );

/**
 * Normalize two inclusive corners in either order.
 * @param from First corner.
 * @param to Opposite corner.
 * @returns Sorted minimum and maximum coordinates plus total cell count.
 */
export function box(from: Point, to: Point) {
   const x0 = Math.min(from[0], to[0]);
   const x1 = Math.max(from[0], to[0]);
   const y0 = Math.min(from[1], to[1]);
   const y1 = Math.max(from[1], to[1]);
   const z0 = Math.min(from[2], to[2]);
   const z1 = Math.max(from[2], to[2]);
   return { x0, x1, y0, y1, z0, z1, total: (x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) };
}
