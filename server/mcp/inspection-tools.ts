import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

import { box } from '../../shared/map.ts';
import type { Build } from '../../shared/types.ts';
import { presence, progress } from '../live/session.ts';
import { terrainData } from '../world/storage.ts';
import { inspectBuild, recordInspection, reviewProject } from '../core/editing/edit.ts';
import { type Blueprint, bounds } from '../core/geometry.ts';
import { Grid } from '../core/grid.ts';
import { inspect, region, terrainColumns } from '../core/inspection/inspect.ts';
import { MAX_COORD, MIN_COORD, UserError } from '../core/limits.ts';
import { findZone, placeId, resolvePoint } from '../core/editing/map-schema.ts';
import { materialChecks } from '../core/inspection/material-review.ts';
import { failure, id, offset, previewId, query, reply } from './protocol.ts';
import {
   climate as conditions,
   render,
   terrainScene,
   tour,
   view,
} from '../core/inspection/render.ts';
import { guidance } from '../core/inspection/review.ts';
import { corners, point } from '../core/selection.ts';
import { tourCameras } from '../core/inspection/viewpoints.ts';

/** Render the original world together with edits, without affecting construction statistics.
 * @param build Saved or provisional project.
 * @param throughY Optional top visible layer.
 * @param area Optional inclusive inspection region.
 * @returns Combined geometry with buried terrain packed even when cut.
 */
function scene(build: Build, throughY?: number, area?: ReturnType<typeof box>) {
   if (!build.world) return section(build, throughY, area);
   const selection = section(build, throughY, area);
   const clip =
      area ??
      (throughY !== undefined
         ? box([MIN_COORD, -64, MIN_COORD], [MAX_COORD, 319, MAX_COORD])
         : undefined);
   return terrainScene(
      { ...build, ...selection },
      terrainData(build),
      clip && { ...clip, y1: Math.min(clip.y1, throughY ?? Infinity) }
   );
}

const stop = z.union([point, placeId]);
const perspective = z.strictObject({
   from: stop.describe('Feet cell or waypoint ID. Eyes are 1.62 blocks above it.'),
   target: stop.describe('Look at this block center or waypoint cell in project coordinates.'),
   fov: z.number().min(35).max(100).default(70).describe('Vertical field of view in degrees.'),
});

/** Capture a player-height image without removing walls or touching a live viewer.
 * @param id Saved project identifier.
 * @param token Optional private preview identifier.
 * @param camera Feet and focus references with a vertical field of view.
 * @param climate Lighting and precipitation for this still only.
 * @param modelOnly Omit the terrain base for an isolated model review.
 * @returns A labeled PNG or a controlled camera error.
 */
function firstPerson(
   id: string,
   token: string | undefined,
   camera: z.infer<typeof perspective>,
   climate: z.infer<typeof conditions>,
   modelOnly = false
): CallToolResult {
   try {
      const build = inspectBuild(id, token);
      const from = resolvePoint(build.map, camera.from);
      const target = resolvePoint(build.map, camera.target);
      if (from.every((value, i) => value === target[i]))
         throw new UserError('Elige un objetivo distinto de la posición de la cámara.');
      const eye = { from, target, fov: camera.fov };
      const data = render(
         modelOnly ? build : scene(build),
         build.version,
         'southeast',
         climate,
         eye
      );
      if (token) {
         const weather = {
            clear: 'cielo despejado',
            rain: 'lluvia',
            thunder: 'tormenta',
            snow: 'nieve',
         };
         const time = [Math.floor(climate.minute / 60), climate.minute % 60]
            .map((n) => String(n).padStart(2, '0'))
            .join(':');
         progress(
            id,
            build.revision,
            'Vista en primera persona a las ' + time + ' con ' + weather[climate.weather] + '.',
            'review'
         );
      }
      const details = {
         id,
         revision: build.revision,
         previewId: token,
         view: 'perspective',
         modelOnly,
         camera: eye,
         climate,
         version: build.version,
      };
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
const zoneId = placeId
   .optional()
   .describe('Zone ID from get_map. Limits the result to that zone in absolute coordinates.');

/**
 * Crop resolved blocks and decorative feet together, retaining project coordinates.
 * @param build Saved or proposed geometry.
 * @param throughY Inclusive upper layer, independent of the project's lowest block.
 * @param area Optional normalized inclusive region intersected with the layer cut.
 * @returns A compact selection, or the original geometry for a full view.
 */
function section(build: Blueprint, throughY?: number, area?: ReturnType<typeof box>): Blueprint {
   if (!area && throughY === undefined) return build;
   const top = Math.min(throughY ?? Infinity, area?.y1 ?? Infinity);

   /** Test a block or fractional feet position against the same half-open bounds.
    * @param position Project coordinates, optionally followed by a palette index.
    * @returns Whether the cell is visible in this section.
    */
   function visible([x, y, z]: [number, number, number, number?]): boolean {
      return (
         y < top + 1 &&
         (!area ||
            (x >= area.x0 && x < area.x1 + 1 && y >= area.y0 && z >= area.z0 && z < area.z1 + 1))
      );
   }
   const blocks = build.blocks.filter(visible);
   const selected: Blueprint = build.world
      ? { blocks, palette: build.palette }
      : new Grid({ blocks, palette: build.palette }).compact();
   selected.entities = build.entities?.filter(({ position }) => visible(position));
   selected.workshop = build.workshop;
   return selected;
}

/**
 * Inspect the most relevant spaces without hiding diagnostics if rendering fails.
 * @param checked Geometry and diagnostics for the same revision.
 * @param checked.build Project being checked.
 * @param checked.support Placement support checked on effective block states.
 * @param checked.report Access, enclosure, material, placement, light and furnishing findings.
 * @param previewId Identifier for an unsaved draft, omitted for the saved project.
 * @param cutaway Whether the client wants a visual floor check.
 * @param walkthrough Maximum number of automatic player-height views or a four-panel tour.
 * @returns Presence, layer reference, bounded report and optional labeled images of the interior.
 */
function reviewResult(
   { build, report, support }: ReturnType<typeof reviewProject>,
   previewId: string | undefined,
   cutaway: boolean,
   walkthrough: number | 'tour'
): CallToolResult {
   const { access } = report;
   const result: CallToolResult = {
      content: [
         {
            type: 'text',
            text: JSON.stringify({
               id: build.id,
               live: presence(build.id, build.revision),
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
   if (walkthrough === 'tour' && (build.blocks.length || build.entities?.length)) {
      try {
         const { panels, data } = tour(scene(build), build.version, tourCameras(report.viewpoints));
         result.content.push(
            {
               type: 'text',
               text: JSON.stringify({
                  order: 'top left, top right, bottom left, bottom right',
                  panels,
               }),
            },
            { type: 'image', mimeType: 'image/png', data }
         );
      } catch (error) {
         result.content.push(
            {
               type: 'text',
               text: 'Tour unavailable. Use individual views for the affected spaces.',
            },
            ...failure(error).content
         );
      }
   }
   const day =
      walkthrough === 'tour'
         ? []
         : report.viewpoints.filter(({ reason }) => reason !== 'night').slice(0, walkthrough);
   for (const camera of day) {
      try {
         const data = render(scene(build), build.version, 'southeast', undefined, camera);
         result.content.push(
            { type: 'text', text: JSON.stringify({ view: 'perspective', camera, minute: 720 }) },
            { type: 'image', mimeType: 'image/png', data }
         );
      } catch (error) {
         result.content.push(
            {
               type: 'text',
               text:
                  'View unavailable at [' +
                  camera.from.join(',') +
                  ']. Try view_first_person nearby.',
            },
            ...failure(error).content
         );
      }
   }
   if (!cutaway || !build.blocks.length) return result;
   const target = access.destinations?.find(({ status }) => status !== 'reachable');
   const focus = !target && !access.lowFixtures.length ? report.designChecks[0]?.at : undefined;
   const openSide =
      report.furnishing.issues.find(({ at }) => at.every((value, i) => value === focus?.[i]))
         ?.openSide ?? 0;
   const radius = Math.min(32, Math.max(12, openSide + 3));
   const y = target
      ? target.at[1] + 1
      : (access.lowFixtures[0]?.at[1] ??
        (focus?.[1] ??
           report.furnishing.issues[0]?.at[1] ??
           access.examples[0]?.at[1] ??
           access.levels[0] ??
           access.origin?.[1] ??
           bounds(build.blocks).min[1]) + 1);
   try {
      const cut = Math.min(y, build.layers?.maxY ?? MAX_COORD);
      const area =
         focus &&
         box(
            [focus[0] - radius, focus[1] - 2, focus[2] - radius],
            [focus[0] + radius, cut, focus[2] + radius]
         );
      const data = render(scene(build, cut, area), build.version, 'top');
      if (previewId && area) recordInspection(previewId, area, true);
      result.content.push(
         {
            type: 'text',
            text:
               'Top cutaway through Y=' +
               cut +
               (focus ? ' around [' + focus.join(',') + '] (' + radius + ' blocks each way)' : '') +
               ', north up. Use render_project with throughY for other floors.',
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
 * Register inspections, design checks and guidance with project-specific audience hints.
 * @param server Host for handlers receiving a project, optional preview, route, material checks, camera options, offset, cut, positions and region.
 * @returns Nothing.
 */
export function registerInspection(server: McpServer): void {
   server.registerTool(
      'review_project',
      {
         description:
            'Review the complete draft before commit_preview. Check routes, materials, openings, rotations, motifs, clearance, pairs, supports and furnishings. Includes player views and a cutaway. Inspect designChecks. Explicit routes can cross solid biome map terrain without jumping. lighting.paths reports steps outside the model light field as unchecked. Geometry and block light are estimates.',
         annotations: query,
         inputSchema: z.strictObject({
            id,
            previewId: previewId.optional(),
            materialChecks: materialChecks
               .optional()
               .describe(
                  'Verify material families from plan_palette. These explicit requirements must pass before commit_preview. Each list replaces earlier targets on this draft and persists across refinements. Use [] to clear, resupply when reviewing saved blocks.'
               ),
            walkthrough: z
               .union([z.int().min(0).max(3), z.literal('tour')])
               .optional()
               .describe(
                  'Use "tour" for one overview, room, circulation and night sheet with exterior fallbacks. Or request 0–3 full-size player views. Defaults to one with cutaway, zero otherwise.'
               ),
            route: z
               .strictObject({
                  entrance: stop.describe(
                     'Standing cell or point ID at the actual entrance, one block above the supporting floor.'
                  ),
                  destinations: z
                     .array(stop)
                     .min(1)
                     .max(32)
                     .describe(
                        'Standing cells or point IDs on each intended floor, inside rooms and beside important furniture.'
                     ),
               })
               .optional()
               .describe(
                  'Each supplied route replaces the previous one and persists through draft refinements. Without any route an origin is inferred. Map points are checked only when supplied.'
               ),
            cutaway: z
               .boolean()
               .optional()
               .describe(
                  'Include an automatic top cutaway by default. Disable for text-only clients.'
               ),
         }),
      },
      ({ id, previewId, route, materialChecks, cutaway = true, walkthrough }) => {
         try {
            return reviewResult(
               reviewProject(id, previewId, route, materialChecks),
               previewId,
               cutaway,
               walkthrough ?? (cutaway ? 1 : 0)
            );
         } catch (error) {
            return failure(error);
         }
      }
   );
   server.registerTool(
      'inspect_project',
      {
         description:
            'Inspect a saved project or draft. Returns revision, bounds, layers, entities, support and up to 100 material states per page. Workshop materials include their pinned model reference and name. Reuse the state string to preserve rotation. Follow nextOffset for more states. Use zone for local bounds and materials, get_map for places and read_region for exact cells.',
         annotations: query,
         inputSchema: { id, offset, previewId: previewId.optional(), zone: zoneId },
      },
      ({ id, offset = 0, previewId, zone }) =>
         reply(() => {
            const summary = inspect(id, offset, previewId, zone);
            const live = presence(id, summary.revision);
            if (offset || previewId || zone) return { ...summary, live };
            const guide = summary.count
               ? 'For requested edits, start with report_activity using this ID and revision. Update this project in place. For a substantial redesign read get_design_guide. Use review_project to check the current layout.'
               : 'For design work load get_design_guide if needed. Keep this ID and revision.';
            const next =
               summary.map?.zones || summary.map?.points
                  ? 'Use get_map to match existing places before editing. Keep their IDs and project coordinates.\n' +
                    guide
                  : guide;
            return { ...summary, live, next };
         })
   );
   server.registerTool(
      'inspect_terrain',
      {
         description:
            'Survey up to 128 X,Z columns in a world fragment. Defaults to the requested build location. Excludes model blocks. Returns top and bed (first block below fluid and aquatic plants) with absolute y, exact state and depth. Bed can be vegetation or player blocks. Check states before building supports.',
         annotations: query,
         inputSchema: z.strictObject({
            id,
            previewId: previewId.optional(),
            columns: z
               .array(
                  z
                     .array(z.int())
                     .length(2)
                     .pipe(z.tuple([z.int(), z.int()]))
               )
               .min(1)
               .max(128)
               .optional(),
            original: z
               .boolean()
               .optional()
               .describe('Ignore excavations and survey the stored source.'),
            throughY: z
               .int()
               .min(-64)
               .max(319)
               .optional()
               .describe('Start at this height to look beneath a roof or canopy.'),
         }),
      },
      ({ id, columns, previewId, original, throughY }) =>
         reply(() => terrainColumns(id, columns, previewId, original, throughY))
   );
   server.registerTool(
      'read_region',
      {
         description:
            'Use positions alone to check exact states including air at up to 64 cells or waypoint IDs. For an area use a zone or two inclusive corners and follow nextOffset. Each page contains up to 512 occupied [x,y,z,paletteIndex] with local indices. In terrain projects each page starts with modelCount authored blocks. Complete single-page area reads can satisfy designChecks.',
         annotations: query,
         inputSchema: {
            id,
            positions: z.array(stop).min(1).max(64).optional(),
            layer: z
               .enum(['scene', 'model', 'terrain', 'original'])
               .optional()
               .describe(
                  'Default scene includes construction over terrain. Model isolates exportable blocks. Terrain ignores the model and respects cuts. Original ignores both. Terrain-only reads do not satisfy model design checks.'
               ),
            zone: zoneId,
            from: point.optional(),
            to: point.optional(),
            offset,
            previewId: previewId.optional(),
         },
      },
      ({ id, from, to, offset, previewId, zone, positions, layer }) =>
         reply(() => region(id, from, to, offset, previewId, zone, positions, layer))
   );
   server.registerTool(
      'view_first_person',
      {
         description:
            'See inside the actual Minecraft build at player eye level. Returns a PNG with intact walls, roofs, stairs, windows and lighting. Use for interior views, stair landings, sightlines and weather checks. Pass feet and target coordinates or point IDs. Move or turn by calling again. No desktop control, open app or player movement needed.',
         annotations: query,
         inputSchema: perspective.extend({
            id,
            previewId: previewId.optional(),
            climate: conditions.optional(),
         }),
      },
      ({ id, previewId, climate, ...camera }) =>
         firstPerson(id, previewId, camera, climate ?? conditions.parse({}))
   );
   server.registerTool(
      'render_project',
      {
         description:
            'Request a textured PNG of the saved project or draft. Choose view for an overview or camera for a player perspective from coordinates or waypoints. Compare the same camera across climate settings. Keep full geometry for accurate indoor light. Use top cuts for layout. No changes to the player or project.',
         annotations: query,
         inputSchema: z.strictObject({
            id,
            previewId: previewId.optional(),
            modelOnly: z
               .boolean()
               .optional()
               .describe('Hide terrain to review only the construction that will be exported.'),
            camera: perspective
               .optional()
               .describe(
                  'Full-world perspective as in view_first_person. Omit view, zone, region and throughY.'
               ),
            climate: conditions
               .optional()
               .describe(
                  'Only for this image. Default clear noon, intensity 0.7, brightness 0.5. Perspective shows static precipitation.'
               ),
            view: view
               .optional()
               .describe(
                  'Camera location looking inward. Default southeast (+X,+Z). Top has north up.'
               ),
            throughY: z
               .int()
               .min(MIN_COORD)
               .max(MAX_COORD)
               .optional()
               .describe(
                  'Show everything up to and including this Y, intersected with a region or zone if supplied.'
               ),
            zone: zoneId,
            region: corners
               .optional()
               .describe('Frame only these inclusive corners. Set a low upper Y to see inside.'),
         }),
      },
      ({ id, previewId, view, camera, climate, throughY, region, zone, modelOnly = false }) => {
         try {
            if (camera) {
               if (view || region || zone || throughY !== undefined)
                  throw new UserError(
                     'Usa camera sin view, region, zone ni throughY para conservar el entorno completo.'
                  );
               return firstPerson(
                  id,
                  previewId,
                  camera,
                  climate ?? conditions.parse({}),
                  modelOnly
               );
            }
            const build = inspectBuild(id, previewId);
            const { layers } = build;
            if (
               layers &&
               throughY !== undefined &&
               (throughY < layers.minY || throughY > layers.maxY)
            )
               throw new UserError(
                  `El corte debe estar entre Y ${layers.minY} y Y ${layers.maxY}.`
               );
            if (zone && region) throw new UserError('Elige una zona o una región para la vista.');
            const angle = view ?? 'southeast';
            const area = zone ? findZone(build.map, zone) : region;
            const scope = area && box(area.from, area.to);
            const selection = section(build, throughY, scope);
            const details = {
               id,
               revision: build.revision,
               layers: build.layers,
               previewId,
               zone,
               view: angle,
               modelOnly,
               climate,
               throughY,
               count: selection.blocks.length,
               entities: selection.entities?.length ?? 0,
               ...bounds(selection.blocks),
            };
            const visible = build.world && !modelOnly ? scene(build, throughY, scope) : selection;
            const data = render(visible, build.version, angle, climate);
            if (previewId) {
               if (scope || throughY !== undefined) {
                  const frame =
                     scope ??
                     box([MIN_COORD, MIN_COORD, MIN_COORD], [MAX_COORD, MAX_COORD, MAX_COORD]);
                  recordInspection(
                     previewId,
                     { ...frame, y1: Math.min(frame.y1, throughY ?? Infinity) },
                     true
                  );
               }
               progress(
                  id,
                  build.revision,
                  throughY !== undefined
                     ? 'Corte generado hasta la capa Y ' + throughY + '.'
                     : area
                       ? 'Vista de detalle generada para revisar la zona.'
                       : 'Vista general generada para revisar el conjunto.',
                  'review'
               );
            }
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
