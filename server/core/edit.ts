import { randomUUID } from 'node:crypto';

import type { z } from 'zod';

import type { LiveActivity } from '../../shared/live.ts';
import type { Build, Point } from '../../shared/types.ts';
import { committed, presence, reviewed as showReview, showBatch } from '../live/session.ts';
import type { Route } from './access.ts';
import { type Blueprint, bounds } from './geometry.ts';
import { Grid } from './grid.ts';
import { save } from './history.ts';
import { dataVersion } from './index.ts';
import { UserError } from './limits.ts';
import { findZone, resolvePoint } from './map-schema.ts';
import { apply, type operations } from './operations.ts';
import { project, read, stored } from './queries.ts';
import { resolveBuild } from './resolve.ts';
import { guidance, review } from './review.ts';
import { reviewSupport } from './support.ts';

type Preview = {
   token: string;
   build: Build;
   seed: Blueprint;
   support: ReturnType<typeof reviewSupport>;
   writes: number;
   report: ReturnType<typeof review>;
   route?: Route;
   reviewed: boolean;
};
let latest: Preview | undefined;

/**
 * Resolve the session's one active draft and reject stale or unrelated previews.
 * @param id Target project identifier.
 * @param token Opaque identifier issued by the latest successful dry run.
 * @returns The proposed snapshot and cumulative write count against its base revision.
 */
function preview(id: string, token: string): Preview {
   if (!latest || token !== latest.token || latest.build.id !== id)
      throw new UserError('La vista previa ya no está disponible. Vuelve a usar dryRun.');
   if (project(id).revision !== latest.build.revision)
      throw new UserError(
         'El proyecto cambió. Consulta inspect_project y prepara otra vista previa.'
      );
   return latest;
}

/**
 * Resolve saved geometry by default, or the specified unsaved draft.
 * @param id Target project identifier.
 * @param token Optional preview identifier for this session.
 * @returns A read-only snapshot by convention, retaining the base revision for drafts.
 */
export function inspectBuild(id: string, token?: string): Build {
   return token === undefined ? read(id) : preview(id, token).build;
}

/**
 * Inspect a saved project or record a final check against the exact active draft.
 * @param id Project identifier.
 * @param token Optional identifier of the draft to check.
 * @param stops Optional walking requirements, retained through subsequent refinements.
 * @param stops.entrance Foot position or point ID at the entry.
 * @param stops.destinations Foot positions or point IDs to reach from the entrance.
 * @returns Geometry and diagnostics, announcing a completed review for the active draft.
 */
export function reviewProject(
   id: string,
   token?: string,
   stops?: { entrance: Point | string; destinations: (Point | string)[] }
) {
   const draft = token ? preview(id, token) : undefined;
   const build = draft?.build ?? read(id);
   const route = stops && {
      entrance: resolvePoint(build.map, stops.entrance),
      destinations: stops.destinations.map((stop) => resolvePoint(build.map, stop)),
   };
   if (!draft) {
      bounds(build.blocks);
      return { build, support: reviewSupport(build.version, build), report: review(build, route) };
   }
   if (route) {
      draft.report = review(draft.build, route);
      draft.route = route;
   }
   draft.reviewed = true;
   showReview(draft.build);
   return { build: draft.build, support: draft.support, report: draft.report };
}

/**
 * Publish a reviewed draft as one undoable edit without resending its operations.
 * @param id Target project identifier.
 * @param revision Expected base revision, checked again inside the write transaction.
 * @param token Identifier of the reviewed preview.
 * @returns The saved summary with its layer reference, cumulative writes, diagnostics and presence.
 */
export function commitPreview(id: string, revision: number, token: string) {
   const { build, seed, writes, support, report, reviewed } = preview(id, token);
   if (revision !== build.revision)
      throw new UserError('La revisión no coincide con la vista previa.');
   if (writes && !reviewed)
      throw new UserError(
         'Ejecuta review_project con el último previewId y revisa los recorridos y el interior antes de guardar.'
      );
   if (report.failedRoute)
      throw new UserError(
         'Hay destinos sin acceso. Corrige la construcción o las coordenadas de los pies y repite review_project.'
      );
   if (report.placement.errors.length && !project(id).count)
      throw new UserError(
         'Corrige los errores de colocación de la construcción nueva indicados en placement.errors y repite review_project.'
      );
   dataVersion(build.version);
   const result = writes ? save(id, revision, seed) : project(id);
   latest = undefined;
   committed(writes ? result : undefined);
   return {
      live: presence(id, result.revision),
      saved: writes > 0,
      writes,
      project: { ...result, layers: build.layers },
      support,
      next: guidance(report, 'saved'),
      review: report,
   };
}

/**
 * Preview or publish a revision-checked block batch while retaining map authorship.
 * @param id Target project identifier.
 * @param revision Last revision observed by the agent.
 * @param edits Ordered operations to validate and apply.
 * @param dryRun Return the proposed dimensions without writing a snapshot.
 * @param token Optional preview to refine in another dry run.
 * @param zone Optional saved zone restricting all authored writes in this batch.
 * @param origin Optional point ID or zone ID for relative edit coordinates.
 * @param activity Optional public stage description for observers.
 * @param activity.phase Building stage for this batch.
 * @param activity.message Short plain text for the player.
 * @param activity.point Existing waypoint ID without automatic navigation.
 * @returns Whole-project diagnostics and summary, presence and any resolved batch scope.
 */
export function edit(
   id: string,
   revision: number,
   edits: z.infer<typeof operations>,
   dryRun: boolean,
   token?: string,
   zone?: string,
   origin?: string,
   activity?: LiveActivity
) {
   if (token !== undefined && !dryRun)
      throw new UserError(
         'Usa dryRun para refinar la vista previa o commit_preview para guardarla.'
      );
   const base = token === undefined ? undefined : preview(id, token);
   const { blocks, palette, inputs, layers, entities, guideRevision, map, agentPlaces, ...info } =
      base ? { ...base.build, ...base.seed } : stored(id);
   if (revision !== info.revision)
      throw new UserError('La revisión cambió. Consulta inspect_project antes de editar.');
   dataVersion(info.version);
   const area = zone === undefined ? undefined : findZone(map, zone);
   if (activity?.point) resolvePoint(map, activity.point);
   const anchor =
      origin === undefined
         ? undefined
         : (map?.zones.find((entry) => entry.id === origin)?.from ?? resolvePoint(map, origin));
   const grid = new Grid({ blocks, palette, inputs, layers }, undefined, area);
   const writes = apply(grid, info.version, edits, anchor);
   const updated = writes
      ? resolveBuild(info.version, grid.compact(true))
      : { blocks, palette, inputs, guideRevision };
   const { min, size } = bounds(updated.blocks);
   const seed = { ...updated, entities, layers, map, agentPlaces };
   const proposed = { ...info, layers, count: updated.blocks.length, size };
   const effective =
      new Set(updated.palette).size === updated.palette.length
         ? { blocks: updated.blocks, palette: updated.palette }
         : new Grid(updated).compact();
   const build = { ...proposed, ...effective, entities, map, guideRevision: updated.guideRevision };
   const support = reviewSupport(build.version, build);
   const report = review(build, base?.route);
   const batch = zone || origin ? { zone, origin, anchor } : undefined;
   if (dryRun) {
      latest = {
         token: randomUUID(),
         build,
         seed,
         support,
         report,
         route: base?.route,
         reviewed: false,
         writes: (base?.writes ?? 0) + writes,
      };
      showBatch({ blocks, palette }, build, !!base, zone, origin, activity);
      return {
         live: presence(id, revision),
         saved: false,
         writes,
         batch,
         project: proposed,
         support,
         min,
         flatSpans: report.flatSpans.length ? report.flatSpans : undefined,
         previewId: latest.token,
         next:
            guidance(report, 'draft') +
            (batch
               ? ' Resupply zone and origin as needed on each batch. Neither is inherited.'
               : ''),
         review: report,
      };
   }
   const result = writes ? { ...save(id, revision, seed), layers } : proposed;
   return {
      live: presence(id, result.revision),
      saved: !!writes,
      writes,
      batch,
      project: result,
      support,
      next: guidance(report, 'saved'),
      review: report,
   };
}
