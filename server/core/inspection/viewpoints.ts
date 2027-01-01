import type { Build, Point } from '../../../shared/types.ts';
import type { Space } from '../../../src/scene/space.ts';
import type { State } from '../../game/states/state.ts';
import type { access } from './access.ts';
import type { enclosure } from './enclosure.ts';
import { MAX_COORD } from '../limits.ts';
import { direction } from '../editing/placement.ts';

type Viewpoint = { reason: string; from: Point; target: Point };

/**
 * Aim along a clear eye-level sightline from a standing position.
 * @param space Complete occupied geometry.
 * @param from Feet cell of an interior or route stop.
 * @param landmarks Prefer a visible nearby feature when checking a path at night.
 * @returns A nearby landmark, the longest view or undefined for a blocked or cramped camera.
 */
function across(space: Space, [x, y, z]: Point, landmarks?: Viewpoint[]): Point | undefined {
   if (y >= MAX_COORD || space.at(x, y + 1, z) >= 0) return;
   let target: Point | undefined;
   let landmark: Point | undefined;
   let nearest = 7;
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
         if (
            landmarks &&
            i >= 2 &&
            i < nearest &&
            landmarks.some(({ from: [a, b, c] }) => a === u && b === y && c === w)
         ) {
            landmark = [u, y, w];
            nearest = i;
         }
         if (i > longest) {
            longest = i;
            target = [u, y + 1, w];
         }
      }
   }
   return landmark ?? target;
}

/**
 * Pick reproducible player-height cameras for the current geometry, without changing the viewer.
 * @param build Project or draft in absolute coordinates.
 * @param space Occupancy lookup for the same snapshot.
 * @param states Effective block states in palette order.
 * @param walk Shared access and floor analysis.
 * @param shell Openings and orientation findings from the same review.
 * @param nightSpot Weakly lit route or covered foot position for a night inspection.
 * @returns Up to eight distinct eye-level checks, prioritizing missing walls and occupied floors.
 */
export function viewpoints(
   build: Build,
   space: Space,
   states: State[],
   walk: ReturnType<typeof access>,
   shell: ReturnType<typeof enclosure>,
   nightSpot?: Point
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
         reason !== 'night' &&
         views.some(
            ({ reason, from: [x, y, z] }) =>
               reason !== 'night' &&
               y === from[1] &&
               Math.abs(x - from[0]) + Math.abs(z - from[2]) < 3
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
   for (const { status, at } of destinations ?? []) {
      const [x, y, z] = at;
      if (status !== 'reachable' || !walk.coveredAt(x, y + 2, z)) continue;
      const target = across(space, at);
      if (!target || !walk.coveredAt(target[0], y + 2, target[2])) continue;
      add('interior', at, [target[0], y, target[2]]);
      if (views.some(({ reason }) => reason === 'interior')) break;
   }
   if (
      origin &&
      validOrigin &&
      (destinations || walk.coveredAt(origin[0], origin[1] + 2, origin[2]))
   )
      add(walk.report.inferred ? 'interior' : 'entrance', origin);
   if (nightSpot && walk.reachable(...nightSpot))
      add('night', nightSpot, across(space, nightSpot, views));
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

/**
 * Select complementary checks, preferring a real room, stairs and the darkest route sample.
 * @param views Bounded list of cameras from the current review.
 * @returns Three panel cameras in order, with exterior fallbacks for missing candidates.
 */
export function tourCameras(views: Viewpoint[]) {
   const day = views.filter(({ reason }) => reason !== 'night');
   const room = day.find(({ reason }) => reason === 'openSide' || reason === 'interior') ?? day[0];
   const rest = day.filter((view) => view !== room);
   const circulation = rest.find(({ reason }) => reason === 'stairs') ?? rest[0];
   const night =
      views.find(({ reason }) => reason === 'night') ??
      day.find(({ reason }) => reason === 'entrance') ??
      circulation ??
      room;
   return [room, circulation, night];
}
