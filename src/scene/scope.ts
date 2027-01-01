import { box, extent, inside } from '../../shared/map.ts';
import type { Build, Zone } from '../../shared/types.ts';

const sources = new WeakMap<Build, { model: Build; zone: Zone }>();

/** Find the project owning the palette and entity set for a render pass.
 * @param build Whole model or one side of a zone cut.
 * @returns The original immutable model for this snapshot.
 */
export function assetSource(build: Build) {
   return sources.get(build)?.model ?? build;
}

/** Check actual exterior cells and figure identities, including implicit neighbor edits.
 * @param previous Exterior associated with the last displayed view.
 * @param next Exterior requested by a new model.
 * @returns Whether the previous geometry and light samples still represent the entire exterior.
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

/** Keep the saved exterior while a draft preserves its cells, material indices and figures.
 * @param model Saved or provisional whole project.
 * @param zone Optional inclusive selection in project coordinates.
 * @param saved Exterior of the saved selection, when available.
 * @returns Interactive geometry and the exterior only when both sides have blocks.
 */
export function splitView(
   model: Build,
   zone?: Zone,
   saved?: Build
): { build: Build; surroundings?: Build } {
   if (!zone) return { build: model };
   const area = box(zone.from, zone.to);
   const source = { model, zone };
   const prior = saved && sources.get(saved);
   let reference =
      prior?.zone === zone &&
      prior.model.version === model.version &&
      prior.model.palette === model.palette &&
      prior.model.entities === model.entities
         ? saved
         : undefined;
   const interior: Build['blocks'] = [];
   let exterior: Build['blocks'] = [];
   let matched = 0;
   for (const cell of model.blocks) {
      if (reference?.blocks[matched] === cell) {
         matched++;
         continue;
      }
      if (inside(area, cell[0], cell[1], cell[2])) {
         interior.push(cell);
         continue;
      }
      if (reference) {
         exterior = reference.blocks.slice(0, matched);
         reference = undefined;
      }
      exterior.push(cell);
   }
   if (reference && matched < reference.count) {
      exterior = reference.blocks.slice(0, matched);
      reference = undefined;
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
      sources.set(view, source);
      return view;
   }

   const build = part(interior);
   if (!interior.length) return { build };
   return { build, surroundings: reference ?? (exterior.length ? part(exterior) : undefined) };
}
