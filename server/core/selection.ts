import { z } from 'zod';

import { MAX_COORD, MIN_COORD } from './limits.ts';

const coordinate = z.int().min(MIN_COORD).max(MAX_COORD);
export const point = z
   .array(coordinate)
   .length(3)
   .pipe(z.tuple([coordinate, coordinate, coordinate]))
   .describe('Integer [x, y, z] in project coordinates. +X east, +Y up, +Z south.');

export const corners = z.strictObject({ from: point, to: point });
