import type { z } from 'zod';

import { bounds } from './geometry.ts';
import { Grid } from './grid.ts';
import { save } from './history.ts';
import { dataVersion } from './index.ts';
import { UserError } from './limits.ts';
import { apply, type operations } from './operations.ts';
import { stored } from './queries.ts';
import { resolveBuild } from './resolve.ts';

/**
 * Preview or publish a complete batch with optimistic revision checking.
 * @param id Target project identifier.
 * @param revision Last revision observed by the agent.
 * @param edits Ordered operations to validate and apply.
 * @param dryRun Return the proposed dimensions without writing a snapshot.
 * @returns Edit statistics and the committed or proposed summary.
 */
export function edit(
   id: string,
   revision: number,
   edits: z.infer<typeof operations>,
   dryRun: boolean
) {
   const { blocks, palette, inputs, ...info } = stored(id);
   if (revision !== info.revision)
      throw new UserError('La revisión cambió. Consulta inspect_project antes de editar.');
   dataVersion(info.version);
   const grid = new Grid({ blocks, palette, inputs });
   const writes = apply(grid, info.version, edits);
   const updated = writes ? resolveBuild(info.version, grid.compact(true)) : { blocks, palette };
   if (dryRun || !writes) {
      return {
         saved: false,
         writes,
         project: { ...info, count: updated.blocks.length, size: bounds(updated.blocks).size },
      };
   }
   return { saved: true, writes, project: save(id, revision, updated) };
}
