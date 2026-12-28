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

/** Check actual exterior cells and figure identities, including implicit neighbor edits.
 * @param previous Exterior associated with the last displayed view.
 * @param next Exterior requested by a new model.
 * @returns Whether the previous unlit pass still represents the entire exterior.
 */
export function sameExterior(previous: Build, next: Build) {
   if (previous === next) return true;
   if (
      previous.version !== next.version ||
      previous.count !== next.count ||
      previous.entities?.length !== next.entities?.length ||
      previous.entities?.some((entity, i) => entity !== next.entities?.[i])
   )
      return false;
   const samePalette = previous.palette === next.palette;
   for (let i = 0; i < next.count; i++) {
      const a = previous.blocks[i];
      const b = next.blocks[i];
      if (samePalette && a === b) continue;
      if (
         a[0] !== b[0] ||
         a[1] !== b[1] ||
         a[2] !== b[2] ||
         previous.palette[a[3]] !== next.palette[b[3]]
      )
         return false;
   }
   return true;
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
