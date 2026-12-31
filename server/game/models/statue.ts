import type { Point } from '../../../shared/types.ts';
import type { Element } from './shapes.ts';
import { copper } from '../resources/skins.ts';
import { skinBox } from './skin-box.ts';
import type { State } from '../states/state.ts';
import { pixels } from '../resources/texture.ts';

/** Assemble a north-facing statue with the selected oxidation and limb pose.
 * @param state Validated copper statue block, including waxed variants.
 * @returns Static cuboids in model units, or an empty list when the sheet is missing.
 */
export function statue(state: State): Element[] {
   const stage = state.id.includes('oxidized')
      ? 3
      : state.id.includes('weathered')
        ? 2
        : state.id.includes('exposed')
          ? 1
          : 0;
   const texture = 'entity/' + copper[stage];
   if (!pixels(state.entry.assets, texture)) return [];
   const pose = state.fields.copper_golem_pose;
   const seated = pose === 'sitting';
   const running = pose === 'running';
   const star = pose === 'star';
   const scale = 2 / 3;
   const base = seated ? 2 : running ? -0.39 : star ? -0.46 : 0;
   const elements: Element[] = [];

   /** Position one piece, optionally swinging a limb about its attachment.
    * @param center Relative center before rotation.
    * @param size Width, height and depth in skin pixels.
    * @param u Horizontal texture origin.
    * @param v Vertical texture origin.
    * @param angle Limb rotation in degrees.
    * @returns Nothing.
    */
   function part(center: Point, size: Point, u: number, v: number, angle = 0) {
      const [x, y, z] = center;
      const pivot: Point = [8 + x * scale, (y - base) * scale, 8 + z * scale];
      const piece = skinBox(texture, pivot, size, u, v, scale);
      if (angle) {
         pivot[1] += (size[1] / 2 - 1) * scale;
         piece.rotation = { axis: star ? 'z' : 'x', angle, origin: pivot };
      }
      elements.push(piece);
   }
   part([0, 8, 0], [8, 6, 6], 0, 15);
   part([0, 13.5, 0], [8, 5, 10], 0, 0);
   part([0, 12.5, -6], [2, 3, 2], 56, 0);
   part([0, 18, 0], [2, 4, 2], 37, 8);
   part([0, 22, 0], [4, 4, 4], 37, 0);
   for (const s of [-1, 1]) {
      part(
         [s * 2, 2.5, 0],
         [4, 5, 4],
         s < 0 ? 0 : 16,
         27,
         seated ? 90 : running ? s * 38 : star ? s * 30 : 0
      );
      part(
         [s * 5.5, 6, 0],
         [3, 10, 4],
         s < 0 ? 36 : 50,
         16,
         star ? s * 125 : running ? -s * 55 : seated ? 65 : 0
      );
   }
   return elements;
}
