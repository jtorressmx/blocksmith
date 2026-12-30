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
 * Delete a project and cascade to its snapshots.
 * @param id Identifier explicitly selected by the user.
 * @returns Nothing.
 */
export function remove(id: string): void {
   if (!database.prepare('DELETE FROM projects WHERE id=?').run(id).changes) {
      throw new UserError('El proyecto no existe.');
   }
}
