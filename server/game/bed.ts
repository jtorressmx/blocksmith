import type { Resources } from './resources.ts';
import type { Element, Surface } from './shapes.ts';
import { pixels } from './texture.ts';

/**
 * Map one north-facing half to the installed bed sheet, including its two outer legs.
 * @param assets Local client whose textures match this palette.
 * @param color Dye name from the validated bed ID.
 * @param head Whether this is the pillow end.
 * @returns A frame and legs, or undefined for clients without the square entity sheet.
 */
export function bed(assets: Resources, color: string, head: boolean): Element[] | undefined {
   const texture = 'entity/bed/' + color;
   const sheet = pixels(assets, texture);
   if (!sheet || sheet.length < 33) return;
   const header = new DataView(sheet.buffer, sheet.byteOffset, sheet.byteLength);
   const size = header.getUint32(16);
   if (size < 64 || size % 64 || size !== header.getUint32(20)) return;

   /**
    * Convert pixel boundaries on the 64-unit sheet to model UVs.
    * @param left First U coordinate.
    * @param top First V coordinate.
    * @param right Opposite U coordinate.
    * @param bottom Opposite V coordinate.
    * @param rotation Clockwise UV rotation in degrees.
    * @returns The textured face including any flips and rotation.
    */
   function crop(left: number, top: number, right: number, bottom: number, rotation = 0): Surface {
      return { texture, uv: [left / 4, top / 4, right / 4, bottom / 4], rotation };
   }

   /**
    * Fit a wooden foot under the exposed end of this bed half.
    * @param x West edge of the foot in sixteenths of a block.
    * @param v Top of its texture strip.
    * @returns The leg geometry with an unexposed top.
    */
   function leg(x: number, v: number): Element {
      const z = head ? 0 : 13;
      return {
         from: [x, 0, z],
         to: [x + 3, 3, z + 3],
         faces: {
            west: crop(50, v + 3, 53, v + 6),
            north: crop(53, v + 3, 56, v + 6),
            east: crop(56, v + 3, 59, v + 6),
            south: crop(59, v + 3, 62, v + 6),
            down: crop(56, v, 59, v + 3),
         },
      };
   }

   const row = head ? 6 : 28;
   const frame: Element = {
      from: [0, 3, 0],
      to: [16, 9, 16],
      faces: {
         up: crop(6, row, 22, row + 16),
         down: crop(44, row + 16, 28, row),
         west: crop(0, row, 6, row + 16, 270),
         east: crop(22, row, 28, row + 16, 90),
         north: head ? crop(22, 6, 6, 0) : crop(22, 28, 38, 22),
         south: crop(38, 28, 22, 22),
      },
   };
   return [frame, leg(0, head ? 0 : 12), leg(13, head ? 6 : 18)];
}
