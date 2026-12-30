import type { Project } from '../../shared/types.ts';
import { terrainBytes } from '../world/storage.ts';
import { insert, projectName } from './create.ts';
import { database, transaction } from './database.ts';
import { UserError } from './limits.ts';
import { project, stored } from './queries.ts';

/**
 * Rename a project and signal a revision change to other clients.
 * @param id Existing project identifier.
 * @param name New display name.
 * @returns Refreshed project metadata.
 */
export function rename(id: string, name: string): Project {
   const clean = projectName(name);
   return transaction(() => {
      database
         .prepare('UPDATE projects SET name=?,updated=?,revision=revision+1 WHERE id=?')
         .run(clean, Date.now(), id);
      return project(id);
   });
}

/**
 * Fork the active build with its resolved map authorship and independent history.
 * @param id Existing project identifier.
 * @returns A new project with its own revision sequence.
 */
export function duplicate(id: string): Project {
   const original = stored(id);
   const name =
      'Copia de ' +
      original.name
         .slice(0, 71)
         .replace(/[\uD800-\uDBFF]$/, '')
         .trimEnd();
   return insert(
      name,
      original.version,
      original,
      original.world ? { world: original.world, data: terrainBytes(id) } : undefined
   );
}

/**
 * Explicitly release any protected terrain and delete its project and snapshots atomically.
 * @param id Identifier explicitly selected by the user.
 * @returns Nothing.
 */
export function remove(id: string): void {
   transaction(() => {
      database.prepare('DELETE FROM overworlds WHERE id=?').run(id);
      if (!database.prepare('DELETE FROM projects WHERE id=?').run(id).changes) {
         throw new UserError('El proyecto no existe.');
      }
   });
}

/** Discard a stopped workspace only if its observed revision has neither blocks nor terrain.
 * @param id Project selected by the caller.
 * @param revision Revision at which the caller stopped work.
 * @returns Whether the project and its history were removed.
 */
export function discardEmpty(id: string, revision: number): boolean {
   return Boolean(
      database
         .prepare(
            `DELETE FROM projects WHERE id=? AND revision=?
               AND NOT EXISTS (SELECT 1 FROM overworlds WHERE id=projects.id)
               AND (SELECT count FROM snapshots WHERE id=projects.id ORDER BY sequence DESC LIMIT 1)=0`
         )
         .run(id, revision).changes
   );
}
