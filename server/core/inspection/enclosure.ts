import { cellKey } from '../../../shared/map.ts';
import type { Build, Point } from '../../../shared/types.ts';
import type { Space } from '../../../src/scene/space.ts';
import { normals } from '../../game/models/faces.ts';
import type { State } from '../../game/states/state.ts';
import type { CellTest } from './access.ts';

type Opening = {
   at: Point;
   lookFrom: Point;
   from: Point;
   to: Point;
   facing: string;
   width: number;
   open: number;
};
type Rotation = {
   at: Point;
   id: string;
   property: 'axis' | 'facing';
   actual: string;
   surrounding: string;
};
const sides = ['north', 'south', 'east', 'west'] as const;
const axes = [normals.east, normals.up, normals.south];

/**
 * Find broad exposed edges of deep sheltered floors, allowing single posts between bays.
 * @param space Occupancy lookup for the complete build.
 * @param states Resolved palette entries.
 * @param floors Walkable feet positions, including outdoor paths and roof surfaces.
 * @param coveredAt Tests for structural cover at or above a given X, Y and Z.
 * @returns Up to eight widest openings with a clear inward camera position for each.
 */
function openings(space: Space, states: State[], floors: Point[], coveredAt: CellTest): Opening[] {
   const sheltered = new Map<number, Point>();
   for (const point of floors) {
      const [x, y, z] = point;
      if (!coveredAt(x, y + 2, z) || space.at(x, y + 1, z) >= 0) continue;
      const feet = states[space.at(x, y, z)];
      if (!feet || feet.id.endsWith('_carpet')) sheltered.set(cellKey(x, y, z), point);
   }
   const gaps: Opening[] = [];
   for (const facing of sides) {
      const [dx, , dz] = normals[facing];
      const outward = cellKey(dx, 0, dz);
      const along = cellKey(Math.abs(dz), 0, Math.abs(dx));
      const edge = new Map<number, Point>();
      scan: for (const [key, point] of sheltered) {
         if (
            sheltered.has(key + outward) ||
            !sheltered.has(key - outward) ||
            !sheltered.has(key - 2 * outward) ||
            !sheltered.has(key - 3 * outward)
         )
            continue;
         const [x, y, z] = point;
         const u = x + dx;
         const w = z + dz;
         if (space.at(u, y, w) >= 0 && space.at(u, y + 2, w) >= 0) continue;
         for (let d = 1; d <= 6; d++) {
            const a = x + dx * d,
               b = z + dz * d;
            if (space.at(a, y + 1, b) >= 0 || sheltered.has(key + d * outward)) continue scan;
            if (d >= 2 && !coveredAt(a, y + 2, b)) break;
         }
         edge.set(key, point);
      }
      for (const [start, from] of edge) {
         if (edge.has(start - along) || edge.has(start - 2 * along)) continue;
         let width = 1;
         let open = 1;
         let to = from;
         for (let i = 1; i <= width + 1; i++) {
            const next = edge.get(start + i * along);
            if (!next) continue;
            to = next;
            width = i + 1;
            open++;
         }
         if (width < 6 || open * 4 < width * 3) continue;
         const middle = start + Math.floor(width / 2) * along;
         const at = edge.get(middle) ?? edge.get(middle + along);
         if (!at) continue;
         const center = cellKey(...at);
         let distance = 3;
         while (
            distance < Math.min(12, Math.ceil(width / 2) + 2) &&
            sheltered.has(center - (distance + 1) * outward)
         )
            distance++;
         const lookFrom: Point = [at[0] - distance * dx, at[1], at[2] - distance * dz];
         gaps.push({ at, lookFrom, from, to, facing, width, open });
      }
   }
   return gaps.sort((a, b) => b.width - a.width).slice(0, 8);
}

/**
 * Detect isolated orientation changes inside straight runs of matching blocks.
 * @param build Complete draft or saved build.
 * @param space Occupancy lookup for that snapshot.
 * @param states Resolved palette entries.
 * @returns Up to eight outliers with the orientation shared by their neighbors.
 */
function rotations(build: Build, space: Space, states: State[]): Rotation[] {
   const findings: Rotation[] = [];
   const properties = states.map(({ id, fields }) =>
      fields.axis
         ? 'axis'
         : fields.facing && /(?:^|_)(?:stairs|trapdoor|ladder|furnace|barrel)$/.test(id)
           ? 'facing'
           : undefined
   );
   for (const [x, y, z, i] of build.blocks) {
      const property = properties[i];
      if (!property) continue;
      const { id, fields } = states[i];
      const actual = fields[property];
      for (const [dx, dy, dz] of axes) {
         /**
          * Compare orientations independently of incidental properties such as waterlogging.
          * @param offset Signed distance along the candidate run.
          * @returns Orientation of a matching block and half, if present.
          */
         const orientation = (offset: number) => {
            const other = states[space.at(x + dx * offset, y + dy * offset, z + dz * offset)];
            if (other?.id === id && other.fields.half === fields.half)
               return other.fields[property];
         };

         const surrounding = orientation(-1);
         if (!surrounding || surrounding === actual || orientation(1) !== surrounding) continue;
         if (orientation(2) !== surrounding && orientation(-2) !== surrounding) continue;
         if ([-4, -3, -2, 2, 3, 4].some((offset) => orientation(offset) === actual)) continue;
         if (property === 'axis') {
            const [u, v, w] =
               actual === 'x' ? normals.east : actual === 'y' ? normals.up : normals.south;
            if (space.at(x - u, y - v, z - w) === i || space.at(x + u, y + v, z + w) === i)
               continue;
         }
         findings.push({ at: [x, y, z], id, property, actual, surrounding });
         if (findings.length === 8) return findings;
         break;
      }
   }
   return findings;
}

/**
 * Suggest visual checks for missing walls and misaligned pieces without assuming architectural intent.
 * @param build Complete draft or saved build.
 * @param space Occupancy lookup for that snapshot.
 * @param states Resolved palette entries.
 * @param floors Walkable feet positions from the access review.
 * @param coveredAt Tests for structural cover at or above a given X, Y and Z.
 * @returns Bounded advisory examples for open halls and isolated rotations.
 */
export function enclosure(
   build: Build,
   space: Space,
   states: State[],
   floors: Point[],
   coveredAt: CellTest
) {
   return {
      openSides: openings(space, states, floors, coveredAt),
      rotations: rotations(build, space, states),
   };
}
