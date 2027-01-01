import type { z } from 'zod';

import { checkEntityHeights, checkFrames, entities } from './entity-schema.ts';
import { save } from '../projects/history.ts';
import { checkMapCell, UserError } from '../limits.ts';
import { stored } from '../projects/queries.ts';
import { pinModel, usedWorkshop } from './workshop.ts';

/** Replace the population inside the playable area while preserving places and block instructions.
 * @param id Project identifier.
 * @param revision Last observed revision.
 * @param placements Complete requested population, including any existing entities to keep.
 * @param dryRun Validate without writing history.
 * @returns Saved or proposed population with its project summary and layer reference.
 */
export function setEntities(
   id: string,
   revision: number,
   placements: z.input<typeof entities>,
   dryRun: boolean
) {
   const {
      blocks,
      palette,
      inputs,
      layers,
      excavated,
      entities: previous = [],
      workshop,
      guideRevision,
      map,
      agentPlaces,
      ...project
   } = stored(id);
   if (project.revision !== revision)
      throw new UserError('La revisión cambió. Consulta inspect_project antes de editar.');
   const next = entities.parse(placements);
   if (next.length && !blocks.length && !project.world?.biomeMap)
      throw new UserError('Añade bloques antes de colocar entidades.');
   checkEntityHeights(next, layers);
   checkFrames(project.version, next);
   const assets = { ...workshop };
   for (const figure of next)
      if ('model' in figure) pinModel(assets, project.version, figure.model, true);
   const selected = usedWorkshop(palette, next, assets);
   for (const entity of next) checkMapCell(project.world, ...entity.position);
   if (dryRun || JSON.stringify(next) === JSON.stringify(previous))
      return { saved: false, project: { ...project, layers }, entities: next };
   const updated = save(id, revision, {
      blocks,
      palette,
      inputs,
      layers,
      excavated,
      entities: next,
      workshop: selected,
      builtWithMcp: project.builtWithMcp,
      map,
      agentPlaces,
      guideRevision: guideRevision ?? project.snapshot,
   });
   return { saved: true, project: { ...updated, layers }, entities: next };
}
