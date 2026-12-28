import type { Build, Point } from '../../shared/types.ts';
import { indexSpace, type Space } from '../../src/scene/space.ts';
import { resources } from '../game/resources.ts';
import { parse, type State } from '../game/state.ts';
import { access, type Route } from './access.ts';
import type { Blueprint } from './geometry.ts';
import { lighting } from './lighting.ts';
import { placements } from './placement.ts';

type Span = { from: Point; to: Point; facing: string; state: string; width: number };

/**
 * Flag long single-state surfaces facing air for visual review, including interior walls.
 * @param build Validated snapshot with a compact palette.
 * @param space Optional existing occupancy index for this snapshot.
 * @returns The widest exposed four-block-high strip per horizontal axis, from eight blocks wide.
 */
export function flatSpans(build: Blueprint, space = indexSpace(build.blocks)): Span[] {
   const { at } = space;
   const spans: Span[] = [];
   for (const alongX of [true, false]) {
      const dx = alongX ? 1 : 0;
      const dz = alongX ? 0 : 1;
      let best: Span | undefined;
      for (const sign of [-1, 1]) {
         const nx = dz * sign;
         const nz = dx * sign;

         /**
          * Check one uninterrupted vertical segment on this plane.
          * @param x Eastward position.
          * @param y Bottom of the segment.
          * @param z Southward position.
          * @param state Required palette index.
          * @returns Whether all four cells match and face air.
          */
         function column(x: number, y: number, z: number, state: number): boolean {
            for (let h = y; h < y + 4; h++)
               if (at(x, h, z) !== state || at(x + nx, h, z + nz) !== -1) return false;
            return true;
         }

         for (const [x, y, z, state] of build.blocks) {
            if (!column(x, y, z, state) || column(x - dx, y, z - dz, state)) continue;
            let width = 1;
            while (column(x + dx * width, y, z + dz * width, state)) width++;
            if (width < 8 || (best && width <= best.width)) continue;
            best = {
               from: [x, y, z],
               to: [x + dx * (width - 1), y + 3, z + dz * (width - 1)],
               facing: nx < 0 ? 'west' : nx > 0 ? 'east' : nz < 0 ? 'north' : 'south',
               state: build.palette[state],
               width,
            };
         }
      }
      if (best) spans.push(best);
   }
   return spans;
}

/**
 * Identify functional or decorative anchors independently of wall and lighting materials.
 * @param state Resolved Java palette entry.
 * @returns Whether this block suggests a furnished space.
 */
function furnishing({ id }: State): boolean {
   return (
      id.startsWith('potted_') ||
      /(?:^|_)(?:bed|chest|barrel|bookshelf|table|lectern|furnace|smoker|anvil|loom|grindstone|stonecutter|brewing_stand|cauldron|flower_pot|decorated_pot|jukebox|cake|bell|beehive)$/.test(
         id
      )
   );
}

/**
 * Find repeated furnishing arrangements by comparing offsets around separated anchors.
 * @param build Complete snapshot with palette references.
 * @param space Shared block lookup.
 * @param states Java palette in snapshot order.
 * @param furniture Per-state flags for useful objects.
 * @returns Bounded examples of repeated groups, with a coverage indicator for dense builds.
 */
function arrangements(build: Build, space: Space, states: State[], furniture: boolean[]) {
   const groups = new Map<string, { anchor: string; examples: Point[] }>();
   const anchors = states.map(({ fields }, i) => furniture[i] && fields.part !== 'head');
   let count = 0;
   for (const [x, y, z, i] of build.blocks) {
      if (!anchors[i] || ++count > 4096) continue;
      const parts: string[] = [];
      for (let dx = -2; dx <= 2; dx++) {
         for (let dz = -2; dz <= 2; dz++) {
            const id = space.at(x + dx, y, z + dz);
            if (anchors[id]) parts.push(dx + ',' + dz + ',' + states[id].id);
         }
      }
      if (parts.length < 2) continue;
      const key = parts.join('|');
      const group = groups.get(key) ?? { anchor: states[i].id, examples: [] };
      if (
         group.examples.length < 5 &&
         group.examples.every(
            ([a, b, c]) => Math.abs(x - a) + Math.abs(y - b) + Math.abs(z - c) >= 5
         )
      )
         group.examples.push([x, y, z]);
      groups.set(key, group);
   }
   const repeated = [];
   const seen = new Set<string>();
   for (const group of groups.values()) {
      if (group.examples.length < 3 || seen.has(group.anchor)) continue;
      repeated.push(group);
      seen.add(group.anchor);
      if (repeated.length === 4) break;
   }
   return { count, sampled: count > 4096, repeated };
}

/**
 * Audit a revision or draft using its own terrain reference and resolved placements.
 * @param build Complete validated snapshot.
 * @param route Optional checks for the intended use of specific rooms.
 * @param route.entrance Foot position on the approach.
 * @param route.destinations Foot positions that must be reachable from the approach.
 * @returns Block placement errors, route checks and advisory observations with repair locations.
 */
export function review(build: Build, route?: Route) {
   const assets = resources(build.version);
   const states = build.palette.map((state) => parse(assets, state));
   const space = indexSpace(build.blocks, 0, build.layers);
   const furniture = states.map(furnishing);
   const walk = access(build, space, states, furniture, route);
   const placement = placements(build, space, states, walk.reachable, walk.coveredAt);
   const light = lighting(build, space, walk.floors, states, walk.coveredAt);
   const decor = arrangements(build, space, states, furniture);
   const failedRoute =
      walk.report.destinations?.some((destination) => destination.status !== 'reachable') ?? false;
   return {
      failedRoute,
      designChecks: [
         ...walk.issues
            .filter(
               ({ floorCells, openSide, reason }) =>
                  floorCells >= 64 && openSide >= 6 && reason !== 'tall'
            )
            .map(({ at, reason }) => ({ at, reason })),
         ...light.detachedExamples.map((at) => ({ at, reason: 'detachedLight' })),
      ],
      access: walk.report,
      placement,
      lighting: light,
      furnishing: {
         ...decor,
         possiblyBare: walk.empty.slice(0, 5).map((area) => area.at),
         needsReview: walk.issues.length > 0,
         issues: walk.issues,
      },
      flatSpans: flatSpans(build, space),
   };
}

/**
 * Summarize actionable diagnostics without sending the design workflow on routine operations.
 * @param report Measurements for this draft or revision.
 * @param stage Whether the caller edited, reviewed, saved or checked the saved geometry.
 * @returns A compact list of relevant checks and the next operation.
 */
export function guidance(
   report: ReturnType<typeof review>,
   stage: 'draft' | 'review' | 'saved' | 'verified'
): string {
   const { access, furnishing, lighting, placement } = report;
   const checks: string[] = [];
   if (report.failedRoute) checks.push('Resolve failed routes and recheck the same destinations.');
   if (placement.errors.length)
      checks.push('Check placement.errors for invalid pairs or supports.');
   if (access.obstructed || access.low) checks.push('Check clearance at access.lowFixtures.');
   if (lighting.detached)
      checks.push(
         'Inspect lighting.detachedExamples for floating lights. Recess or suspend them from visible supports.'
      );
   const first = furnishing.issues[0];
   if (first) {
      const empty = furnishing.issues.filter(({ reason }) => reason === 'empty').length;
      checks.push(
         'Inspect furnishing.issues (' +
            furnishing.issues.length +
            ' flagged, ' +
            empty +
            ' possibly empty), starting near [' +
            first.at.join(',') +
            ']. openSide measures clear square width. Check the perimeter, upper walls and uses at player scale. A reachable room can still be unfinished.'
      );
   }
   if (furnishing.repeated.length) checks.push('Check furnishing.repeated for unintended copies.');
   if (report.flatSpans.some(({ width }) => width >= 12))
      checks.push('Check flatSpans from both sides for unfinished walls and unscaled facades.');
   if (lighting.dark || lighting.dim)
      checks.push(
         'Check lighting.examples (' +
            lighting.dark +
            ' dark, ' +
            lighting.dim +
            ' dim, estimated).'
      );
   if (access.inferred && access.levels.length)
      checks.push('For buildings supply a route with the actual entrance and destinations.');
   if (stage === 'draft')
      checks.push(
         'Run render_project and review_project on this previewId. For buildings use view_first_person inside rooms and at stair landings. Check lighting with climate.minute=0. Refine with dryRun:true and the same previewId.'
      );
   if (stage === 'review') {
      if (report.designChecks.length)
         checks.push(
            'Inspect each designChecks location on this previewId. The automatic close cutaway counts. For other targets include the floor and use render_project throughY at target Y + 1 or a small read_region fitting one page. Correct omissions first. For new builds commit_preview needs intentional entries only for remaining deliberate features.'
         );
      checks.push('Review any refinement again before commit_preview.');
   }
   if (stage === 'saved')
      checks.push(
         'Verify this saved revision with review_project and render_project without previewId.'
      );
   return checks.join(' ');
}
