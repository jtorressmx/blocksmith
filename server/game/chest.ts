import type { Point } from '../../shared/types.ts';
import type { Element, Surface } from './shapes.ts';
import type { State } from './state.ts';
import { pixels } from './texture.ts';

/** Map the closed case, lid and latch onto Java's individual chest sheets.
 * @param state Validated chest with its single or paired placement.
 * @returns North-facing pieces, or undefined for clients without split chest sheets.
 */
export function chest(state: State): Element[] | undefined {
   const { id, fields } = state;
   const { assets } = state.entry;
   const type = fields.type;
   const material = id === 'chest' ? 'normal' : id.replace(/^waxed_/, '').replace(/_chest$/, '');
   const paired = type === 'left' || type === 'right';
   const texture = 'entity/chest/' + material + (paired ? '_' + type : '');
   if (!pixels(assets, 'entity/chest/normal_left') || !pixels(assets, texture)) return;

   /** Convert pixel boundaries from the 64-pixel sheet into native model UVs.
    * @param u Start column before horizontal mirroring.
    * @param v Top vertex row in texture space.
    * @param width Width of the face in texels.
    * @param end Bottom vertex row in texture space.
    * @returns One face aligned with the north-facing entity.
    */
   function crop(u: number, v: number, width: number, end: number): Surface {
      return { texture, uv: [(u + width) / 4, v / 4, u / 4, end / 4] };
   }

   /** Unwrap an entity box, omitting the shared wall between paired halves.
    * @param from Minimum corner in model units.
    * @param to Maximum corner in model units.
    * @param row First pixel row of the box cap.
    * @returns Closed exterior faces, including the two horizontal caps.
    */
   function piece(from: Point, to: Point, row: number): Element {
      const width = to[0] - from[0];
      const depth = to[2] - from[2];
      const bottom = row + depth;
      const top = bottom + to[1] - from[1];
      const faces: Element['faces'] = {
         north: crop(2 * depth + width, top, width, bottom),
         south: crop(depth, top, width, bottom),
         up: crop(depth + width, row, width, bottom),
         down: crop(depth, bottom, width, row),
      };
      if (type !== 'left') faces.east = crop(0, top, depth, bottom);
      if (type !== 'right') faces.west = crop(depth + width, top, depth, bottom);
      return { from, to, faces };
   }

   const start = type === 'right' ? 0 : 1;
   const end = type === 'left' ? 16 : 15;
   const base = piece([start, 0, 1], [end, 9, 15], 19);
   const lid = piece([start, 9, 1], [end, 14, 15], 0);
   const lock = type === 'left' ? 15 : type === 'right' ? 0 : 7;
   const latch = piece([lock, 8, 0], [lock + (paired ? 1 : 2), 12, 1], 0);
   delete base.faces.up;
   delete lid.faces.down;
   delete latch.faces.south;
   return [base, lid, latch];
}
