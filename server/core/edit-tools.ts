import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { edit } from './edit.ts';
import { setEntities } from './entities.ts';
import { entities } from './entity-schema.ts';
import { undo } from './history.ts';
import { operations } from './operations.ts';
import { id, modification, reply, revision } from './protocol.ts';

/**
 * Register revision-aware edits and undo.
 * @param server Host for handlers receiving the project id and revision, plus edit operations.
 * @returns Nothing.
 */
export function registerEdits(server: McpServer): void {
   server.registerTool(
      'edit_blocks',
      {
         description:
            'Apply 1–2048 ordered operations atomically. Example operations [{"from":[0,0,0],"to":[8,0,8],"state":"oak_planks"},{"from":[4,1,4],"state":"lantern"}]. Up to 1,000,000 cells visited per batch and 250,000 occupied blocks per project. Writes count repeated changes. Use returned project.revision on the next call.',
         annotations: modification,
         inputSchema: z.strictObject({
            id,
            revision,
            operations,
            dryRun: z
               .boolean()
               .optional()
               .describe('Validate and preview counts and dimensions without saving.'),
         }),
      },
      ({ id, revision, operations, dryRun = false }) =>
         reply(() => edit(id, revision, operations, dryRun))
   );
   server.registerTool(
      'set_entities',
      {
         description:
            'Replace all static entities in a nonempty build. Include existing entries to keep them, or pass [] to clear. Read inspect_project first. Maximum 128 placements.',
         annotations: modification,
         inputSchema: z.strictObject({ id, revision, entities, dryRun: z.boolean().optional() }),
      },
      ({ id, revision, entities, dryRun = false }) =>
         reply(() => setEntities(id, revision, entities, dryRun))
   );
   server.registerTool(
      'undo_edit',
      {
         description:
            'Undo the latest saved block or entity edit, retaining the project name. Up to ten undo steps are available.',
         annotations: modification,
         inputSchema: { id, revision },
      },
      ({ id, revision }) => reply(() => undo(id, revision))
   );
}
