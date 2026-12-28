import { z } from 'zod';

import type { Grid } from './grid.ts';
import { UserError } from './limits.ts';
import { box, point } from './selection.ts';
import { writer } from './write.ts';

const state = z.string().min(1).max(512);
export const operations = z
   .array(
      z.strictObject({
         from: point,
         to: point.optional().describe('Omit for a single cell. Both corners are inclusive.'),
         state: state.describe(
            'Java block with optional properties. Omit half or part to place both cells of tall plants, doors or beds. Specify it for single-cell edits. Use air to erase.'
         ),
         stack: z
            .boolean()
            .optional()
            .describe(
               'Add matching slabs, snow layers, petals, candles, eggs or pickles at occupied cells. Reject overflow.'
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
   for (const { from, to = from, state, mode = 'solid', replace, stack } of edits) {
      const write = writer(grid, version, state, replace, stack);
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
            touches += write(x, y, z);
         }
         continue;
      }
      for (let y = y0; y <= y1; y++) {
         for (let z = z0; z <= z1; z++) {
            for (let x = x0; x <= x1; x++) {
               const side = x === x0 || x === x1 || z === z0 || z === z1;
               if (mode === 'walls' && !side) continue;
               if (mode === 'shell' && !side && y !== y0 && y !== y1) continue;
               touches += write(x, y, z);
            }
         }
      }
   }
   return touches;
}
