import { z } from 'zod';

import type { Layers } from '../../../shared/layers.ts';
import { type Entity, species } from '../../../shared/types.ts';
import { MAX_COORD, MIN_COORD, UserError } from '../limits.ts';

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
            .describe(
               'Feet [x,y,z] in project coordinates. Center at x+0.5 and z+0.5. Stand at floor Y+1 on full blocks. World feet can reach layers.maxY+1.'
            ),
         yaw: z
            .number()
            .min(-360)
            .max(360)
            .default(0)
            .describe('Degrees clockwise from south. West 90, north 180, east -90.'),
      })
   )
   .max(128);

/** Allow entities to stand anywhere from the world floor to the top face of its highest block.
 * @param placements Validated decorative figures, if any.
 * @param layers Overworld range, absent for local-coordinate projects.
 * @returns Nothing. Reports a controlled error for out-of-range feet.
 */
export function checkEntityHeights(placements?: Entity[], layers?: Layers) {
   if (layers && placements?.some(({ position: [, y] }) => y < layers.minY || y > layers.maxY + 1))
      throw new UserError(
         `Coloca los pies de las entidades entre Y ${layers.minY} y Y ${layers.maxY + 1}.`
      );
}
