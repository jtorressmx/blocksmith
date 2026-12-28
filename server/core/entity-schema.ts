import { z } from 'zod';

import { species } from '../../shared/types.ts';
import { MAX_COORD, MIN_COORD } from './limits.ts';

const coordinate = z
   .number()
   .min(MIN_COORD)
   .max(MAX_COORD + 1);
export const entities = z
   .array(
      z.strictObject({
         id: z.enum(species),
         position: z
            .array(coordinate)
            .length(3)
            .pipe(z.tuple([coordinate, coordinate, coordinate]))
            .describe('Feet [x,y,z] in blocks. Use x+0.5 and z+0.5 for cell centers.'),
         yaw: z
            .number()
            .min(-360)
            .max(360)
            .default(0)
            .describe('Degrees clockwise from south. West 90, north 180, east -90.'),
      })
   )
   .max(128);
