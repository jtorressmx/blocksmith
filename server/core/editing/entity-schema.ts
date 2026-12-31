import { z } from 'zod';

import type { Layers } from '../../../shared/layers.ts';
import { facings, type Figure, frames, species } from '../../../shared/types.ts';
import { entityModel } from '../../game/models/entity.ts';
import { MAX_COORD, MIN_COORD, UserError } from '../limits.ts';
import { modelReference } from './workshop.ts';

const coordinate = z
   .number()
   .min(MIN_COORD)
   .max(MAX_COORD + 1);
const cell = z.int().min(MIN_COORD).max(MAX_COORD);
const figure = z.strictObject({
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
});
export const entities = z
   .array(
      z.union([
         z.strictObject({
            id: z.enum(frames),
            position: z
               .array(cell)
               .length(3)
               .pipe(z.tuple([cell, cell, cell]))
               .describe(
                  'Integer coordinates of the empty cell touching the support. For a south-facing frame on [0,65,0] use [0,65,1].'
               ),
            facing: z
               .enum(facings)
               .default('south')
               .describe('Outward direction, away from the support.'),
            item: z
               .string()
               .regex(/^(?:minecraft:)?[a-z0-9_]{1,80}$/)
               .overwrite((name) => name.replace(/^minecraft:/, ''))
               .optional()
               .describe(
                  'Plain item ID with a local sprite or block model, e.g. diamond_sword, book, apple, clock or oak_log. Omit for an empty frame.'
               ),
            rotation: z
               .int()
               .min(0)
               .max(7)
               .optional()
               .describe('Clockwise item rotation in eighth turns, default 0.'),
         }),
         figure.extend({ id: z.enum(species) }),
         figure.extend({
            model: modelReference.describe(
               'Published workshop model in this workspace. Use id, revision and optional selection. Static rest pose at the model scale, default 16 pixels per block.'
            ),
         }),
      ])
   )
   .max(128);

/** Allow entities to stand anywhere from the world floor to the top face of its highest block.
 * @param placements Validated decorative figures, if any.
 * @param layers Overworld range, absent for local-coordinate projects.
 * @returns Nothing. Reports a controlled error for out-of-range feet.
 */
export function checkEntityHeights(placements?: Figure[], layers?: Layers) {
   if (layers && placements?.some((entry) => 'facing' in entry && entry.position[1] > layers.maxY))
      throw new UserError(`Coloca los marcos entre Y ${layers.minY} y Y ${layers.maxY}.`);
   if (layers && placements?.some(({ position: [, y] }) => y < layers.minY || y > layers.maxY + 1))
      throw new UserError(
         `Coloca los pies de las entidades entre Y ${layers.minY} y Y ${layers.maxY + 1}.`
      );
}

/** Validate painted item frames against the project edition and local assets.
 * @param version Exact installation for this project.
 * @param placements Decorative figures validated by the shared placement schema.
 * @returns Nothing. Unsupported mounted objects are rejected before writing.
 */
export function checkFrames(version: string, placements?: Figure[]) {
   for (const entry of placements ?? [])
      if ('facing' in entry) entityModel(version, entry.id, entry.item);
}
