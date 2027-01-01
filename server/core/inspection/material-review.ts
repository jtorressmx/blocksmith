import { z } from 'zod';

import { box, inside } from '../../../shared/map.ts';
import type { Build, Point } from '../../../shared/types.ts';
import type { Space } from '../../../src/scene/space.ts';
import { normals } from '../../game/models/faces.ts';
import type { State } from '../../game/states/state.ts';
import { findZone, placeId } from '../editing/map-schema.ts';
import { family, materialFamily } from '../palette.ts';
import { corners } from '../selection.ts';

export const materialChecks = z
   .array(
      z.strictObject({
         within: z
            .union([placeId, corners])
            .describe(
               'Zone ID or inclusive project corners around the feature, e.g. just the pool interior or a metal truss.'
            ),
         family,
         minShare: z
            .number()
            .gt(0)
            .max(1)
            .optional()
            .describe(
               'Required fraction of matching blocks, default 1. Allow intentional accents when appropriate.'
            ),
         basis: z
            .enum(['occupied', 'volume'])
            .optional()
            .describe(
               'Default occupied ignores air in a lattice. Use volume to catch holes in a wall or basin.'
            ),
      })
   )
   .max(12);
export type MaterialChecks = z.infer<typeof materialChecks>;

const horizontal = [normals.north, normals.south, normals.west, normals.east];
const adjacent = [...horizontal, normals.up, normals.down];
const blue = /^(?:light_blue|blue|cyan)_stained_glass$/;
const flame = /^(?:fire|soul_fire|lava)$/;
const lamp = /^(?:lantern|soul_lantern|(?:\w+_)?copper_lantern)$/;
const outlets = [...horizontal, normals.down];

/**
 * Locate holes in a required volume, stopping after three gaps even for sparse selections.
 * @param space Current occupancy lookup.
 * @param area Inclusive range known to contain at least one empty cell.
 * @returns The first missing block positions, scanning at most the occupied count plus three.
 */
function gaps(space: Space, area: ReturnType<typeof box>) {
   const missing: Point[] = [];
   for (let y = area.y0; y <= area.y1; y++)
      for (let z = area.z0; z <= area.z1; z++)
         for (let x = area.x0; x <= area.x1; x++) {
            if (space.at(x, y, z) < 0) missing.push([x, y, z]);
            if (missing.length === 3) return missing;
         }
   return missing;
}

/**
 * Keep diagonal trusses and sloped details out of the stray block report.
 * @param space Current occupancy lookup.
 * @param x East position of the candidate.
 * @param y Height of the candidate.
 * @param z South position of the candidate.
 * @returns Whether the entire surrounding cube is free of other blocks.
 */
function alone(space: Space, x: number, y: number, z: number) {
   if (space.at(x, y - 1, z) >= 0 || space.at(x + 1, y, z) >= 0) return false;
   for (let dy = -1; dy <= 1; dy++)
      for (let dz = -1; dz <= 1; dz++)
         for (let dx = -1; dx <= 1; dx++)
            if ((dx || dy || dz) && space.at(x + dx, y + dy, z + dz) >= 0) return false;
   return true;
}

/**
 * Measure declared material targets independently of best-effort design advice.
 * @param build Resolved geometry and current zones.
 * @param space Occupancy lookup for finding missing cells.
 * @param states Parsed snapshot palette.
 * @param kinds Material family by palette index.
 * @param checks Requested volumes and match thresholds.
 * @returns Counts, mismatch examples and a pass flag for each target in request order.
 */
function measure(
   build: Build,
   space: Space,
   states: State[],
   kinds: ReturnType<typeof materialFamily>[],
   checks: MaterialChecks
) {
   return checks.map(({ within, family, minShare = 1, basis = 'occupied' }) => {
      const selection = typeof within === 'string' ? findZone(build.map, within) : within;
      const area = box(selection.from, selection.to);
      let occupied = 0;
      let matched = 0;
      const others = new Map<string, { id: string; count: number; at: Point }>();
      for (const [x, y, z, i] of build.blocks) {
         if (!inside(area, x, y, z)) continue;
         occupied++;
         if (kinds[i] === family) matched++;
         else {
            const { id } = states[i];
            const other = others.get(id);
            if (other) other.count++;
            else others.set(id, { id, count: 1, at: [x, y, z] });
         }
      }
      const total = basis === 'volume' ? area.total : occupied;
      const passed = total > 0 && matched / total >= minShare;
      return {
         within,
         family,
         basis,
         minShare,
         matched,
         total,
         air: area.total - occupied,
         passed,
         missing: !passed && basis === 'volume' && occupied < total ? gaps(space, area) : undefined,
         other: [...others.values()].sort((a, b) => b.count - a.count).slice(0, 3),
      };
   });
}

/**
 * Identify substitutions worth inspecting without assuming the purpose of decorative blocks.
 * @param build Saved project or draft with a compact palette.
 * @param space Shared block lookup for the snapshot.
 * @param states Resolved Java palette in snapshot order.
 * @param checks Explicit material requirements, if supplied.
 * @returns Material totals, declared check results and bounded advisory examples.
 */
export function reviewMaterials(
   build: Build,
   space: Space,
   states: State[],
   checks: MaterialChecks
) {
   const kinds = states.map(({ id }) => materialFamily(id));
   const families = new Map<string, number>();
   const pedestals = new Map<
      string,
      { base: string; lamp: string; count: number; examples: Point[] }
   >();
   const blueGlass: Point[] = [];
   const waterEdges: Point[] = [];
   const heat: Point[] = [];
   const isolated: Point[] = [];
   for (const [x, y, z, i] of build.blocks) {
      const kind = kinds[i] ?? 'other';
      const { id, fields } = states[i];
      families.set(kind, (families.get(kind) ?? 0) + 1);
      if (kind === 'lighting' && lamp.test(id) && fields.hanging !== 'true') {
         const base = states[space.at(x, y - 1, z)]?.id;
         if (
            base &&
            (base === 'gold_block' ||
               horizontal.every(([dx, , dz]) => space.at(x + dx, y - 1, z + dz) < 0))
         ) {
            const key = base + '/' + id;
            const item = pedestals.get(key) ?? { base, lamp: id, count: 0, examples: [] };
            item.count++;
            if (item.examples.length < 3) item.examples.push([x, y, z]);
            pedestals.set(key, item);
         }
      }
      if (
         blueGlass.length < 4 &&
         kind === 'glass' &&
         blue.test(id) &&
         space.at(x, y + 1, z) < 0 &&
         space.at(x, y - 1, z) >= 0 &&
         horizontal.every(([dx, , dz]) =>
            blue.test(states[space.at(x + dx, y, z + dz)]?.id ?? '')
         ) &&
         blueGlass.every(([a, b, c]) => b !== y || Math.abs(a - x) + Math.abs(c - z) >= 8)
      )
         blueGlass.push([x, y, z]);
      if (
         kind === 'water' &&
         waterEdges.length < 4 &&
         outlets.some(([dx, dy, dz]) => space.at(x + dx, y + dy, z + dz) < 0) &&
         waterEdges.every(([a, b, c]) => b !== y || Math.abs(a - x) + Math.abs(c - z) >= 8)
      )
         waterEdges.push([x, y, z]);
      if (
         heat.length < 4 &&
         flame.test(id) &&
         adjacent.some(([dx, dy, dz]) => {
            const other = space.at(x + dx, y + dy, z + dz);
            return (
               (kinds[other] === 'timber' &&
                  !/(?:^|_)(?:warped|crimson)_/.test(states[other].id)) ||
               kinds[other] === 'textile' ||
               states[other]?.id.endsWith('_leaves')
            );
         })
      )
         heat.push([x, y, z]);
      if (
         isolated.length < 4 &&
         y > space.terrain.floor(x, z) &&
         id !== 'light' &&
         alone(space, x, y, z)
      )
         isolated.push([x, y, z]);
   }
   const repeatedLights = [...pedestals.values()]
      .filter(({ base, count }) => base === 'gold_block' || count >= 4)
      .sort(
         (a, b) =>
            Number(b.base === 'gold_block') - Number(a.base === 'gold_block') || b.count - a.count
      )
      .slice(0, 4);
   return {
      counts: Object.fromEntries(families),
      checks: measure(build, space, states, kinds, checks),
      repeatedLights,
      blueGlass,
      waterEdges,
      heat,
      isolated,
   };
}
