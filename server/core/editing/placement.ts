import type { Build, Point } from '../../../shared/types.ts';
import type { Space } from '../../../src/scene/space.ts';
import { normals } from '../../game/models/faces.ts';
import type { State } from '../../game/states/state.ts';
import type { CellTest } from '../inspection/access.ts';

const fixes = {
   bedPair:
      'Place matching bed halves of the same color and facing, with the head one block ahead of the foot.',
   doorPair:
      'Place matching lower and upper door halves with identical facing, hinge, open and powered states.',
   incompleteState:
      'Check the missing orientation or half in the project edition and version before using this block.',
   wallSupport: 'Add a backing block opposite facing or turn the attachment toward the room.',
   ceilingSupport: 'Add an anchor directly above the hanging block or stand it on a solid base.',
   floorSupport:
      'Provide a solid surface directly underneath or switch to an appropriate wall or hanging variant.',
   weakSupport:
      'Check the actual contact face and the intended foundation. Use a full supporting block if needed.',
   exposedBed:
      'Check whether this bed belongs outside. Give both halves shelter in a reachable sleeping area.',
   furnitureAccess:
      'Leave reachable standing space beside this furnishing. Check the room entrance and circulation.',
   frameBacking: 'Place a supporting block one cell opposite the frame facing.',
   frameOccupied: 'Move the frame to an empty cell directly in front of its support.',
   frameDuplicate: 'Keep only one frame on the same face of a support.',
   chestLid: 'Check the block above this chest and leave room to open the lid.',
};

type Code = keyof typeof fixes;
type Finding = { code: Code; count: number; examples: Point[]; fix: string };
type Findings = Map<Code, Finding>;
const horizontal = [normals.north, normals.east, normals.south, normals.west];

/**
 * Resolve only explicit horizontal orientations from the installed state dictionary.
 * @param facing Direction of a bed or wall attachment.
 * @returns Unit offset or undefined when the property is unavailable.
 */
export function direction(facing: string): Point | undefined {
   if (facing === 'north' || facing === 'south' || facing === 'east' || facing === 'west')
      return normals[facing];
}

/**
 * Identify the supporting neighbor required by common fittings and decorations.
 * @param state Resolved palette state.
 * @returns The support check or undefined for self-supporting or unmodeled blocks.
 */
function support({ id, fields }: State) {
   if (id === 'ladder' || /(?:^|_)wall_(?:torch|sign|banner)$/.test(id)) return 'wallSupport';
   if (id.endsWith('_wall_hanging_sign')) return;
   if (id.endsWith('_hanging_sign') || (fields.hanging === 'true' && id.endsWith('lantern')))
      return 'ceilingSupport';
   if (
      id.endsWith('_bed') ||
      (id.endsWith('_door') && fields.half === 'lower') ||
      (id.endsWith('lantern') && fields.hanging === 'false') ||
      /(?:^|_)(?:torch|sign|banner|carpet|candle|cake|flower_pot)$/.test(id) ||
      id.startsWith('potted_')
   )
      return 'floorSupport';
}

/**
 * Aggregate affected cells while bounding the response independently of model size.
 * @param findings Error or advisory collection.
 * @param code Placement rule that failed.
 * @param point Position of the affected block.
 * @returns Nothing.
 */
function report(findings: Findings, code: Code, point: Point): void {
   const item = findings.get(code) ?? { code, count: 0, examples: [], fix: fixes[code] };
   item.count++;
   if (item.examples.length < 4) item.examples.push(point);
   findings.set(code, item);
}

/**
 * Inspect neighboring states, terrain support, attachment surfaces and furniture use.
 * @param build Project or preview in world coordinates.
 * @param space Occupancy index for the same snapshot.
 * @param states Installed block states in palette order.
 * @param reachable Tests whether feet at the supplied X, Y and Z are reachable from the entrance.
 * @param coveredAt Tests for shelter at or above a given X, Y and Z.
 * @returns Definite pairing and support errors separately from contextual furnishing warnings.
 */
export function placements(
   build: Build,
   space: Space,
   states: State[],
   reachable: CellTest,
   coveredAt: CellTest
) {
   const errors: Findings = new Map();
   const warnings: Findings = new Map();
   const supports = states.map(support);

   /**
    * Check for at least one usable approach beside a furnishing.
    * @param x Eastward position.
    * @param y Base height.
    * @param z Southward position.
    * @returns Whether the entrance connects to an adjacent standing cell.
    */
   function accessible(x: number, y: number, z: number): boolean {
      return horizontal.some(([dx, , dz]) => reachable(x + dx, y, z + dz));
   }

   for (const [x, y, z, index] of build.blocks) {
      const { id, fields } = states[index];
      if (id.endsWith('_bed')) {
         const step = direction(fields.facing);
         const foot = fields.part === 'foot';
         if (!step || (!foot && fields.part !== 'head')) {
            report(warnings, 'incompleteState', [x, y, z]);
            continue;
         }
         const bx = x + (foot ? step[0] : -step[0]);
         const bz = z + (foot ? step[2] : -step[2]);
         const other = states[space.at(bx, y, bz)];
         if (
            other?.id !== id ||
            other.fields.part !== (foot ? 'head' : 'foot') ||
            other.fields.facing !== fields.facing
         )
            report(errors, 'bedPair', [x, y, z]);
         else if (foot) {
            if (!coveredAt(x, y + 1, z) || !coveredAt(bx, y + 1, bz))
               report(warnings, 'exposedBed', [x, y, z]);
            if (!accessible(x, y, z) && !accessible(bx, y, bz))
               report(warnings, 'furnitureAccess', [x, y, z]);
         }
      }
      if (id.endsWith('_door')) {
         const lower = fields.half === 'lower';
         const other = states[space.at(x, y + (lower ? 1 : -1), z)];
         if (!lower && fields.half !== 'upper') report(warnings, 'incompleteState', [x, y, z]);
         else if (
            other?.id !== id ||
            other.fields.half !== (lower ? 'upper' : 'lower') ||
            ['facing', 'hinge', 'open', 'powered'].some((key) => fields[key] !== other.fields[key])
         )
            report(errors, 'doorPair', [x, y, z]);
      }
      if (
         /^(?:(?:(?:trapped_|ender_|(?:waxed_)?(?:(?:exposed|weathered|oxidized)_)?copper_))?chest|crafting_table|enchanting_table|lectern)$/.test(
            id
         )
      ) {
         if (!accessible(x, y, z)) report(warnings, 'furnitureAccess', [x, y, z]);
         const above = states[space.at(x, y + 1, z)];
         if (
            id.endsWith('chest') &&
            above &&
            !above.entry.transparent &&
            !/(?:chest|_stairs|_fence|_wall|_carpet)$/.test(above.id) &&
            (!above.id.endsWith('_slab') || above.fields.type === 'double')
         )
            report(warnings, 'chestLid', [x, y, z]);
      }
      const rule = supports[index];
      if (!rule) continue;
      const offset =
         rule === 'wallSupport'
            ? direction(fields.facing)
            : rule === 'ceilingSupport'
              ? normals.down
              : normals.up;
      if (!offset) {
         report(warnings, 'incompleteState', [x, y, z]);
         continue;
      }
      const [dx, dy, dz] = offset;
      const anchor = states[space.at(x - dx, y - dy, z - dz)];
      if (!anchor || /^(?:water|lava|fire|soul_fire|bubble_column)$/.test(anchor.id)) {
         if ((dy > 0 && y === space.terrain.floor(x, z)) || id.endsWith('_bed'))
            report(warnings, 'weakSupport', [x, y, z]);
         else report(errors, rule, [x, y, z]);
      } else if (
         (anchor.id.endsWith('_slab') &&
            anchor.fields.type === (dy > 0 ? 'bottom' : 'top') &&
            dy !== 0) ||
         /(?:^|_)(?:torch|carpet|candle|flower_pot|bed)$/.test(anchor.id) ||
         (anchor.id === 'chain' && dy !== 0 && anchor.fields.axis !== 'y')
      )
         report(warnings, 'weakSupport', [x, y, z]);
   }
   const mounts = new Set<string>();
   for (const figure of build.entities ?? []) {
      if (!('facing' in figure)) continue;
      const [x, y, z] = figure.position;
      const [dx, dy, dz] = normals[figure.facing];
      const key = figure.position.join(',') + figure.facing;
      if (mounts.has(key)) report(warnings, 'frameDuplicate', figure.position);
      mounts.add(key);
      if (space.at(x, y, z) >= 0) report(warnings, 'frameOccupied', figure.position);
      if (space.at(x - dx, y - dy, z - dz) < 0) report(warnings, 'frameBacking', figure.position);
   }
   return { errors: [...errors.values()], warnings: [...warnings.values()] };
}
