import { z } from 'zod';

import { Grid, placement } from './grid.ts';
import { UserError } from './limits.ts';
import { box, point } from './selection.ts';

const state = z.string().min(1).max(512);
export const operations = z
   .array(
      z.strictObject({
         from: point,
         to: point.optional().describe('Omit for a single cell. Both corners are inclusive.'),
         state: state.describe(
            'Vanilla block with optional properties, e.g. oak_log[axis=x]. Use air to erase.'
         ),
         replace: state
            .optional()
            .describe('Only modify cells matching this exact state, e.g. air to avoid overwrites.'),
         mode: z
            .enum(['solid', 'shell', 'walls', 'line'])
            .optional()
            .describe(
               'Default solid. Shell keeps the inside. Walls omit floor and ceiling. Line connects both endpoints.'
            ),
      })
   )
   .min(1)
   .max(2048);

/**
 * Apply ordered construction operations to an isolated grid.
 * @param grid Mutable work area. Discard on failure.
 * @param version Installed client for block validation.
 * @param edits Inclusive selections, optional masks and target states.
 * @returns Number of changed cell writes including repeated edits.
 */
export function apply(grid: Grid, version: string, edits: z.infer<typeof operations>): number {
   let touches = 0;
   let remaining = 1_000_000;
   for (const { from, to = from, state, mode = 'solid', replace } of edits) {
      const target = placement(version, state);
      const expected = replace === undefined ? undefined : placement(version, replace)[0];
      const { x0, x1, y0, y1, z0, z1, total } = box(from, to);
      const steps = Math.max(x1 - x0, y1 - y0, z1 - z0);
      remaining -= mode === 'line' ? steps + 1 : total;
      if (remaining < 0)
         throw new UserError(
            'Divide el lote en operaciones que recorran hasta 1 000 000 de posiciones por llamada.'
         );
      if (mode === 'line' && steps > 0) {
         for (let i = 0; i <= steps; i++) {
            const x = Math.round(from[0] + ((to[0] - from[0]) * i) / steps);
            const y = Math.round(from[1] + ((to[1] - from[1]) * i) / steps);
            const z = Math.round(from[2] + ((to[2] - from[2]) * i) / steps);
            if (grid.place(x, y, z, ...target, expected)) touches++;
         }
         continue;
      }
      for (let y = y0; y <= y1; y++) {
         for (let z = z0; z <= z1; z++) {
            for (let x = x0; x <= x1; x++) {
               const side = x === x0 || x === x1 || z === z0 || z === z1;
               if (mode === 'walls' && !side) continue;
               if (mode === 'shell' && !side && y !== y0 && y !== y1) continue;
               if (grid.place(x, y, z, ...target, expected)) touches++;
            }
         }
      }
   }
   return touches;
}
