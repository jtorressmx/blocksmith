import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { activity, status } from '../live/events.ts';
import { finishActivity, progress } from '../live/session.ts';
import { commitPreview, edit } from '../core/editing/edit.ts';
import { setEntities } from '../core/editing/entities.ts';
import { entities } from '../core/editing/entity-schema.ts';
import { undo } from '../core/projects/history.ts';
import { discardEmpty } from '../core/projects/library.ts';
import { UserError } from '../core/limits.ts';
import { placeId } from '../core/editing/map-schema.ts';
import { operations } from '../core/editing/operations.ts';
import { liveGuidance } from './prompt.ts';
import { addition, id, modification, previewId, reply, revision } from './protocol.ts';
import { project } from '../core/projects/queries.ts';
import { point } from '../core/selection.ts';

/**
 * Register scoped block edits, project-wide entity changes and revision-aware undo.
 * @param server Host for handlers receiving a project, revision, optional draft, compact response flag, public activity and block or entity operations.
 * @returns Nothing.
 */
export function registerEdits(server: McpServer): void {
   server.registerTool(
      'report_activity',
      {
         description:
            'Start or update public work on an existing project after inspect_project, even with the viewer closed. Use its exact id and revision. Describe the current task in the player’s language. Never send private reasoning, prompts, commands, notes or secrets. Use edit_blocks.activity for a ready batch. No blocks, revision or previewId change. Saving blocks ends the activity. Call finish_activity if stopping without saving.',
         annotations: addition,
         inputSchema: status.extend({ id, revision }),
      },
      ({ id, revision, message, phase }) =>
         reply(() => {
            if (project(id).revision !== revision)
               throw new UserError(
                  'El proyecto cambió. Consulta inspect_project antes de anunciar otra tarea.'
               );
            return { live: progress(id, revision, message, phase), revision };
         })
   );
   server.registerTool(
      'finish_activity',
      {
         description:
            'End this session’s public activity when stopping without a block save. Set discardEmpty when abandoning a new workspace to permanently delete it and its history if its current revision has neither blocks nor terrain. A successful commit_preview already ends activity.',
         annotations: modification,
         inputSchema: z.strictObject({
            id,
            revision,
            discardEmpty: z
               .boolean()
               .optional()
               .describe(
                  'Delete the abandoned workspace only if it has neither blocks nor terrain. Defaults to false.'
               ),
         }),
      },
      ({ id, revision, discardEmpty: discard }) =>
         reply(() => {
            if (project(id).revision !== revision)
               throw new UserError(
                  'El proyecto cambió. Consulta inspect_project para actualizar la revisión.'
               );
            finishActivity(id);
            return {
               id,
               revision,
               saved: false,
               removed: Boolean(discard && discardEmpty(id, revision)),
            };
         })
   );
   server.registerTool(
      'edit_blocks',
      {
         description:
            'Apply 1–2048 ordered edits atomically. Choose materials with plan_palette. Use arches, barrel vaults, gables and domes. Stamp a local pattern across facades with automatic state rotation. Use inspect_project coordinates. Keep every copy and generated half within project.layers when present. Keep project.revision. Omit previewId to start from saved blocks. Check states with search_blocks. Omit dependent fields for automatic connections. Explicit and imported properties stay fixed. Omit part/half to place beds from the foot and doors or tall plants from the base. Opposite slabs merge unless using replace. Compatible pots, cakes and water combine on placement. Use snow[layers=1..8] or add snow with stack:true. Flow, smoke and falling leaves are viewer effects. No saved ticks or redstone simulation. Limit 1,000,000 visited cells per batch, 250,000 blocks and 16,777,216 enclosing cells per project. ' +
            'For terrain projects use terrain:clear or terrain:restore with from, optional to and optional only IDs to change the base without affecting the model. Placing air also erases authored blocks. ' +
            liveGuidance,
         annotations: modification,
         inputSchema: z.strictObject({
            id,
            revision,
            operations,
            compact: z
               .boolean()
               .optional()
               .describe(
                  'Prefer true on draft batches for immediate issues only. Full diagnostics remain available in review_project. Ignored on direct saves.'
               ),
            activity: activity.optional(),
            zone: placeId
               .optional()
               .describe(
                  'Restrict writes including repeated and paired placements to this zone for this batch. Coordinates remain absolute unless origin is set.'
               ),
            origin: placeId
               .optional()
               .describe(
                  'Translate root from/to and stamps.at by this point or zone minimum for this batch. Pattern coordinates remain local. Set zone separately to restrict writes.'
               ),
            previewId: previewId
               .optional()
               .describe(
                  'With dryRun only. Extend this draft instead of starting from the saved project.'
               ),
            dryRun: z
               .boolean()
               .optional()
               .describe(
                  'Use true for design work, including scripts. Inspect review_project before saving. Returns a new previewId replacing the previous draft. Default false saves immediately.'
               ),
         }),
      },
      ({ id, revision, operations, dryRun = false, previewId, zone, origin, activity, compact }) =>
         reply(() =>
            edit(id, revision, operations, dryRun, previewId, zone, origin, activity, compact)
         )
   );
   server.registerTool(
      'commit_preview',
      {
         description:
            'Save a finished draft as one undoable edit. Run review_project on this previewId. Fix failed routes, materialChecks and incomplete rooms. Inspect openings and rotations. New builds must resolve placement.errors and inspect each designChecks location via a cutaway or complete read_region page. verified confirms saved scene equality. Reuse reviewed views and checks on success.',
         annotations: modification,
         inputSchema: z.strictObject({
            id,
            revision,
            previewId,
            compact: z
               .boolean()
               .optional()
               .describe(
                  'Prefer true to skip the duplicate report after verified readback of a reviewed draft.'
               ),
            intentional: z
               .array(
                  z.strictObject({
                     at: point,
                     purpose: z.string().trim().min(1).max(240),
                  })
               )
               .max(40)
               .optional()
               .describe(
                  'Only for deliberate features remaining in designChecks on a new project. Use each exact at and describe the visible use or requested effect, such as a sheltered market facing an open plaza. Never excuse unfinished rooms. Not stored.'
               ),
         }),
      },
      ({ id, revision, previewId, intentional, compact }) =>
         reply(() => commitPreview(id, revision, previewId, intentional, compact))
   );
   server.registerTool(
      'set_entities',
      {
         description:
            'Replace all static decorative entities across the saved project, including armor_stand and minecart. Read inspect_project without zone and preserve all entries to keep. Pass [] only to clear. No inventories or gameplay. Maximum 128 placements. Saving changes invalidates block drafts.',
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
            'Undo the latest saved block, entity or map edit, retaining the project name. Up to ten undo steps are available.',
         annotations: modification,
         inputSchema: { id, revision },
      },
      ({ id, revision }) => reply(() => undo(id, revision))
   );
}
