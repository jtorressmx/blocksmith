import { cellKey as key } from '../../../shared/map.ts';
import type { Build, Point } from '../../../shared/types.ts';
import type { Space } from '../../../src/scene/space.ts';
import { normals } from '../../game/models/faces.ts';
import { sturdy } from '../../game/states/neighbors.ts';
import type { State } from '../../game/states/state.ts';
import { groundFor } from '../../world/storage.ts';
import { direction } from '../editing/placement.ts';

export type Route = { entrance: Point; destinations: Point[] };
export type CellTest = (x: number, y: number, z: number) => boolean;
type Cell = {
   at: Point;
   distance: number;
   seen: boolean;
   floor: boolean;
   room?: boolean;
   previous?: Cell;
};
type Area = { at: Point; size: number; covered: number; furnished: boolean };
type Interior = {
   at: Point;
   reason: 'empty' | 'sparse' | 'open' | 'tall';
   floorCells: number;
   fixtures: number;
   openSide: number;
};
const directions = [normals.east, normals.south, normals.west, normals.north];

/**
 * Approximate passage without jumping. Manually operable doors may be opened during a route.
 * @param state Resolved Java palette entry.
 * @returns Whether the body can occupy this cell.
 */
function passable({ id, fields }: State): boolean {
   if (id.startsWith('potted_')) return false;
   if (id.endsWith('_door') || id.endsWith('_fence_gate'))
      return id !== 'iron_door' || fields.open === 'true';
   if (id.endsWith('_trapdoor')) return fields.open === 'true';
   return /(?:^|_)(?:carpet|torch|button|pressure_plate|banner|sign|rail|sapling|tulip|fern|vine|ladder|short_grass|tall_grass|poppy|dandelion|light|tripwire|redstone_wire)$/.test(
      id
   );
}

/**
 * Identify plausible walking surfaces, excluding narrow attachments, hazards and furniture.
 * @param state Resolved Java palette entry.
 * @returns Whether a standing position may use this block for support.
 */
function support({ id, fields }: State): boolean {
   if (id.endsWith('_trapdoor')) return fields.open === 'false';
   if (id.endsWith('lantern') && fields.hanging !== undefined) return false;
   return (
      !id.startsWith('potted_') &&
      !/(?:^|_)(?:fence|gate|wall|pane|bars|chain|candle|flower_pot|bed|chest|lectern|water|lava|fire|campfire|cactus|leaves|door|end_rod|bubble_column|enchanting_table|cake|skull|head|flower|bush|mushroom|roots|fungus|seagrass|bamboo|sugar_cane|wheat)$/.test(
         id
      )
   );
}

/**
 * Test a level or stepped transition in either direction, including stair orientation.
 * @param a First feet cell.
 * @param b Adjacent feet cell.
 * @param states Palette in occupancy order.
 * @param space Block lookup for the complete snapshot.
 * @param clear Tests body clearance at a supplied X, Y and Z.
 * @returns Whether both walking directions are possible without a jump.
 */
function connected(a: Point, b: Point, states: State[], space: Space, clear: CellTest): boolean {
   const [x, y, z] = a[1] < b[1] ? a : b;
   const [u, v, w] = a[1] < b[1] ? b : a;
   if (y === v) return true;
   if (!clear(x, y + 2, z)) return false;
   const above = states[space.at(u, v - 1, w)];
   if (!above) return false;
   if (above.id.endsWith('_slab') && above.fields.type === 'bottom')
      return states[space.at(x, y - 1, z)]?.fields.type !== 'bottom';
   if (!above.id.endsWith('_stairs') || above.fields.half !== 'bottom') return false;
   return above.fields.facing === (u > x ? 'east' : u < x ? 'west' : w > z ? 'south' : 'north');
}

/**
 * Group horizontal walking cells into rooms, stopping at doors even when they can be opened.
 * @param cells Feet positions indexed by coordinate, with doorways already marked as seen.
 * @param coveredAt Tests for overhead shelter at or above the given X, Y and Z.
 * @param furnished Tests for useful furniture near an X, Y and Z position.
 * @returns Areas sorted by elevation, then by decreasing floor space.
 */
function rooms(cells: Map<number, Cell>, coveredAt: CellTest, furnished: CellTest): Area[] {
   const areas: Area[] = [];
   for (const first of cells.values()) {
      if (first.seen || !first.floor) continue;
      first.seen = true;
      const queue = [first];
      let covered = 0,
         decorated = false,
         square = false;
      let sx = 0,
         sz = 0;
      for (const {
         at: [x, y, z],
      } of queue) {
         sx += x;
         sz += z;
         if (coveredAt(x, y + 2, z)) covered++;
         if (
            !square &&
            cells.get(key(x + 1, y, z))?.floor &&
            cells.get(key(x, y, z + 1))?.floor &&
            cells.get(key(x + 1, y, z + 1))?.floor
         )
            square = true;
         for (const [dx, , dz] of directions) {
            decorated ||= furnished(x + dx, y, z + dz);
            const next = cells.get(key(x + dx, y, z + dz));
            if (!next?.floor || next.seen) continue;
            next.seen = true;
            queue.push(next);
         }
      }
      const size = queue.length;
      if (size < 9 || !square) continue;
      const cx = sx / size,
         cz = sz / size;
      let at = first.at,
         best = Infinity;
      for (const cell of queue) {
         cell.room = true;
         const [x, , z] = cell.at;
         const distance = (x - cx) ** 2 + (z - cz) ** 2;
         if (distance < best) {
            at = cell.at;
            best = distance;
         }
      }
      areas.push({ at, size, covered, furnished: decorated });
   }
   return areas.sort((a, b) => a.at[1] - b.at[1] || b.size - a.size);
}

/** Locate the largest square of clear, sheltered floor even when fixtures cluster along one wall.
 * @param group Connected feet positions on one level, sorted in place for the scan.
 * @returns Side length and a standing position near the center of the square.
 */
function openFloor(group: Point[]) {
   const widths = new Map<number, number>();
   let side = 0;
   let center = group[0];
   for (const [x, y, z] of group.sort((a, b) => a[2] - b[2] || a[0] - b[0])) {
      const width =
         1 +
         Math.min(
            widths.get(key(x - 1, y, z)) ?? 0,
            widths.get(key(x, y, z - 1)) ?? 0,
            widths.get(key(x - 1, y, z - 1)) ?? 0
         );
      widths.set(key(x, y, z), width);
      if (width <= side) continue;
      side = width;
      const offset = Math.floor(width / 2);
      center = [x - offset, y, z - offset];
   }
   return { side, center };
}

/**
 * Check sheltered floor groups independently of the courtyard or ramparts they open onto.
 * @param cells Classified walking cells, excluding doorways from room membership.
 * @param space Occupancy lookup for the complete build.
 * @param states Block states in palette order.
 * @param furniture Flags for identifiable room fixtures in palette order.
 * @param coveredAt Tests for structural cover above the supplied coordinates.
 * @param clear Tests whether a body can occupy the supplied coordinates.
 * @returns Bounded inspection targets for unusually empty, sparse or tall enclosed spaces.
 */
function interiors(
   cells: Map<number, Cell>,
   space: Space,
   states: State[],
   furniture: boolean[],
   coveredAt: CellTest,
   clear: CellTest
): Interior[] {
   const pending = new Map<number, Point>();
   for (const [index, { at, room }] of cells) {
      if (room && coveredAt(at[0], at[1] + 2, at[2])) pending.set(index, at);
   }
   const issues: Interior[] = [];
   for (const [start, first] of pending) {
      pending.delete(start);
      const group = [first];
      let walls = 0,
         edges = 0;
      const fixtures = new Set<number>();
      const types = new Set<string>();
      for (const [x, y, z] of group) {
         for (const [dx, , dz] of directions) {
            const u = x + dx,
               w = z + dz;
            const index = key(u, y, w);
            const next = pending.get(index);
            if (next) {
               group.push(next);
               pending.delete(index);
            } else if (!cells.get(index)?.room || !coveredAt(u, y + 2, w)) {
               edges++;
               if (!clear(u, y, w) && !clear(u, y + 1, w)) walls++;
               for (const h of [y, y + 1]) {
                  const i = space.at(u, h, w);
                  if (!furniture[i]) continue;
                  const { id, fields } = states[i];
                  if (id.startsWith('potted_') || id.endsWith('_pot') || fields.part === 'head')
                     continue;
                  fixtures.add(index);
                  types.add(id);
               }
            }
         }
      }
      const size = group.length;
      // Large halls can open into galleries without a solid wall on every other edge.
      if (size < 12 || (walls * 2 < edges && (size < 100 || walls < 12 || walls * 4 < edges)))
         continue;
      const { side, center } = openFloor(group);
      const at =
         side >= 3
            ? center
            : group.find(([x, y, z]) =>
                 directions.every(([dx, , dz]) => cells.get(key(x + dx, y, z + dz))?.room)
              );
      if (!at) continue;
      let reason: Interior['reason'];
      if (!fixtures.size) reason = 'empty';
      else if (size >= 30 && (fixtures.size * 36 < size || (size >= 64 && types.size < 2)))
         reason = 'sparse';
      else if (side >= 9) reason = 'open';
      else {
         if (size < 24) continue;
         let tall = 0;
         for (const [x, y, z] of group) {
            let h = 2;
            while (h < 10 && clear(x, y + h, z)) h++;
            if (h === 10) tall++;
         }
         if (tall < size * 0.7) continue;
         reason = 'tall';
      }
      issues.push({ at, reason, floorCells: size, fixtures: fixtures.size, openSide: side });
   }
   return issues
      .sort((a, b) => b.openSide - a.openSide || b.floorCells - a.floorCells)
      .slice(0, 24);
}

/**
 * Trace footpaths across the finished build and flag low fixtures and disconnected floors.
 * @param build Validated complete project or draft.
 * @param space Shared spatial lookup for this build.
 * @param states Installed palette states.
 * @param furniture Flags for furnishings in palette order.
 * @param route Optional explicit checks including the exposed ground of authored biome maps.
 * @param route.entrance Standing position on the approach.
 * @param route.destinations Standing positions in rooms, on landings or beside furniture.
 * @returns Walkable cells, distinct steps on shortest paths to reachable stops, reachability lookup, candidate empty rooms and a bounded route report.
 */
export function access(
   build: Build,
   space: Space,
   states: State[],
   furniture: boolean[],
   route?: Route
) {
   const ground = route && build.world?.biomeMap ? groundFor(build) : undefined;
   const cells = new Map<number, Cell>();
   const roofs = new Map<number, number>();
   const pass = states.map(passable);
   const solid = states.map((state, i) => !pass[i] && support(state));
   const doors = states.map(({ id }) => id.endsWith('_door') || id.endsWith('_fence_gate'));
   const lowFixtures: { at: Point; freeBlocks: number }[] = [];
   let obstructed = 0,
      low = 0;

   /**
    * Test a single body cell against effective blocks and any exposed map terrain.
    * @param x East coordinate.
    * @param y Body cell elevation.
    * @param z South coordinate.
    * @returns Whether the body can occupy the cell.
    */
   function clear(x: number, y: number, z: number) {
      const id = space.at(x, y, z);
      return id < 0 ? !ground?.at(x, y, z) : pass[id];
   }

   /** Extend an explicit walking route onto solid terrain without treating the landscape as rooms.
    * @param at Candidate feet position.
    * @returns Existing model cell, newly reached terrain cell or undefined when blocked.
    */
   function standing(at: Point) {
      const index = key(...at);
      const known = cells.get(index);
      if (known || !ground) return known;
      const [x, y, z] = at;
      if (space.at(x, y - 1, z) >= 0 || !clear(x, y, z) || !clear(x, y + 1, z)) return;
      const base = ground.state(x, y - 1, z);
      if (!base || !sturdy(base, 'up')) return;
      const cell: Cell = { at, distance: -1, seen: true, floor: false };
      cells.set(index, cell);
      return cell;
   }

   /**
    * Keep a missing rung or an unanchored ladder from creating a route between floors.
    * @param x East coordinate.
    * @param y Rung elevation.
    * @param z South coordinate.
    * @returns Whether a ladder has structural backing opposite its facing.
    */
   function climbable(x: number, y: number, z: number): boolean {
      const state = states[space.at(x, y, z)];
      if (state?.id !== 'ladder') return false;
      const step = direction(state.fields.facing);
      return !!step && !!solid[space.at(x - step[0], y, z - step[2])];
   }

   for (const [x, y, z, i] of build.blocks) {
      const { id, fields } = states[i];
      if (solid[i]) {
         const column = key(x, 0, z);
         if (y > (roofs.get(column) ?? -Infinity)) roofs.set(column, y);
         if (clear(x, y + 1, z) && clear(x, y + 2, z)) {
            const at: Point = [x, y + 1, z];
            const doorway = !!doors[space.at(...at)];
            cells.set(key(...at), { at, distance: -1, seen: doorway, floor: true });
         }
      }
      if (id === 'ladder' && climbable(x, y, z)) {
         for (const h of [y, y + 1]) {
            const k = key(x, h, z);
            if (!cells.has(k) && clear(x, h, z) && clear(x, h + 1, z))
               cells.set(k, { at: [x, h, z], distance: -1, seen: false, floor: false });
         }
      }
      if (
         (id.endsWith('lantern') && fields.hanging === 'true') ||
         id === 'chain' ||
         (id === 'end_rod' && fields.facing === 'down') ||
         states[space.at(x, y + 1, z)]?.id === 'chain'
      ) {
         for (let gap = 0; gap <= 2; gap++) {
            const below = y - gap - 1;
            if (clear(x, below, z)) continue;
            if (
               solid[space.at(x, below, z)] &&
               (gap > 0 || (fields.hanging === 'true' && id.endsWith('lantern')))
            ) {
               if (gap < 2) obstructed++;
               else low++;
               if (lowFixtures.length < 8) lowFixtures.push({ at: [x, y, z], freeBlocks: gap });
            }
            break;
         }
      }
   }
   /**
    * Check overhead shelter without scanning the same column for each room or fixture.
    * @param x East coordinate.
    * @param y Lowest acceptable covering block.
    * @param z South coordinate.
    * @returns Whether the column has a structural block from this height upward.
    */
   function coveredAt(x: number, y: number, z: number) {
      return (roofs.get(key(x, 0, z)) ?? -Infinity) >= y;
   }

   const areas = rooms(cells, coveredAt, (x, y, z) =>
      Boolean(furniture[space.at(x, y, z)] || furniture[space.at(x, y + 1, z)])
   );
   const origin =
      route?.entrance ??
      areas.find((area) => area.covered >= 9)?.at ??
      areas[0]?.at ??
      cells.values().next().value?.at;
   const start = origin && standing(origin);
   const queue: Cell[] = [];
   if (start) {
      start.distance = 0;
      queue.push(start);
   }
   for (const cell of queue) {
      const [x, y, z] = cell.at;
      for (const [dx, , dz] of directions) {
         for (let h = y - 1; h <= y + 1; h++) {
            const next = standing([x + dx, h, z + dz]);
            if (!next || next.distance >= 0 || !connected(cell.at, next.at, states, space, clear))
               continue;
            next.distance = cell.distance + 1;
            if (route) next.previous = cell;
            queue.push(next);
         }
      }
      for (const h of [y - 1, y + 1]) {
         const next = cells.get(key(x, h, z));
         if (!next || next.distance >= 0 || !climbable(x, Math.min(h, y), z)) continue;
         next.distance = cell.distance + 1;
         if (route) next.previous = cell;
         queue.push(next);
      }
   }

   /**
    * Test membership in the entrance's connected walking area.
    * @param x East coordinate.
    * @param y Feet elevation.
    * @param z South coordinate.
    * @returns Whether a supported route reached the given feet position.
    */
   function reachable(x: number, y: number, z: number) {
      return (cells.get(key(x, y, z))?.distance ?? -1) >= 0;
   }

   const paths = new Set<Point>();
   const destinations = route?.destinations.map((at) => {
      const target = standing(at);
      const steps = target?.distance;
      const status = !start
         ? 'invalidEntrance'
         : !target
           ? 'noStandingRoom'
           : target.distance < 0
             ? 'unreachable'
             : 'reachable';
      if (status === 'reachable') {
         for (let cell = target; cell && !paths.has(cell.at); cell = cell.previous)
            paths.add(cell.at);
      }
      return { at, status, steps: steps !== undefined && steps >= 0 ? steps : undefined };
   });
   const disconnected = areas.filter((area) => !reachable(...area.at));
   const separated = disconnected.filter((area) => area.covered >= 4 || area.furnished);
   const open = disconnected.filter((area) => area.covered < 4 && !area.furnished);
   const empty = areas.filter(
      (area) => !area.furnished && area.covered >= 12 && area.covered >= area.size * 0.7
   );
   const floors: Point[] = [];
   for (const cell of cells.values())
      if (cell.floor && (cell.room || cell.distance >= 0)) floors.push(cell.at);
   return {
      floors,
      paths: route ? [...paths] : undefined,
      reachable,
      coveredAt,
      empty,
      issues: interiors(cells, space, states, furniture, coveredAt, clear),
      report: {
         method:
            'Approximate two-cell clearance, operable doors, stairs, slabs and ladders. No jumps. Inferred areas may include roofs. Fixtures below two free cells obstruct passage, two is low.',
         origin,
         inferred: !route,
         validOrigin: !!start,
         destinations,
         levels: [...new Set(areas.map((area) => area.at[1]))].slice(0, 24),
         disconnected: separated.length,
         examples: separated.slice(0, 8),
         isolatedOpenPlatforms: open.slice(0, 4).map((area) => area.at),
         obstructed,
         low,
         lowFixtures,
      },
   };
}
