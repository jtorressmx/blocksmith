import type { McpServer } from '@modelcontextprotocol/server';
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
            'Apply 1–2048 ordered edits atomically. Use dryRun for design batches and carry the latest previewId until review_project and commit_preview. Stamp local patterns with automatic state rotation. Use search_blocks for native states. For published workshop cubes use state:{id,revision,selection?,rotate?} from list_models and inspect_model, or a pinned state from inspect_project. Native structures and worlds cannot include workshop appearances. Omit dependent fields for automatic connections and room-facing fixtures. Unspecified bottom stairs follow a unique uphill gradient. Supply facing when the design requires a specific direction. Omit and part/half to place beds from the foot and doors or tall plants from the base. Opposite slabs merge unless using replace. Limit 1,000,000 visited cells per batch, 250,000 blocks and 16,777,216 enclosing cells per project. In terrain projects use terrain:clear or terrain:restore to edit the base independently of the model.',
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
            'Replace all static decorative entities across the saved project. Use id for native species or model:{id,revision,selection?} from list_models for a published workshop figure. For Java item_frame and glow_item_frame use integer position in the cell in front of its support, outward facing, optional item and rotation 0–7. Read inspect_project without zone and preserve all entries to keep. Pass [] only to clear. Maximum 128 placements. Saving changes invalidates block drafts. Native structures and world exports require selections without workshop figures.',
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
