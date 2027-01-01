import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import type { z } from 'zod';

import type { LiveActivity } from '../../../shared/live.ts';
import { type box, cellKey, emptyMap, inside } from '../../../shared/map.ts';
import type { Build, Point } from '../../../shared/types.ts';
import { installation } from '../../game/resources/installations.ts';
import { finishActivity, presence, progress, showBatch } from '../../live/session.ts';
import { mcpBuild } from '../../mcp-build.ts';
import { groundFor } from '../../world/storage.ts';
import type { Route } from '../inspection/access.ts';
import { type Blueprint, bounds } from '../geometry.ts';
import { Grid } from '../grid.ts';
import { save } from '../projects/history.ts';
import { UserError } from '../limits.ts';
import {
   findZone,
   type mapChanges,
   mapHeightWarnings,
   parseMap,
   resolvePoint,
} from './map-schema.ts';
import { agentPlaceIds, mergePlaces } from './maps.ts';
import type { MaterialChecks } from '../inspection/material-review.ts';
import { apply, type operations } from './operations.ts';
import { project, read, stored } from '../projects/queries.ts';
import { resolveBuild } from './resolve.ts';
import { guidance, review } from '../inspection/review.ts';
import { reviewSupport } from '../inspection/support.ts';
import { usedWorkshop } from './workshop.ts';

type Stops = { entrance: Point | string; destinations: (Point | string)[] };
type Preview = {
   token: string;
   build: Build;
   seed: Blueprint;
   support: ReturnType<typeof reviewSupport>;
   writes: number;
   report: ReturnType<typeof review>;
   stops?: Stops;
   materialChecks?: MaterialChecks;
   pointsChanged?: boolean;
   inspected: Set<number>;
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

/** Track which flagged locations a client received in a cutaway or complete region read.
 * @param token Private token for the current geometry.
 * @param area Inclusive bounds of the successful inspection.
 * @param visual Whether a roof or upper floor could hide the target in the returned image.
 * @returns Nothing. Point-only edits keep the evidence, new block batches reset it.
 */
export function recordInspection(
   token: string,
   area: ReturnType<typeof box>,
   visual: boolean
): void {
   if (latest?.token !== token) return;
   for (const { at, reason } of latest.report.designChecks) {
      if (!inside(area, ...at)) continue;
      if (reason !== 'detachedLight' && area.y0 >= at[1]) continue;
      if (visual && area.y1 > at[1] + 1) continue;
      latest.inspected.add(cellKey(...at));
   }
}

/** Resolve named stops against the current draft while keeping explicit coordinates fixed.
 * @param map Effective project map, absent before the first waypoint.
 * @param stops Original route references from the latest explicit review.
 * @param stops.entrance Foot position or waypoint ID at the start.
 * @param stops.destinations Foot positions or waypoint IDs to reach.
 * @returns Current foot coordinates, or undefined for automatic route discovery.
 */
function routeFor(map: Build['map'], stops?: Stops): Route | undefined {
   return (
      stops && {
         entrance: resolvePoint(map, stops.entrance),
         destinations: stops.destinations.map((stop) => resolvePoint(map, stop)),
      }
   );
}

/** Stage waypoint additions and moves on the active block draft without publishing a revision.
 * @param id Project holding the draft.
 * @param revision Expected saved revision.
 * @param token Latest private preview ID.
 * @param points Ordered waypoint definitions or coordinate-only moves.
 * @returns Effective counts, warnings and the token to use for subsequent draft calls.
 */
export function stagePoints(
   id: string,
   revision: number,
   token: string,
   points: NonNullable<z.infer<typeof mapChanges>['points']>
) {
   const draft = preview(id, token);
   const { build, seed } = draft;
   if (build.revision !== revision)
      throw new UserError('La revisión no coincide con la vista previa.');
   const current = seed.map ?? emptyMap;
   const map = parseMap(mergePlaces(current, { points }));
   const changed = JSON.stringify(map.points) !== JSON.stringify(current.points);
   if (changed) {
      const creators = agentPlaceIds(map, 'mcp', current, seed.agentPlaces);
      const route = routeFor(map, draft.stops);
      const report =
         route && JSON.stringify(route) !== JSON.stringify(routeFor(current, draft.stops))
            ? review({ ...build, map }, route, draft.materialChecks)
            : draft.report;
      draft.token = randomUUID();
      draft.report = report;
      draft.reviewed = false;
      draft.pointsChanged = true;
      build.map = seed.map = map;
      seed.agentPlaces = creators;
   }
   return {
      saved: false,
      changed,
      revision,
      previewId: draft.token,
      points: map.points.length,
      zones: map.zones.length,
      heightWarnings: mapHeightWarnings(map, build.layers),
      live: changed
         ? progress(id, revision, 'Puntos de recorrido actualizados en el borrador.', 'planning')
         : presence(id, revision),
      next: 'Keep this previewId and base revision. Check get_map with previewId and review_project with point IDs before commit_preview.',
   };
}

/**
 * Inspect a saved project or record a final check against the exact active draft.
 * @param id Project identifier.
 * @param token Optional identifier of the draft to check.
 * @param stops Optional walking requirements, retained through subsequent refinements.
 * @param stops.entrance Foot position or point ID at the entry.
 * @param stops.destinations Foot positions or point IDs to reach from the entrance.
 * @param checks Optional replacement material requirements retained for this draft only.
 * @returns Geometry and diagnostics, announcing a completed review for the active draft.
 */
export function reviewProject(id: string, token?: string, stops?: Stops, checks?: MaterialChecks) {
   const draft = token ? preview(id, token) : undefined;
   const build = draft?.build ?? read(id);
   const route = routeFor(build.map, stops ?? draft?.stops);
   if (!draft) {
      bounds(build.blocks);
      return {
         build,
         support: reviewSupport(build.version, build),
         report: review(build, route, checks),
      };
   }
   if (
      (stops && !isDeepStrictEqual(stops, draft.stops)) ||
      (checks && !isDeepStrictEqual(checks, draft.materialChecks))
   ) {
      const targets = checks ?? draft.materialChecks;
      draft.report = review(draft.build, route, targets);
      draft.stops = stops ?? draft.stops;
      draft.materialChecks = targets;
   }
   draft.reviewed = true;
   const { access, designChecks, failedRoute, materials } = draft.report;
   let routeStatus = 'Recorrido estimado.';
   if (failedRoute) routeStatus = 'Hay destinos sin acceso.';
   else if (access.destinations) {
      const count = access.destinations.length;
      routeStatus = count === 1 ? 'Un destino accesible.' : count + ' destinos accesibles.';
   }
   const findings = materials.checks.some(({ passed }) => !passed)
      ? 'Quedan materiales por corregir.'
      : designChecks.length === 1
        ? 'Queda una zona o luz por revisar.'
        : designChecks.length
          ? 'Quedan ' + designChecks.length + ' zonas o luces por revisar.'
          : 'Se comprobaron los interiores y las luces.';
   progress(id, build.revision, routeStatus + ' ' + findings, 'review');
   return { build: draft.build, support: draft.support, report: draft.report };
}

/**
 * Read back the saved revision and compare the effective scene with the inspected draft.
 * @param draft Reviewed geometry in snapshot order. JSON metadata omits undefined optional fields.
 * @param revision Expected saved revision, including any concurrent change check.
 * @returns False on a mismatch or failed read, without suggesting the write itself failed.
 */
function matchesSaved(draft: Build, revision: number): boolean {
   try {
      const saved = read(draft.id);
      return (
         saved.revision === revision &&
         saved.version === draft.version &&
         isDeepStrictEqual(saved.layers, draft.layers) &&
         isDeepStrictEqual(saved.excavated, draft.excavated) &&
         JSON.stringify(saved.map) === JSON.stringify(draft.map) &&
         JSON.stringify(saved.entities) === JSON.stringify(draft.entities) &&
         isDeepStrictEqual(saved.workshop, draft.workshop) &&
         saved.blocks.length === draft.blocks.length &&
         saved.blocks.every(([x, y, z, state], i) => {
            const [a, b, c, index] = draft.blocks[i];
            return x === a && y === b && z === c && saved.palette[state] === draft.palette[index];
         })
      );
   } catch {
      return false;
   }
}

/**
 * Publish a reviewed draft as one undoable edit without resending its operations.
 * @param id Target project identifier.
 * @param revision Expected base revision, checked again inside the write transaction.
 * @param token Identifier of the reviewed preview.
 * @param intentional Locations kept by design after inspection, with their purpose. Never saved.
 * @param compact Omit repeated diagnostics after a verified review.
 * @returns Saved summary with layer reference, writes, readback status, diagnostics and presence.
 */
export function commitPreview(
   id: string,
   revision: number,
   token: string,
   intentional: { at: Point; purpose: string }[] = [],
   compact = false
) {
   const { build, seed, writes, support, report, reviewed, pointsChanged, inspected } = preview(
      id,
      token
   );
   if (revision !== build.revision)
      throw new UserError('La revisión no coincide con la vista previa.');
   const changed =
      writes > 0 ||
      (pointsChanged &&
         JSON.stringify(seed.map?.points) !== JSON.stringify(stored(id).map?.points));
   if (changed && !reviewed)
      throw new UserError(
         'Ejecuta review_project con el último previewId y revisa los recorridos y el interior antes de guardar.'
      );
   if (report.failedRoute)
      throw new UserError(
         'Hay destinos sin acceso. Corrige la construcción o las coordenadas de los pies y repite review_project.'
      );
   if (report.materials.checks.some(({ passed }) => !passed))
      throw new UserError(
         'Hay requisitos de material sin cumplir. Revisa materials.checks, corrige las zonas afectadas y repite review_project.'
      );
   if (writes && !project(id).count) {
      if (report.placement.errors.length)
         throw new UserError(
            'Corrige los errores de colocación de la construcción nueva indicados en placement.errors y repite review_project.'
         );
      const unseen = report.designChecks.filter(({ at }) => !inspected.has(cellKey(...at)));
      if (unseen.length)
         throw new UserError(
            'Falta inspeccionar ' +
               JSON.stringify(unseen) +
               '. Usa este previewId en render_project con throughY a la altura de at[1] + 1, o lee el entorno completo con read_region en una página. Incluye el suelo y corrige lo que falte antes de guardar.'
         );
      const kept = new Set(intentional.map(({ at }) => cellKey(...at)));
      const pending = report.designChecks.filter(({ at }) => !kept.has(cellKey(...at)));
      if (pending.length)
         throw new UserError(
            'Revisa estas zonas o luces en designChecks ' +
               JSON.stringify(pending) +
               '. Corrige los descuidos y repite review_project. Solo si el diseño lo requiere, indica cada excepción en intentional con at y purpose.'
         );
   }
   installation(build.version);
   if (changed && !writes) seed.guideRevision ??= build.snapshot;
   const result = changed ? save(id, revision, seed) : project(id);
   latest = undefined;
   finishActivity(id, changed ? result : undefined);
   const verified =
      result.revision === revision + (changed ? 1 : 0) && matchesSaved(build, result.revision);
   return {
      live: presence(id, result.revision),
      saved: !!changed,
      writes,
      project: { ...result, layers: build.layers },
      support,
      verified,
      next: !verified
         ? 'Readback did not confirm the draft. Inspect the current revision and repeat affected checks without previewId before any further write. Do not retry this commit.'
         : reviewed
           ? 'Saved scene matches the reviewed draft. Reuse its checks and views. No further verification needed.'
           : guidance(report, 'saved'),
      review: compact && verified && reviewed ? undefined : report,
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
 * @param compact Return only immediate draft issues until the full review.
 * @returns Diagnostics and summary, presence and any resolved batch scope.
 */
export function edit(
   id: string,
   revision: number,
   edits: z.infer<typeof operations>,
   dryRun: boolean,
   token?: string,
   zone?: string,
   origin?: string,
   activity?: LiveActivity,
   compact = false
) {
   if (token !== undefined && !dryRun)
      throw new UserError(
         'Usa dryRun para refinar la vista previa o commit_preview para guardarla.'
      );
   const base = token === undefined ? undefined : preview(id, token);
   const {
      blocks,
      palette,
      inputs,
      layers,
      entities,
      workshop: previousWorkshop,
      guideRevision,
      map,
      agentPlaces,
      excavated: previousCuts,
      ...info
   } = base ? { ...base.build, ...base.seed } : stored(id);
   if (revision !== info.revision)
      throw new UserError('La revisión cambió. Consulta inspect_project antes de editar.');
   installation(info.version);
   const area = zone === undefined ? undefined : findZone(map, zone);
   if (activity?.point) resolvePoint(map, activity.point);
   const anchor =
      origin === undefined
         ? undefined
         : (map?.zones.find((entry) => entry.id === origin)?.from ?? resolvePoint(map, origin));
   const ground = groundFor({ ...info, excavated: previousCuts });
   const grid = new Grid(
      { blocks, palette, inputs, layers, workshop: previousWorkshop },
      undefined,
      area,
      ground
   );
   const writes = apply(grid, info.version, edits, anchor);
   const updated = writes
      ? resolveBuild(
           info.version,
           { ...grid.compact(true), workshop: grid.workshop },
           false,
           ground
        )
      : { blocks, palette, inputs, guideRevision };
   const workshop = usedWorkshop(updated.palette, entities, grid.workshop);
   const { min, size } = bounds(updated.blocks);
   const builtWithMcp = writes ? mcpBuild : info.builtWithMcp;
   const excavated = ground?.excavated.size ? [...ground.excavated] : undefined;
   const seed = {
      ...updated,
      workshop,
      entities,
      layers,
      map,
      agentPlaces,
      builtWithMcp,
      excavated,
   };
   const proposed = { ...info, builtWithMcp, layers, count: updated.blocks.length, size };
   const effective =
      new Set(updated.palette).size === updated.palette.length
         ? { blocks: updated.blocks, palette: updated.palette }
         : new Grid(updated).compact();
   const build = {
      ...proposed,
      ...effective,
      workshop,
      entities,
      map,
      excavated,
      guideRevision: updated.guideRevision,
   };
   const support = reviewSupport(build.version, build);
   const report = review(build, routeFor(map, base?.stops), base?.materialChecks);
   const batch = zone || origin ? { zone, origin, anchor } : undefined;
   if (dryRun) {
      latest = {
         token: randomUUID(),
         build,
         seed,
         support,
         report,
         stops: base?.stops,
         materialChecks: base?.materialChecks,
         pointsChanged: base?.pointsChanged,
         inspected: new Set(),
         reviewed: false,
         writes: (base?.writes ?? 0) + writes,
      };
      showBatch(
         { blocks, palette, excavated: previousCuts },
         build,
         !!base,
         zone,
         origin,
         activity
      );
      return {
         live: presence(id, revision),
         saved: false,
         writes,
         batch,
         project: proposed,
         support,
         min,
         flatSpans: !compact && report.flatSpans.length ? report.flatSpans : undefined,
         previewId: latest.token,
         next:
            (compact
               ? 'Continue with this previewId. Run review_project when ready to inspect.'
               : guidance(report, 'draft')) +
            (batch
               ? ' Resupply zone and origin as needed on each batch. Neither is inherited.'
               : ''),
         review: compact
            ? {
                 placement: report.placement,
                 failedRoute: report.failedRoute,
                 failedMaterials: report.materials.checks.filter(({ passed }) => !passed),
                 designCheckCount: report.designChecks.length,
              }
            : report,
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
