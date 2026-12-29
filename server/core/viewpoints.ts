import type { Build, Point } from '../../shared/types.ts';
import type { Space } from '../../src/scene/space.ts';
import type { State } from '../game/state.ts';
import type { access } from './access.ts';
import type { enclosure } from './enclosure.ts';
import { MAX_COORD } from './limits.ts';
import { direction } from './placement.ts';

type Viewpoint = { reason: string; from: Point; target: Point };

/**
 * Aim along a clear eye-level sightline from a standing position, favoring the longest view.
 * @param space Complete occupied geometry.
 * @param from Feet cell of an interior or route stop.
 * @returns A target near the far wall, or undefined for a blocked or cramped camera.
 */
function across(space: Space, [x, y, z]: Point): Point | undefined {
   if (y >= MAX_COORD || space.at(x, y + 1, z) >= 0) return;
   let target: Point | undefined;
   let longest = 1;
   for (const [dx, dz] of [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
   ]) {
      for (let i = 1; i <= 14; i++) {
         const u = x + dx * i,
            w = z + dz * i;
         if (space.at(u, y + 1, w) >= 0 || space.at(u, y - 1, w) < 0) break;
         if (i > longest) {
            longest = i;
            target = [u, y + 1, w];
         }
      }
   }
   return target;
}

/**
 * Pick reproducible player-height cameras for the current geometry, without changing the viewer.
 * @param build Project or draft in absolute coordinates.
 * @param space Occupancy lookup for the same snapshot.
 * @param states Effective block states in palette order.
 * @param walk Shared access and floor analysis.
 * @param shell Openings and orientation findings from the same review.
 * @returns Up to eight distinct eye-level checks, prioritizing missing walls and occupied floors.
 */
export function viewpoints(
   build: Build,
   space: Space,
   states: State[],
   walk: ReturnType<typeof access>,
   shell: ReturnType<typeof enclosure>
) {
   const views: Viewpoint[] = [];

   /**
    * Keep cameras spatially distinct and within the block coordinate domain.
    * @param reason Feature to assess from this position.
    * @param from Standing cell.
    * @param target Optional explicit focus instead of the longest room view.
    * @returns Nothing.
    */
   function add(reason: string, from: Point, target = across(space, from)): void {
      if (!target || views.length >= 8 || from[1] >= MAX_COORD || target[1] > MAX_COORD) return;
      if (
         views.some(
            ({ from: [x, y, z] }) =>
               y === from[1] && Math.abs(x - from[0]) + Math.abs(z - from[2]) < 3
         )
      )
         return;
      views.push({ reason, from, target });
   }

   const opening = shell.openSides[0];
   if (opening) {
      const [x, y, z] = opening.at;
      add('openSide', opening.lookFrom, [x, y + 1, z]);
   }
   if (walk.issues.length) add(walk.issues[0].reason, walk.issues[0].at);
   const stairs = states.map(
      ({ id, fields }) =>
         id.endsWith('_stairs') && fields.half === 'bottom' && direction(fields.facing)
   );
   if (stairs.some(Boolean)) {
      for (const [x, y, z, i] of build.blocks) {
         const step = stairs[i];
         if (!step) continue;
         const [dx, , dz] = step;
         const next = stairs[space.at(x + dx, y + 1, z + dz)];
         if (!next || next[0] !== dx || next[2] !== dz) continue;
         const from: Point = [x - 3 * dx, y, z - 3 * dz];
         if (
            !walk.reachable(...from) ||
            ![1, 2, 3].every((d) => space.at(x - d * dx, y + 1, z - d * dz) < 0)
         )
            continue;
         add('stairs', from, [x + dx, y + 2, z + dz]);
         break;
      }
   }
   const { origin, destinations, validOrigin } = walk.report;
   if (
      origin &&
      validOrigin &&
      (destinations || walk.coveredAt(origin[0], origin[1] + 2, origin[2]))
   )
      add(walk.report.inferred ? 'interior' : 'entrance', origin);
   for (const stop of destinations ?? [])
      if (stop.status === 'reachable') add('destination', stop.at);
   for (const issue of walk.issues.slice(1)) add(issue.reason, issue.at);
   if (!views.length) {
      for (const at of walk.floors) {
         if (!walk.coveredAt(at[0], at[1] + 2, at[2])) continue;
         add('interior', at);
         if (views.length) break;
      }
   }
   return views;
}
