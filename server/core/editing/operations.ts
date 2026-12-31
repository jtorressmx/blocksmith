import { z } from 'zod';

import { box } from '../../../shared/map.ts';
import type { Point } from '../../../shared/types.ts';
import { workshopTurns } from '../../../shared/workshop-placement.ts';
import { resources } from '../../game/resources/resources.ts';
import { rotateState } from '../../game/states/rotation.ts';
import { parse } from '../../game/states/state.ts';
import { spin } from '../../game/models/transform.ts';
import { type Grid, placement } from '../grid.ts';
import { position, UserError } from '../limits.ts';
import { distance, profile, profileGuide, profiles } from '../inspection/profiles.ts';
import { point } from '../selection.ts';
import { writer } from '../projects/write.ts';
import { modelReference, pinModel } from './workshop.ts';

const state = z.union([
   z.string().min(1).max(512),
   modelReference.extend({
      rotate: z
         .literal([0, 90, 180, 270])
         .optional()
         .describe('Clockwise rotation before any pattern rotation.'),
   }),
]);
const shape = z.enum([
   'solid',
   'shell',
   'walls',
   'line',
   'cylinder',
   'ring',
   'cone',
   'ellipsoid',
   ...profiles,
]);
const repeat = z
   .strictObject({
      count: z.int().min(1).max(256).describe('Total copies including the original.'),
      offset: point.describe(
         'Shift [dx,dy,dz] per copy. Inside a pattern or stamp this vector rotates with the pattern.'
      ),
   })
   .optional();
const block = z.strictObject({
   from: point.describe(
      'Project [x,y,z], relative to origin if supplied. Inside pattern, relative to local [0,0,0].'
   ),
   to: point
      .optional()
      .describe('Inclusive opposite corner in the same frame as from. Omit for one cell.'),
   state: state.describe(
      'Use a native ID with optional properties, e.g. oak_stairs[facing=east], or {id,revision,selection?,rotate?} for a published Minecraft workshop block (one solid 16³ cube). Bedrock also accepts mapped native states such as oak_stairs[weirdo_direction=0]. Omit half or part to place both cells of tall plants, doors or beds. Specify it for single-cell edits. Use air to erase.'
   ),
   stack: z
      .boolean()
      .optional()
      .describe(
         'Add matching slabs, snow layers, petals, candles, eggs or pickles at occupied cells. Reject overflow.'
      ),
   replace: state
      .optional()
      .describe('Only modify cells matching this exact state, e.g. air to avoid overwrites.'),
   chance: z
      .number()
      .gt(0)
      .max(1)
      .optional()
      .describe(
         'Deterministic fraction of positions to affect, default 1. Use with replace for subtle weathering, e.g. 0.12 of stone_bricks to mossy_stone_bricks.'
      ),
   mode: shape
      .optional()
      .describe(
         'Fit the inclusive box. Default solid. Shell preserves the interior. Walls omit floor and ceiling. Line joins endpoints. Cylinder fills an XZ ellipse at each Y. Ring traces its connected wall. Cone makes a hollow roof from low Y to high Y. Ellipsoid is solid.' +
            profileGuide
      ),
   repeat: repeat.describe(
      'Repeat this operation before the next one. Each copy counts against the cell budget.'
   ),
});
const stamp = z.strictObject({
   at: point.describe(
      'Project position of the local pivot [0,0,0], relative to batch origin if set.'
   ),
   rotate: z
      .literal([0, 90, 180, 270])
      .optional()
      .describe(
         'Degrees clockwise viewed from above. 90 sends local +X to +Z and north to east. Rotates geometry, states, replace masks and both repeat offsets.'
      ),
   repeat: repeat.describe('Finish each copy of the whole pattern before starting the next.'),
});
const pattern = z.strictObject({
   pattern: z
      .array(block)
      .min(1)
      .max(256)
      .describe(
         'Ordered local edits, e.g. a facade bay with a recessed window, sill, supports and lintel. Patterns do not nest.'
      ),
   stamps: z
      .array(stamp)
      .min(1)
      .max(64)
      .describe(
         'Apply in order, e.g. [{"at":[0,65,0],"repeat":{"count":4,"offset":[5,0,0]}},{"at":[20,65,0],"rotate":90}].'
      ),
});
const terrain = z.strictObject({
   terrain: z
      .enum(['clear', 'restore'])
      .describe(
         'Only change the terrain beneath the model in this inclusive box. Clear hides original blocks and restore undoes those cuts. The model and player save remain intact.'
      ),
   from: point,
   to: point.optional(),
   only: z
      .array(
         z
            .string()
            .max(128)
            .regex(/^(?:minecraft:)?[a-z0-9_]+$/)
      )
      .min(1)
      .max(64)
      .optional()
      .describe(
         'Limit to original block IDs such as oak_leaves, regardless of state. Omit to affect all terrain in the box.'
      ),
});
export const operations = z
   .array(z.union([block, pattern, terrain]))
   .min(1)
   .max(2048)
   .refine(
      (edits) =>
         edits.reduce((n, edit) => n + ('pattern' in edit ? edit.pattern.length : 1), 0) <= 2048,
      'Use at most 2048 block edits including pattern definitions.'
   )
   .describe(
      'Ordered block edits, terrain-only cuts or restores, and reusable patterns. Up to 2048 operations including pattern definitions. All copies count toward the same cell budget.'
   );

/**
 * Sample each world position consistently across repetitions, batch boundaries and retries.
 * @param x Eastward position.
 * @param y Height.
 * @param z Southward position.
 * @param salt Target state seed so different materials can cover different positions.
 * @returns A deterministic sample from zero inclusive to one exclusive.
 */
function sample(x: number, y: number, z: number, salt: number): number {
   let value = salt ^ Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
   value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
   value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
   return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

/**
 * Select cells of a shape. Hollow contours keep an overlap with the next layer at every step.
 * @param mode Shape to fit inside the selection, with lines handled separately.
 * @param area Inclusive bounds before translation.
 * @param x Eastward position.
 * @param y Height.
 * @param z Southward position.
 * @returns Whether to apply the operation's block mask at this position.
 */
function contains(
   mode: z.infer<typeof shape>,
   area: ReturnType<typeof box>,
   x: number,
   y: number,
   z: number
): boolean {
   if (mode === 'solid' || mode === 'line') return true;
   const { x0, x1, y0, y1, z0, z1 } = area;
   if (mode === 'walls' || mode === 'shell') {
      const side = x === x0 || x === x1 || z === z0 || z === z1;
      return side || (mode === 'shell' && (y === y0 || y === y1));
   }
   if (mode !== 'cylinder' && mode !== 'ring' && mode !== 'cone' && mode !== 'ellipsoid')
      return profile(mode, area, x, y, z);
   const dx = Math.abs(2 * x - x0 - x1);
   const dz = Math.abs(2 * z - z0 - z1);
   const width = x1 - x0 + 1;
   const depth = z1 - z0 + 1;
   const radius = distance(dx, width) + distance(dz, depth);
   if (mode === 'ellipsoid') return radius + distance(2 * y - y0 - y1, y1 - y0 + 1) <= 1;
   const taper = mode === 'cone' && y1 > y0;
   const outer = taper ? ((y1 - y) / (y1 - y0)) ** 2 : 1;
   if (radius > outer) return false;
   if (mode === 'cylinder' || (mode === 'cone' && y === y1)) return true;
   const inner = taper ? ((y1 - y - 1) / (y1 - y0)) ** 2 : 1;
   return distance(dx + 2, width) + distance(dz + 2, depth) > inner;
}

/**
 * Prepare one local operation for repeated placements in a fixed orientation.
 * @param grid Batch-local work area.
 * @param version Installed client for block validation.
 * @param edit Local cell or range with optional shape, masks and repetition.
 * @param degrees Clockwise horizontal rotation in multiples of 90 degrees.
 * @returns The visited cell cost per stamp and a reusable writer taking the stamp's project coordinates.
 */
function prepare(grid: Grid, version: string, edit: z.infer<typeof block>, degrees: number) {
   const { from, to = from, mode = 'solid', repeat, chance = 1 } = edit;
   const rotation = { x: 0, y: degrees };
   /**
    * Preserve air aliases while rotating both authored placements and exact state masks.
    * @param input Local state or removal instruction.
    * @param exact Whether all default properties belong to a replacement mask.
    * @returns The instruction in world orientation.
    */
   function orient(input: z.infer<typeof state>, exact: boolean): string {
      if (typeof input !== 'string' || input.startsWith('workshop:')) {
         let key: string;
         let turns = degrees / 90;
         if (typeof input === 'string') {
            key = placement(version, input, grid.workshop)[0];
            turns += workshopTurns(input);
         } else {
            const { rotate = 0, ...reference } = input;
            key = pinModel(grid.workshop, version, reference, false);
            turns += rotate / 90;
         }
         turns %= 4;
         return key.split('[')[0] + (turns ? '[turn=' + turns + ']' : '');
      }
      if (!degrees || !placement(version, input)[1]) return input;
      return rotateState(parse(resources(version), input), degrees / 90, exact);
   }
   const targetState = orient(edit.state, false);
   const replace = edit.replace === undefined ? undefined : orient(edit.replace, true);
   const write = writer(grid, version, targetState, replace, edit.stack);
   let salt = 1;
   const target = chance < 1 ? placement(version, targetState, grid.workshop)[0] : '';
   if (chance < 1) for (const char of target) salt = Math.imul(salt, 31) + char.charCodeAt(0);
   const area = box(from, to);
   const { x0, x1, y0, y1, z0, z1, total } = area;
   const steps = Math.max(x1 - x0, y1 - y0, z1 - z0);
   const count = repeat?.count ?? 1;
   const cost = count * (mode === 'line' ? steps + 1 : total);
   const [dx, dy, dz] = spin(repeat?.offset ?? [0, 0, 0], rotation);
   const [ax, , az] = spin([x0, y0, z0], rotation);
   const [bx, , bz] = spin([x1, y1, z1], rotation);

   /**
    * Draw the local shape and all its inner repeats around one world pivot.
    * @param px Pivot east coordinate.
    * @param py Pivot height.
    * @param pz Pivot south coordinate.
    * @returns Count of changed cell writes including companion placements.
    */
   function draw(px: number, py: number, pz: number): number {
      let touches = 0;
      let ox = px,
         oy = py,
         oz = pz;

      /**
       * Transform after rasterization to preserve line rounding, profiles and operation order.
       * @param x Local eastward position.
       * @param y Local height.
       * @param z Local southward position.
       * @returns Nothing.
       */
      function place(x: number, y: number, z: number): void {
         if (degrees) [x, y, z] = spin([x, y, z], rotation);
         x += ox;
         y += oy;
         z += oz;
         if (chance < 1 && sample(x, y, z, salt) >= chance) return;
         touches += write(x, y, z);
      }

      for (let copy = 0; copy < count; copy++) {
         ox = px + copy * dx;
         oy = py + copy * dy;
         oz = pz + copy * dz;
         grid.checkLayer(y0 + oy);
         grid.checkLayer(y1 + oy);
         position(ax + ox, y0 + oy, az + oz);
         position(bx + ox, y1 + oy, bz + oz);
         if (mode === 'line' && steps > 0) {
            for (let i = 0; i <= steps; i++) {
               const x = Math.round(from[0] + ((to[0] - from[0]) * i) / steps);
               const y = Math.round(from[1] + ((to[1] - from[1]) * i) / steps);
               const z = Math.round(from[2] + ((to[2] - from[2]) * i) / steps);
               place(x, y, z);
            }
            continue;
         }
         for (let y = y0; y <= y1; y++) {
            for (let z = z0; z <= z1; z++) {
               for (let x = x0; x <= x1; x++) {
                  if (!contains(mode, area, x, y, z)) continue;
                  place(x, y, z);
               }
            }
         }
      }
      return touches;
   }
   return { cost, draw };
}

/**
 * Apply ordered construction and terrain operations to an isolated grid, including each translated range.
 * @param grid Mutable work area. Discard on failure.
 * @param version Installed client for block validation.
 * @param edits Inclusive selections and ordered pattern instances with optional repetitions.
 * @param origin Absolute coordinates added to every root operation or stamp pivot, zero by default.
 * @returns Number of changed cell writes including repeated edits.
 */
export function apply(
   grid: Grid,
   version: string,
   edits: z.infer<typeof operations>,
   origin: Point = [0, 0, 0]
): number {
   let touches = 0;
   let remaining = 1_000_000;
   const identity: z.infer<typeof stamp> = { at: [0, 0, 0] };
   for (const operation of edits) {
      if ('terrain' in operation) {
         const area = box(operation.from, operation.to ?? operation.from);
         remaining -= area.total;
         if (remaining < 0)
            throw new UserError('Divide el lote en operaciones de hasta 1 000 000 de posiciones.');
         const only =
            operation.only &&
            new Set(
               operation.only.map((key) =>
                  key.startsWith('minecraft:') ? key : 'minecraft:' + key
               )
            );
         for (let y = area.y0; y <= area.y1; y++)
            for (let z = area.z0; z <= area.z1; z++)
               for (let x = area.x0; x <= area.x1; x++)
                  touches += Number(
                     grid.terrain(
                        x + origin[0],
                        y + origin[1],
                        z + origin[2],
                        operation.terrain,
                        only
                     )
                  );
         continue;
      }
      const { pattern, stamps } =
         'pattern' in operation ? operation : { pattern: [operation], stamps: [identity] };
      const cache = new Map<number, ReturnType<typeof prepare>[]>();
      for (const { at, rotate = 0, repeat } of stamps) {
         let parts = cache.get(rotate);
         if (!parts) {
            parts = pattern.map((edit) => prepare(grid, version, edit, rotate));
            cache.set(rotate, parts);
         }
         const count = repeat?.count ?? 1;
         remaining -= count * parts.reduce((total, part) => total + part.cost, 0);
         if (remaining < 0)
            throw new UserError(
               'Divide el lote en operaciones que recorran hasta 1 000 000 de posiciones por llamada.'
            );
         const [dx, dy, dz] = spin(repeat?.offset ?? [0, 0, 0], { x: 0, y: rotate });
         for (let copy = 0; copy < count; copy++) {
            const x = origin[0] + at[0] + copy * dx;
            const y = origin[1] + at[1] + copy * dy;
            const z = origin[2] + at[2] + copy * dz;
            for (const part of parts) touches += part.draw(x, y, z);
         }
      }
   }
   return touches;
}
