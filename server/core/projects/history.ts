import type { Project } from '../../../shared/types.ts';
import { snapshot } from './create.ts';
import { database, transaction } from './database.ts';
import type { Blueprint } from '../geometry.ts';
import { UserError } from '../limits.ts';
import { project } from './queries.ts';

/**
 * Advance the revision inside a transaction, rejecting stale agent writes.
 * @param id Project identifier.
 * @param revision Last revision observed by the caller.
 * @returns Nothing.
 */
export function advance(id: string, revision: number): void {
   const changed = database
      .prepare('UPDATE projects SET updated=?,revision=revision+1 WHERE id=? AND revision=?')
      .run(Date.now(), id, revision);
   if (!changed.changes)
      throw new UserError('El proyecto cambió. Vuelve a consultarlo antes de editar.');
}

/**
 * Publish a complete edit while retaining ten undo steps.
 * @param id Project identifier.
 * @param revision Source revision.
 * @param build Validated compact geometry.
 * @returns Updated project summary.
 */
export function save(id: string, revision: number, build: Blueprint): Project {
   const data = snapshot(build);
   return transaction(() => {
      advance(id, revision);
      database
         .prepare('INSERT INTO snapshots VALUES(?,?,?,?,?,?,?)')
         .run(id, revision + 1, ...data);
      database
         .prepare(
            `DELETE FROM snapshots WHERE id=? AND sequence < (
         SELECT sequence FROM snapshots WHERE id=? ORDER BY sequence DESC LIMIT 1 OFFSET 10
      )`
         )
         .run(id, id);
      return project(id);
   });
}

/**
 * Undo the most recent block, entity or map edit without rewinding project identity or name.
 * @param id Project identifier.
 * @param revision Optional last observed revision, checked under the writer lock.
 * @returns The restored dimensions and monotonically increasing revision.
 */
export function undo(id: string, revision?: number): Project {
   return transaction(() => {
      const current = project(id);
      advance(id, revision ?? current.revision);
      const deleted = database
         .prepare(
            `DELETE FROM snapshots WHERE id=? AND sequence=(
         SELECT MAX(sequence) FROM snapshots WHERE id=? HAVING COUNT(*) > 1
      )`
         )
         .run(id, id);
      if (!deleted.changes) throw new UserError('No hay cambios para deshacer.');
      return project(id);
   });
}
