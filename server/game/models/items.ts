import type { Face, Point } from '../../../shared/types.ts';
import { UserError } from '../../core/limits.ts';
import { corners } from './faces.ts';
import { json } from '../resources/json.ts';
import { model } from './model.ts';
import type { Resources } from '../resources/resources.ts';
import { pixels } from '../resources/texture.ts';

const names = new WeakMap<Resources, Record<string, unknown>>();

/** Select a plain inventory sprite or shrink a block model onto the frame backing.
 * @param assets Client with the item and block art and English registry labels.
 * @param item Bare vanilla identifier, without arbitrary components or file paths.
 * @param glow Whether to keep the displayed item illuminated in darkness.
 * @returns Rotatable faces in south-facing frame coordinates.
 */
export function displayedItem(assets: Resources, item: string, glow: boolean): Face[] {
   const words = names.get(assets) ?? json(assets.files.get('assets/minecraft/lang/en_us.json'));
   names.set(assets, words);
   const light = glow ? 15 : 0;
   const texture =
      'item/' + item + (['compass', 'clock', 'recovery_compass'].includes(item) ? '_00' : '');
   if (
      (words['item.minecraft.' + item] || words['block.minecraft.' + item]) &&
      pixels(assets, texture)
   )
      return [
         {
            vertices: corners('south', [-0.25, -0.25, 0], [0.25, 0.25, 1 / 32]),
            texture,
            light,
            moving: true,
            ambientOcclusion: false,
            uv: [
               [0, 0],
               [0, 1],
               [1, 1],
               [1, 0],
            ],
         },
      ];
   if (assets.client && assets.ids.includes(item) && words['block.minecraft.' + item]) {
      const source = model(assets.client.installation.id, item);
      if (
         source.faces.length &&
         source.faces.length <= 96 &&
         !source.faces.some((face) => face.fluid)
      )
         return source.faces.map((face) => ({
            ...face,
            vertices: face.vertices.map(([x, y, z]): Point => [
               (0.5 - x) / 2,
               (y - 0.5) / 2,
               (1 - z) / 2 + 1 / 64,
            ]),
            cull: undefined,
            light,
            moving: true,
            ambientOcclusion: false,
         }));
   }
   throw new UserError(
      'No se puede mostrar ' +
         item +
         ' en un marco de esta versión. Usa un objeto simple como book o diamond.'
   );
}
