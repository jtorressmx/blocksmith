import { z } from 'zod';

import { box } from '../../shared/map.ts';
import type { Point } from '../../shared/types.ts';
import { type Grid, placement } from './grid.ts';
import { position, UserError } from './limits.ts';
import { point } from './selection.ts';
import { writer } from './write.ts';

const state = z.string().min(1).max(512);
const shape = z.enum(['solid', 'shell', 'walls', 'line', 'cylinder', 'ring', 'cone', 'ellipsoid']);
export const operations = z
   .array(
      z.strictObject({
         from: point.describe(
            'Project [x,y,z] or relative [dx,dy,dz] when this batch specifies origin.'
         ),
         to: point
            .optional()
            .describe('Inclusive opposite corner in the same frame as from. Omit for one cell.'),
         state: state.describe(
            'Java block with optional properties. Omit half or part to place both cells of tall plants, doors or beds. Specify it for single-cell edits. Use air to erase.'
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
               'Fit the inclusive box. Default solid. Shell preserves the interior. Walls omit floor and ceiling. Line joins endpoints. Cylinder fills an XZ ellipse at each Y. Ring traces its connected wall. Cone makes a hollow roof from low Y to high Y. Ellipsoid is solid.'
            ),
         repeat: z
            .strictObject({
               count: z.int().min(1).max(256).describe('Total copies including the original.'),
               offset: point.describe('Shift [dx,dy,dz] per copy, e.g. [4,0,0] for columns.'),
            })
            .optional()
            .describe(
               'Repeat this operation before the next one. Each copy counts against the cell budget.'
            ),
      })
   )
   .min(1)
   .max(2048);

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
 * Measure squared distance along one normalized axis, centering even spans on both middle cells.
 * @param delta Twice the distance in blocks from the geometric center.
 * @param diameter Inclusive axis length in blocks.
 * @returns The axis contribution to the ellipse or ellipsoid equation.
 */
function distance(delta: number, diameter: number): number {
   const center = diameter % 2 === 0 ? 1 : 0;
   return (delta * delta - center) / (diameter * diameter - center);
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
 * Apply ordered construction operations to an isolated grid, including each translated range.
 * @param grid Mutable work area. Discard on failure.
 * @param version Installed client for block validation.
 * @param edits Inclusive selections, optional masks, sampling fractions, translations and target states.
 * @param origin Absolute coordinates added to every operation, zero by default.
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
   for (const {
      from,
      to = from,
      state,
      mode = 'solid',
      replace,
      stack,
      repeat,
      chance = 1,
   } of edits) {
      const write = writer(grid, version, state, replace, stack);
      let salt = 1;
      const target = chance < 1 ? placement(version, state)[0] : '';
      if (chance < 1) for (const char of target) salt = Math.imul(salt, 31) + char.charCodeAt(0);

      /**
       * Apply the material and exact-state masks to one translated cell.
       * @param x Eastward position.
       * @param y Height.
       * @param z Southward position.
       * @returns Nothing.
       */
      function place(x: number, y: number, z: number): void {
         if (chance < 1 && sample(x, y, z, salt) >= chance) return;
         touches += write(x, y, z);
      }

      const area = box(from, to);
      const { x0, x1, y0, y1, z0, z1, total } = area;
      const steps = Math.max(x1 - x0, y1 - y0, z1 - z0);
      const count = repeat?.count ?? 1;
      const [dx, dy, dz] = repeat?.offset ?? [0, 0, 0];
      remaining -= count * (mode === 'line' ? steps + 1 : total);
      if (remaining < 0)
         throw new UserError(
            'Divide el lote en operaciones que recorran hasta 1 000 000 de posiciones por llamada.'
         );
      for (let copy = 0; copy < count; copy++) {
         const ox = origin[0] + copy * dx;
         const oy = origin[1] + copy * dy;
         const oz = origin[2] + copy * dz;
         grid.checkLayer(y0 + oy);
         grid.checkLayer(y1 + oy);
         position(x0 + ox, y0 + oy, z0 + oz);
         position(x1 + ox, y1 + oy, z1 + oz);
         if (mode === 'line' && steps > 0) {
            for (let i = 0; i <= steps; i++) {
               const x = Math.round(from[0] + ((to[0] - from[0]) * i) / steps);
               const y = Math.round(from[1] + ((to[1] - from[1]) * i) / steps);
               const z = Math.round(from[2] + ((to[2] - from[2]) * i) / steps);
               place(x + ox, y + oy, z + oz);
            }
            continue;
         }
         for (let y = y0; y <= y1; y++) {
            for (let z = z0; z <= z1; z++) {
               for (let x = x0; x <= x1; x++) {
                  if (!contains(mode, area, x, y, z)) continue;
                  place(x + ox, y + oy, z + oz);
               }
            }
         }
      }
   }
   return touches;
}
