import type { Build, Point } from '../../../shared/types.ts';
import type { Space } from '../../../src/scene/space.ts';
import { normals } from '../../game/models/faces.ts';
import { emission, lightMask } from '../../game/models/light.ts';
import { model } from '../../game/models/model.ts';
import type { State } from '../../game/states/state.ts';
import type { CellTest } from './access.ts';
import { MAX_VOLUME } from '../limits.ts';

const steps = [normals.west, normals.east, normals.down, normals.up, normals.north, normals.south];

/**
 * Resolve emitted light, absorption and partial barriers for one palette state.
 * @param version Installed version used for shape-dependent occlusion.
 * @param state Validated state in this installation.
 * @returns Light transport properties used for propagation.
 */
function profile(version: string, state: State) {
   const { id, entry } = state;
   const partial = /(?:_stairs|_slab|^snow|^farmland|^dirt_path|^grass_path)$/.test(id);
   const shape =
      partial || entry.filter === undefined ? model(version, state.canonical) : undefined;
   const mask = shape ? lightMask(id, shape.faces) : 0;
   const filter = shape?.opaque || id === 'tinted_glass' ? 15 : (entry.filter ?? 0);
   return { emission: emission(state), mask, filter };
}

/**
 * Spread block light in descending strength inside the bounded analysis volume.
 * @param build Compact project snapshot.
 * @param space Indexed occupancy with exclusive maximum coordinates.
 * @param palette Light transport properties in palette order.
 * @param top Exclusive height including an optional air layer over the highest floor.
 * @returns Local block levels indexed by X, then Z, then Y.
 */
function field(build: Build, space: Space, palette: ReturnType<typeof profile>[], top: number) {
   const { min, max } = space.bounds;
   const width = max.x - min.x;
   const plane = width * (max.z - min.z);
   const size = plane * (top - min.y);
   const levels = new Uint8Array(size);
   const filter = new Uint8Array(size);
   const barriers = new Uint8Array(size);
   const strides = [-1, 1, -plane, plane, -width, width];
   const sources: number[][] = Array.from({ length: 16 }, () => []);
   const heads = new Uint32Array(16);
   const next = new Uint32Array(size);
   for (const [x, y, z, id] of build.blocks) {
      const index = (y - min.y) * plane + (z - min.z) * width + x - min.x;
      const shape = palette[id];
      filter[index] = shape.filter;
      levels[index] = shape.emission;
      if (shape.emission > 1) sources[shape.emission].push(index);
      if (!shape.mask) continue;
      for (const [side, [dx, dy, dz]] of steps.entries()) {
         const coverage = (shape.mask >> (side * 4)) & 15;
         if (!coverage) continue;
         const opposite = side ^ 1;
         const other = palette[space.at(x + dx, y + dy, z + dz)]?.mask ?? 0;
         if ((coverage | ((other >> (opposite * 4)) & 15)) !== 15) continue;
         barriers[index] |= 1 << side;
         if (
            x + dx >= min.x &&
            x + dx < max.x &&
            y + dy >= min.y &&
            y + dy < top &&
            z + dz >= min.z &&
            z + dz < max.z
         )
            barriers[index + strides[side]] |= 1 << opposite;
      }
   }

   /**
    * Link each cell once using one-based offsets. Strongest incoming paths arrive first.
    * @param cell Occupied or empty index in the bounded volume.
    * @param level Brightness to spread from this cell.
    * @returns Nothing.
    */
   function enqueue(cell: number, level: number): void {
      next[cell] = heads[level];
      heads[level] = cell + 1;
   }

   /**
    * Queue only improvements so overlapping light sources never add their brightness.
    * @param target Adjacent cell inside the volume.
    * @param source Incoming level before attenuation.
    * @returns Nothing.
    */
   function spread(target: number, source: number): void {
      const level = source - Math.max(1, filter[target]);
      if (level <= levels[target]) return;
      levels[target] = level;
      if (level > 1) enqueue(target, level);
   }

   for (let power = 15; power > 1; power--) {
      for (const source of sources[power]) if (levels[source] === power) enqueue(source, power);
      for (let index = heads[power] - 1; index >= 0; index = next[index] - 1) {
         const column = index % plane;
         const x = column % width;
         const closed = barriers[index];
         if (x > 0 && !(closed & 1)) spread(index - 1, power);
         if (x < width - 1 && !(closed & 2)) spread(index + 1, power);
         if (index >= plane && !(closed & 4)) spread(index - plane, power);
         if (index < size - plane && !(closed & 8)) spread(index + plane, power);
         if (column >= width && !(closed & 16)) spread(index - width, power);
         if (column < plane - width && !(closed & 32)) spread(index + width, power);
      }
   }
   return levels;
}

/**
 * Estimate night lighting on covered floors and explicit walking paths without skylight.
 * @param build Validated project or draft with its complete palette.
 * @param space Indexed occupancy of the same snapshot.
 * @param floors Walkable foot positions including passable floor coverings.
 * @param states Parsed block states in palette order.
 * @param coveredAt Tests for structural cover at or above the supplied X, Y and Z.
 * @param paths Unique foot cells on one shortest path per reachable destination, including outdoors.
 * @returns Coverage, dark and dim totals, repair coordinates and steps outside the light field.
 */
export function lighting(
   build: Build,
   space: Space,
   floors: Point[],
   states: State[],
   coveredAt: CellTest,
   paths?: Point[]
) {
   const palette = states.map((state) => profile(build.version, state));
   const { min, max } = space.bounds;
   const width = max.x - min.x;
   const plane = width * (max.z - min.z);
   let sources = 0;
   let detached = 0;
   const detachedExamples: Point[] = [];
   const lamps = states.map(({ id }) =>
      /^(?:sea_lantern|glowstone|shroomlight|redstone_lamp|[a-z]+_froglight|jack_o_lantern)$/.test(
         id
      )
   );
   for (const [x, y, z, i] of build.blocks) {
      if (!palette[i].emission) continue;
      sources++;
      if (!lamps[i] || steps.some(([dx, dy, dz]) => space.at(x + dx, y + dy, z + dz) >= 0))
         continue;
      detached++;
      if (detachedExamples.length < 8) detachedExamples.push([x, y, z]);
   }
   const covered = floors.filter(([x, y, z]) => coveredAt(x, y + 2, z));
   const extend = paths?.some(([, y]) => y === max.y) && plane * (max.y + 1 - min.y) <= MAX_VOLUME;
   const top = max.y + (extend ? 1 : 0);
   const levels =
      sources && (covered.length || paths?.length) ? field(build, space, palette, top) : undefined;

   /**
    * Read the computed foot-level light, which is zero in a project with no emitters.
    * @param at Foot position inside the analysis volume.
    * @returns Estimated light from zero to fifteen.
    */
   function levelAt([x, y, z]: Point): number {
      return levels?.[(y - min.y) * plane + (z - min.z) * width + x - min.x] ?? 0;
   }

   /**
    * Select the darkest spots by level, then additional separated examples.
    * @param cells Distinct feet inside the analysis volume.
    * @returns Totals and up to eight repair locations.
    */
   function exposure(cells: Point[]) {
      const worst = new Map<number, { at: Point; level: number }>();
      let dark = 0;
      let dim = 0;
      for (const at of cells) {
         const y = at[1];
         const level = levelAt(at);
         if (level >= 8) continue;
         if (level === 0) dark++;
         else dim++;
         if (level < (worst.get(y)?.level ?? Infinity)) worst.set(y, { at, level });
      }
      const examples = [...worst.values()].sort((a, b) => a.level - b.level).slice(0, 8);
      for (const at of cells) {
         if (!examples.length || examples.length === 8) break;
         const [x, y, z] = at;
         const level = levelAt(at);
         if (level !== worst.get(y)?.level) continue;
         if (
            examples.every(
               ({ at: [a, b, c] }) => y !== b || Math.abs(x - a) + Math.abs(z - c) >= 10
            )
         )
            examples.push({ at, level });
      }
      return { checked: cells.length, dark, dim, examples };
   }
   const measured = paths?.filter(
      ([x, y, z]) => x >= min.x && x < max.x && y >= min.y && y < top && z >= min.z && z < max.z
   );
   return {
      model: 'Estimated block light at covered feet without skylight. Dark 0, dim 1–7.',
      inferred: states.some(
         ({ entry }) => entry.filter === undefined || entry.emission === undefined
      ),
      sources,
      detached,
      detachedExamples,
      ...exposure(covered),
      uncovered: floors.length - covered.length,
      paths:
         paths && measured
            ? {
                 model: 'Distinct steps on one shortest path per reachable destination, including outdoors. Estimated block light only.',
                 ...exposure(measured),
                 unchecked: paths.length - measured.length,
              }
            : undefined,
   };
}
