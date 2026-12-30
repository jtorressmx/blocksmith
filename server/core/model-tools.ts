import { randomUUID } from 'node:crypto';

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { UserError } from './limits.ts';
import { modelDesign, modelStage } from './model-schema.ts';
import { listModels, prepareModel, publishModel, readModel } from './models.ts';
import { addition, failure, modification, name, offset, query, reply } from './protocol.ts';

const id = z.uuid().describe('Model UUID from list_models or publish_model.');
const revision = z.int().positive().describe('Current model revision from inspect_model.');

/** Attach the model workshop to a single MCP host, keeping unpublished designs in memory.
 * @param server Host for model listing, inspection, private preview and explicit publication.
 * @returns Nothing. Only published models cross the session boundary.
 */
export function registerModels(server: McpServer): void {
   const previews = new Map<string, ReturnType<typeof prepareModel>>();
   server.registerTool(
      'list_models',
      {
         description:
            'List published voxel sketches and finished 3D models, newest first. Separate from building projects. Returns up to 100 entries with IDs and revisions.',
         annotations: query,
         inputSchema: { offset },
      },
      ({ offset = 0 }) =>
         reply(() => {
            const models = listModels();
            return { total: models.length, models: models.slice(offset, offset + 100) };
         })
   );
   server.registerTool(
      'inspect_model',
      {
         description:
            'Read the complete published model, including palette, steps and revision. Reuse its design in preview_model to refine it before replacing the same entry.',
         annotations: query,
         inputSchema: { id },
      },
      ({ id }) => reply(() => readModel(id))
   );
   server.registerTool(
      'preview_model',
      {
         description:
            'Privately build and render a standalone colored voxel model (item, block, creature or other object). No world or installation required. Use zero-based XYZ pixels, usually 16 per block. Paint boxes or extrude pixel rows, e.g. {"at":[0,0,0],"rows":[".A.","ABA"],"depth":2}. Later paint overwrites earlier pixels. Submit the complete design, up to 512 KiB. Returns a PNG and a private previewId. Only the last four previews in this session are retained. Call publish_model to show one.',
         annotations: addition,
         inputSchema: { name, design: modelDesign },
      },
      ({ name, design }) => {
         try {
            const candidate = prepareModel(name, design);
            const previewId = randomUUID();
            const oldest = previews.keys().next();
            if (previews.size >= 4 && !oldest.done) previews.delete(oldest.value);
            previews.set(previewId, candidate);
            return {
               content: [
                  {
                     type: 'text',
                     text: JSON.stringify({
                        previewId,
                        name,
                        size: design.size,
                        count: candidate.count,
                        stepCount: design.steps.length,
                     }),
                  },
                  {
                     type: 'image',
                     mimeType: 'image/png',
                     data: candidate.cover.toString('base64'),
                  },
               ],
            };
         } catch (error) {
            return failure(error);
         }
      }
   );
   server.registerTool(
      'publish_model',
      {
         description:
            'Show one reviewed preview and ALL its labeled steps in the local workshop. Publish only player-facing content. Use sketch for work in progress or final for a finished model. Omit replace for a new entry. Pass replace with the inspected ID and revision to update a sketch or existing model.',
         annotations: modification,
         inputSchema: {
            previewId: z.uuid().describe('Single-use ID from preview_model in this session.'),
            stage: modelStage,
            replace: z.strictObject({ id, revision }).optional(),
         },
      },
      ({ previewId, stage, replace }) =>
         reply(() => {
            const candidate = previews.get(previewId);
            if (!candidate)
               throw new UserError(
                  'Vista previa no disponible. Vuelve a generar el modelo en esta sesión.'
               );
            const published = publishModel(candidate, stage, replace);
            previews.delete(previewId);
            return published;
         })
   );
}
