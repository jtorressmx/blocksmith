import { z } from 'zod';

import { SEA_LEVEL } from '../../shared/layers.ts';
import { MAX_COORD, MIN_COORD } from './limits.ts';

const coordinate = z.int().min(MIN_COORD).max(MAX_COORD);
export const point = z
   .array(coordinate)
   .length(3)
   .pipe(z.tuple([coordinate, coordinate, coordinate]))
   .describe(
      `Integer [x, y, z] in project coordinates. +X east, +Y up, +Z south. Use Y=${SEA_LEVEL} for sea-level terrain in new projects.`
   );

export const corners = z.strictObject({ from: point, to: point });
