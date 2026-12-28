import { box, extent, inside } from '../../shared/map.ts';
import type { Build, Zone } from '../../shared/types.ts';

const sources = new WeakMap<Build, Build>();

/** Find the complete palette and entity set shared by both render passes.
 * @param build Whole model or one side of a zone cut.
 * @returns The original immutable model for this snapshot.
 */
export function assetSource(build: Build) {
   return sources.get(build) ?? build;
}

/** Split a view in one pass without copying coordinates or renumbering states.
 * @param model Saved or provisional whole project.
 * @param zone Optional inclusive selection in project coordinates.
 * @returns Interactive geometry and the exterior only when both sides have blocks.
 */
export function splitView(model: Build, zone?: Zone): { build: Build; surroundings?: Build } {
   if (!zone) return { build: model };
   const area = box(zone.from, zone.to);
   const interior: Build['blocks'] = [];
   const exterior: Build['blocks'] = [];
   for (const cell of model.blocks) {
      const [x, y, z] = cell;
      (inside(area, x, y, z) ? interior : exterior).push(cell);
   }

   /** Keep only figures on the same side of the cut as this pass.
    * @param blocks Cells belonging to the interior or exterior.
    * @returns A view with tight bounds and the original palette.
    */
   function part(blocks: Build['blocks']): Build {
      const view = {
         ...model,
         blocks,
         count: blocks.length,
         size: extent(blocks).size,
         entities: model.entities?.filter(
            ({ position }) => inside(area, ...position) === (blocks === interior)
         ),
         support: undefined,
      };
      sources.set(view, model);
      return view;
   }

   return {
      build: part(interior),
      surroundings: interior.length && exterior.length ? part(exterior) : undefined,
   };
}
