import { randomUUID } from 'node:crypto';

import type { Project } from '../../shared/types.ts';
import { projectName } from './create.ts';
import { database, transaction } from './database.ts';
import { UserError } from './limits.ts';
import { project } from './queries.ts';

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
 * Fork only the latest geometry, leaving history with the original project.
 * @param id Existing project identifier.
 * @returns A new project with its own revision sequence.
 */
export function duplicate(id: string): Project {
   return transaction(() => {
      const original = project(id);
      const copy = randomUUID();
      const name =
         'Copia de ' +
         original.name
            .slice(0, 71)
            .replace(/[\uD800-\uDBFF]$/, '')
            .trimEnd();
      const now = Date.now();
      database
         .prepare('INSERT INTO projects VALUES(?,?,?,?,?,1)')
         .run(copy, name, original.version, now, now);
      database
         .prepare(
            `INSERT INTO snapshots
         SELECT ?,1,count,x,y,z,data FROM snapshots
         WHERE id=? ORDER BY sequence DESC LIMIT 1`
         )
         .run(copy, id);
      return project(copy);
   });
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
