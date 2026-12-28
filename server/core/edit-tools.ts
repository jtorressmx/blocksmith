import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { commitPreview, edit } from './edit.ts';
import { undo } from './history.ts';
import { operations } from './operations.ts';
import { id, modification, previewId, reply, revision } from './protocol.ts';

/**
 * Register revision-aware edits and undo.
 * @param server Host for handlers receiving a project, revision, optional draft and operations.
 * @returns Nothing.
 */
export function registerEdits(server: McpServer): void {
   server.registerTool(
      'edit_blocks',
      {
         description:
            'Apply 1–2048 ordered edits atomically. Use get_design_guide for redesigns. Keep project.revision. Omit previewId to start from saved blocks. Check states with search_blocks. Specify both halves of beds and doors, orientations and neighbor connections explicitly. No tick or redstone simulation. Limit 1,000,000 visited cells per batch, 250,000 blocks and 16,777,216 enclosing cells per project.',
         annotations: modification,
         inputSchema: z.strictObject({
            id,
            revision,
            operations,
            previewId: previewId
               .optional()
               .describe(
                  'With dryRun only. Extend this draft instead of starting from the saved project.'
               ),
            dryRun: z
               .boolean()
               .optional()
               .describe(
                  'Use true for design work, including scripts. Inspect next and review.furnishing.issues before saving. Returns a new previewId replacing the previous draft. Default false saves immediately.'
               ),
         }),
      },
      ({ id, revision, operations, dryRun = false, previewId }) =>
         reply(() => edit(id, revision, operations, dryRun, previewId))
   );
   server.registerTool(
      'commit_preview',
      {
         description:
            'Save the finished draft as one undoable edit. First run review_project on this previewId. Fix failed routes and unfinished rooms, checking flagged spaces against the brief. New projects must resolve placement.errors. Recheck after every refinement and verify the saved revision before delivery.',
         annotations: modification,
         inputSchema: z.strictObject({ id, revision, previewId }),
      },
      ({ id, revision, previewId }) => reply(() => commitPreview(id, revision, previewId))
   );
   server.registerTool(
      'undo_edit',
      {
         description:
            'Undo the latest saved block edit, retaining the project name. Up to ten undo steps are available.',
         annotations: modification,
         inputSchema: { id, revision },
      },
      ({ id, revision }) => reply(() => undo(id, revision))
   );
}
