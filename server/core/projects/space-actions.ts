import { z } from 'zod';

import type { ProjectSpace, SpaceChoice } from '../../../shared/spaces.ts';
import { terrainBytes } from '../../world/storage.ts';
import { UserError } from '../limits.ts';
import { exportModelProject, importModelProject } from '../workshop/model-project.ts';
import { modelTarget } from '../workshop/model-schema.ts';
import { insert } from './create.ts';
import { currentSpace, database, inSpace } from './database.ts';
import { buildChoices, stored } from './queries.ts';

const source = modelTarget.extend({ kind: z.enum(['build', 'model']) });

/** Require an explicit destination for every transfer. No inputs.
 * @returns The project bound to the request.
 */
function destination() {
   const space = currentSpace();
   if (!space) throw new UserError('Elige un proyecto de destino.');
   return space;
}

/** Match any pinned release and declared edition before offering or copying a family.
 * @param space Destination with the selected catalog release.
 * @param id Optional individual candidate for a final revision check.
 * @returns Lightweight references from the current library.
 */
function modelChoices(space: ProjectSpace, id?: string) {
   const [loader, release] = space.target.split(':');
   const fields = modelTarget.extend({ name: z.string() });
   return database
      .prepare(
         `SELECT id,name,revision FROM voxel_models
      WHERE ($id IS NULL OR id=$id)
      AND coalesce(json_extract(design,'$.mod.target'),$target)=$target
      AND coalesce(json_extract(design,'$.purpose.target.edition'),$edition)=$edition
      AND coalesce(json_extract(design,'$.purpose.target.version'),$release)=$release
      ORDER BY updated DESC,rowid DESC`
      )
      .all({
         $id: id ?? null,
         $target: space.target,
         $edition: loader === 'fabric' ? 'java' : 'bedrock',
         $release: release,
      })
      .map((entry) => fields.parse(entry));
}

/** List standalone resources compatible with this project. No inputs.
 * @returns Builds followed by published model families, excluding private drafts.
 */
export function spaceChoices(): SpaceChoice[] {
   const space = destination();
   return inSpace(null, () => [
      ...buildChoices(space.version).map((item) => ({ ...item, kind: 'build' as const })),
      ...modelChoices(space).map((item) => ({ ...item, kind: 'model' as const })),
   ]);
}

/** Copy one standalone snapshot or portable model family with an independent identity.
 * @param input Observed item kind, identifier and revision.
 * @param signal Request cancellation during model import.
 * @returns The new entry. The source remains in its standalone library.
 */
export async function addToSpace(input: unknown, signal: AbortSignal) {
   const space = destination();
   const { kind, id, revision } = source.parse(input);
   if (kind === 'model') {
      const archive = inSpace(null, () => {
         if (modelChoices(space, id)[0]?.revision !== revision)
            throw new UserError('El modelo cambió o no es compatible con el proyecto.');
         return exportModelProject(id, revision);
      });
      return importModelProject(
         Buffer.from(archive.buffer, archive.byteOffset, archive.byteLength),
         signal
      );
   }
   const { build, terrain } = inSpace(null, () => {
      const build = stored(id);
      if (build.revision !== revision || build.version !== space.version)
         throw new UserError('La construcción cambió o no es compatible con el proyecto.');
      return {
         build,
         terrain: build.world ? { world: build.world, data: terrainBytes(id) } : undefined,
      };
   });
   return insert(build.name, build.version, build, terrain);
}
