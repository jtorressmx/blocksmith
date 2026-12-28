import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';

import { creationGuide } from './design.ts';
import { inspectBuild, reviewProject } from './edit.ts';
import { type Blueprint, bounds } from './geometry.ts';
import { Grid } from './grid.ts';
import { inspect, region } from './inspect.ts';
import { failure, id, offset, previewId, query, reply } from './protocol.ts';
import { render, view } from './render.ts';
import { guidance } from './review.ts';
import { box, point } from './selection.ts';

/**
 * Include a top cut through the most relevant floor without hiding diagnostics if rendering fails.
 * @param checked Geometry and diagnostics for the same revision.
 * @param checked.build Project being checked.
 * @param checked.support Placement support checked on effective block states.
 * @param checked.report Accessibility, placement, light and furnishing findings.
 * @param previewId Identifier for an unsaved draft, omitted for the saved project.
 * @param cutaway Whether the client wants a visual floor check.
 * @returns The layer reference, bounded report and an optional labeled image of the interior.
 */
function reviewResult(
   { build, report, support }: ReturnType<typeof reviewProject>,
   previewId: string | undefined,
   cutaway: boolean
): CallToolResult {
   const { access } = report;
   const result: CallToolResult = {
      content: [
         {
            type: 'text',
            text: JSON.stringify({
               id: build.id,
               revision: build.revision,
               layers: build.layers,
               previewId,
               support,
               next: guidance(report, previewId ? 'review' : 'verified'),
               ...report,
            }),
         },
      ],
   };
   if (!cutaway || !build.blocks.length) return result;
   const target = access.destinations?.find(({ status }) => status !== 'reachable');
   const y = target
      ? target.at[1] + 1
      : (access.lowFixtures[0]?.at[1] ??
        (report.furnishing.issues[0]?.at[1] ??
           access.examples[0]?.at[1] ??
           access.levels[0] ??
           access.origin?.[1] ??
           bounds(build.blocks).min[1]) + 1);
   try {
      const blocks = build.blocks.filter((block) => block[1] <= y);
      const section = new Grid({ blocks, palette: build.palette }).compact();
      section.entities = build.entities?.filter(({ position }) => position[1] < y + 1);
      const data = render(section, build.version, 'top');
      result.content.push(
         {
            type: 'text',
            text:
               'Top cutaway through Y=' +
               y +
               ', north up. Use render_project with region for other floors.',
         },
         { type: 'image', mimeType: 'image/png', data }
      );
   } catch (error) {
      result.content.push(
         { type: 'text', text: 'Cutaway unavailable. Use render_project with a smaller region.' },
         ...failure(error).content
      );
   }
   return result;
}

/**
 * Register read tools exposing project layers and the design workflow for blank projects.
 * @param server Host for handlers receiving a project, optional preview, route, offset, view and selection.
 * @returns Nothing.
 */
export function registerInspection(server: McpServer): void {
   server.registerTool(
      'review_project',
      {
         description:
            'Check the latest draft before commit_preview and the saved revision before delivery. Tests walking routes without jumps, headroom, bed and door pairs, supports, covered night lighting and repeated or missing furnishings. Includes an interior cutaway. Use actual entry and destination feet coordinates for designed buildings. Automatic floor detection is approximate.',
         annotations: query,
         inputSchema: z.strictObject({
            id,
            previewId: previewId.optional(),
            route: z
               .strictObject({
                  entrance: point.describe(
                     'Standing cell at the actual entrance, one block above the supporting floor.'
                  ),
                  destinations: z
                     .array(point)
                     .min(1)
                     .max(32)
                     .describe(
                        'Standing cells on each intended floor, inside rooms and beside important furniture.'
                     ),
               })
               .optional()
               .describe(
                  'Explicit required paths. These checks persist through draft refinements. Without them an origin is inferred for exploration.'
               ),
            cutaway: z
               .boolean()
               .optional()
               .describe(
                  'Include an automatic top cutaway by default. Disable for text-only clients.'
               ),
         }),
      },
      ({ id, previewId, route, cutaway = true }) => {
         try {
            return reviewResult(reviewProject(id, previewId, route), previewId, cutaway);
         } catch (error) {
            return failure(error);
         }
      }
   );
   server.registerTool(
      'inspect_project',
      {
         description:
            'Inspect a saved project or draft. Returns revision, occupied bounds, layers (minY, seaLevel, maxY) for world projects, entities, support, item quantities, block counts and up to 100 states per page. Projects without layers use local coordinates. The first page flags flatSpans and includes the design guide for an empty saved project.',
         annotations: query,
         inputSchema: { id, offset, previewId: previewId.optional() },
      },
      ({ id, offset = 0, previewId }) =>
         reply(() => {
            const summary = inspect(id, offset, previewId);
            if (offset || previewId) return summary;
            const next = summary.count
               ? 'For a substantial redesign read get_design_guide. Use review_project to check the current layout.'
               : creationGuide;
            return { ...summary, next };
         })
   );
   server.registerTool(
      'read_region',
      {
         description:
            'Read up to 512 occupied cells from inclusive corners as [x,y,z,paletteIndex]. Indices are zero-based and local to the page. Other cells are air after reading all pages of the same revision.',
         annotations: query,
         inputSchema: { id, from: point, to: point, offset, previewId: previewId.optional() },
      },
      ({ id, from, to, offset = 0, previewId }) =>
         reply(() => region(id, from, to, offset, previewId))
   );
   server.registerTool(
      'render_project',
      {
         description:
            'See a textured PNG of the saved project or a dry run. Check silhouette and proportions from opposite corners, facade depth in elevation and paths in a top cutaway. Fix visible problems before committing.',
         annotations: query,
         inputSchema: z.strictObject({
            id,
            previewId: previewId.optional(),
            view: view
               .optional()
               .describe(
                  'Camera location looking inward. Default southeast (+X,+Z). Top has north up.'
               ),
            region: z
               .strictObject({ from: point, to: point })
               .optional()
               .describe('Frame only these inclusive corners. Set a low upper Y to see inside.'),
         }),
      },
      ({ id, previewId, view = 'southeast', region }) => {
         try {
            const build = inspectBuild(id, previewId);
            let selection: Blueprint = build;
            if (region) {
               const { x0, x1, y0, y1, z0, z1 } = box(region.from, region.to);
               const blocks = build.blocks.filter(
                  ([x, y, z]) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && z >= z0 && z <= z1
               );
               selection = new Grid({ blocks, palette: build.palette }).compact();
               selection.entities = build.entities?.filter(
                  ({ position: [x, y, z] }) =>
                     x >= x0 && x < x1 + 1 && y >= y0 && y < y1 + 1 && z >= z0 && z < z1 + 1
               );
            }
            const details = {
               id,
               revision: build.revision,
               layers: build.layers,
               previewId,
               view,
               count: selection.blocks.length,
               entities: selection.entities?.length ?? 0,
               ...bounds(selection.blocks),
            };
            const data = render(selection, build.version, view);
            return {
               content: [
                  { type: 'text', text: JSON.stringify(details) },
                  { type: 'image', mimeType: 'image/png', data },
               ],
            };
         } catch (error) {
            return failure(error);
         }
      }
   );
}
