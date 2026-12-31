import { box, cellKey } from '../../../shared/map.ts';
import { cellIndex } from '../../../shared/overworld.ts';
import type { Zone } from '../../../shared/types.ts';
import type { Shape } from '../rendering/palette.ts';
import type { Block, Space } from '../space.ts';

const directions = [
   [1, 0],
   [-1, 0],
   [0, 1],
   [0, -1],
];
const limit = 8192;

/** Sample the horizontal current at a submerged point, including drops over ledges.
 * @param space Authored and flowing cells.
 * @param shapes Installed water heights and collision boxes.
 * @param x East position of the swimmer.
 * @param y Height sampled above the feet.
 * @param z South position of the swimmer.
 * @returns Unit downstream direction in X and Z or zero for still water.
 */
export function waterCurrent(
   space: Space,
   shapes: Shape[],
   x: number,
   y: number,
   z: number
): [number, number] {
   const a = Math.floor(x),
      b = Math.floor(y),
      c = Math.floor(z);
   const origin = shapes[space.at(a, b, c)]?.liquid;
   if (origin?.type !== 'water') return [0, 0];
   let east = 0,
      south = 0;
   for (const [dx, dz] of directions) {
      const neighbor = shapes[space.at(a + dx, b, c + dz)];
      const liquid = neighbor?.liquid;
      let drop = 0;
      if (liquid?.type === 'water') drop = origin.height - liquid.height;
      else if (!neighbor) {
         const below = shapes[space.at(a + dx, b - 1, c + dz)]?.liquid;
         if (below?.type === 'water') drop = origin.height + 8 / 9 - below.height;
      }
      east += drop * dx;
      south += drop * dz;
   }
   const length = Math.hypot(east, south);
   return length > 1e-6 ? [east / length, south / length] : [0, 0];
}

/** Schedule five-tick water updates over a private overlay. Authored cells stay fixed.
 * @param space World occupancy, including any buried terrain.
 * @param shapes Collision and fluid properties for each installed state.
 * @param indices Palette lookup including the nine water variants used by spreading.
 * @param zone Optional isolated construction area.
 * @returns A bounded clock, active status and a reset that removes only simulated cells.
 */
export function waterFlow(
   space: Space,
   shapes: Shape[],
   indices: Map<string, number>,
   zone?: Zone
) {
   const { flow, at, buried, terrain } = space;
   const area = zone && box(zone.from, zone.to);
   const ids = Array.from({ length: 9 }, (_, level) =>
      indices.get('minecraft:water[level=' + level + ']')
   );
   const seeds: Block[] = [];
   if (!ids.includes(undefined)) {
      for (const region of space.regions)
         for (const cell of region.cells) {
            const [x, y, z, id] = cell;
            if (shapes[id].liquid?.type !== 'water') continue;
            if (open(x, y - 1, z) || directions.some(([dx, dz]) => open(x + dx, y, z + dz)))
               seeds.push(cell);
         }
   }
   let active = seeds;
   let time = 0;

   /** Determine whether a new stream can occupy an empty cell.
    * @param x East coordinate.
    * @param y Height.
    * @param z South coordinate.
    * @returns True for open cells above the preview floor and within any selected fragment.
    */
   function open(x: number, y: number, z: number) {
      if (area && (x < area.x0 || x > area.x1 || z < area.z0 || z > area.z1 || y < area.y0))
         return false;
      if (buried ? cellIndex(buried.world, x, y, z) < 0 : y < terrain.floor(x, z)) return false;
      return at(x, y, z) < 0;
   }

   /** Read a source, flowing level or falling column in the combined world.
    * @param x East coordinate.
    * @param y Height.
    * @param z South coordinate.
    * @returns The effective water level, or undefined for dry cells.
    */
   function levelAt(x: number, y: number, z: number) {
      const liquid = shapes[at(x, y, z)]?.liquid;
      return liquid?.type === 'water' ? liquid.level : undefined;
   }

   /** Check if a waterlogged host seals the entire outgoing face.
    * @param id Source palette entry.
    * @param dx East step, zero for vertical or north/south flow.
    * @param dz South step, zero for vertical or east/west flow.
    * @returns Whether the outward face or bottom is clear enough to release water.
    */
   function outlet(id: number, dx: number, dz: number) {
      const { collision } = shapes[id];
      if (!collision.length) return true;
      return !collision.some(([a, b, c, d, e, f]) => {
         if (dx) return (dx < 0 ? a === 0 : d === 1) && b === 0 && e >= 1 && c === 0 && f === 1;
         if (dz) return (dz < 0 ? c === 0 : f === 1) && b === 0 && e >= 1 && a === 0 && d === 1;
         return b === 0 && a === 0 && d === 1 && c === 0 && f === 1;
      });
   }

   /** Search up to four more horizontal steps for an outlet past a candidate neighbor.
    * @param x First open east coordinate.
    * @param y Current layer.
    * @param z First open south coordinate.
    * @param seen Shortest visit to each candidate, shared within a single direction.
    * @param depth Number of additional steps from the first neighbor.
    * @returns Distance to the nearest drop or infinity for flat ground.
    */
   function slope(x: number, y: number, z: number, seen: Map<number, number>, depth = 0): number {
      if (open(x, y - 1, z)) return depth;
      if (depth === 4) return Infinity;
      const key = cellKey(x, y, z);
      if ((seen.get(key) ?? Infinity) <= depth) return Infinity;
      seen.set(key, depth);
      let best = Infinity;
      for (const [dx, dz] of directions)
         if (open(x + dx, y, z + dz))
            best = Math.min(best, slope(x + dx, y, z + dz, seen, depth + 1));
      return best;
   }

   /** Spread one simultaneous wave, regenerating supported sources between two neighbors.
    * No inputs.
    * @returns Newly occupied or strengthened cells in this wave.
    */
   function tick() {
      const next = new Map<number, Block>();
      const retry: Block[] = [];
      /** Keep the strongest incoming stream for a cell before publishing this tick.
       * @param x Target east coordinate.
       * @param y Target height.
       * @param z Target south coordinate.
       * @param level Distance from source, or eight when falling.
       * @returns Nothing.
       */
      function offer(x: number, y: number, z: number, level: number) {
         const key = cellKey(x, y, z);
         if (next.size + flow.size >= limit && !next.has(key)) return;
         const prior = next.get(key) ?? flow.get(key);
         if (level !== 8 && level !== 0) {
            const below = at(x, y - 1, z);
            if (
               (!buried && y === terrain.floor(x, z)) ||
               shapes[below]?.collision.length ||
               levelAt(x, y - 1, z) === 0
            ) {
               let sources = 0;
               for (const [dx, dz] of directions) if (levelAt(x + dx, y, z + dz) === 0) sources++;
               if (sources >= 2) level = 0;
            }
         }
         if (prior) {
            const old = shapes[prior[3]].liquid?.level;
            if (
               old === undefined ||
               old === 0 ||
               old === level ||
               (level !== 0 && (old === 8 || (level !== 8 && old < level)))
            )
               return;
         }
         const id = ids[level];
         if (id !== undefined) next.set(key, [x, y, z, id]);
      }
      for (const cell of active) {
         if (flow.size + next.size >= limit) break;
         const [x, y, z, id] = cell;
         const level = levelAt(x, y, z);
         if (level === undefined) continue;
         const below = levelAt(x, y - 1, z);
         if (
            outlet(id, 0, 0) &&
            (open(x, y - 1, z) ||
               (below !== undefined && below > 0 && below < 8 && flow.has(cellKey(x, y - 1, z))))
         ) {
            offer(x, y - 1, z, 8);
            if (level === 0) retry.push(cell);
            continue;
         }
         if (level !== 0 && below !== undefined) continue;
         const target = level >= 8 ? 1 : level + 1;
         if (target > 7) continue;
         let best = Infinity;
         const paths = [];
         for (const [dx, dz] of directions) {
            if (!outlet(id, dx, dz)) continue;
            const a = x + dx,
               b = z + dz;
            if (!open(a, y, b)) {
               if (flow.has(cellKey(a, y, b))) offer(a, y, b, target);
               continue;
            }
            const distance =
               !buried && y === terrain.surface && !terrain.rows.size
                  ? Infinity
                  : slope(a, y, b, new Map());
            if (distance < best) paths.length = 0;
            if (distance <= best) {
               paths.push([a, b]);
               best = distance;
            }
         }
         for (const [a, b] of paths)
            offer(a, y, b, levelAt(a, y + 1, b) !== undefined ? 8 : target);
      }
      const falling = ids[8];
      for (const [key, cell] of next) {
         const [x, y, z, id] = cell;
         if (falling !== undefined && id !== ids[0] && next.has(cellKey(x, y + 1, z)))
            cell[3] = falling;
         flow.set(key, cell);
      }
      const changed = [...next.values()];
      active = flow.size >= limit ? [] : changed.concat(retry);
      return changed;
   }

   /** Run scheduled updates only while visible. Reset when returning to a static plan.
    * @param seconds Active wall time, excluding time spent in a hidden tab.
    * @param enabled Whether to show the simulation.
    * @returns Changed cells for meshing and whether more ticks remain.
    */
   function advance(seconds: number, enabled: boolean) {
      const changed: Block[] = [];
      if (!enabled) {
         for (const cell of flow.values()) changed.push(cell);
         flow.clear();
         active = seeds;
         time = 0;
      } else if (active.length) {
         time += Math.min(0.5, seconds);
         while (time >= 0.25 && active.length) {
            time -= 0.25;
            changed.push(...tick());
         }
      }
      return { changed, playing: enabled && active.length > 0 };
   }
   return advance;
}
