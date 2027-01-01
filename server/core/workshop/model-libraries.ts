import { randomUUID } from 'node:crypto';

import {
   libraryChange,
   modelCardChange,
   type ModelLibrary,
   modelLibrary,
} from '../../../shared/model-libraries.ts';
import { database, transaction } from '../projects/database.ts';
import { UserError } from '../limits.ts';

/** Read the gallery groups and their references in a single snapshot.
 * @param id Optional exact library identifier.
 * @returns Named collections, including empty groups, without any model data.
 */
export function modelLibraries(id?: string): ModelLibrary[] {
   const rows = database
      .prepare(
         `SELECT l.id, l.name, l.revision,
            json_group_array(m.model) FILTER (WHERE m.model IS NOT NULL) AS ids
          FROM model_libraries l LEFT JOIN model_memberships m ON l.id = m.library
          WHERE ? IS NULL OR l.id = ?
          GROUP BY l.id ORDER BY l.name COLLATE NOCASE, l.id`
      )
      .all(id ?? null, id ?? null);
   if (id && !rows.length) throw new UserError('No se encontró la librería.');
   return rows.map(({ ids, ...group }) =>
      modelLibrary.parse({ ...group, modelIds: JSON.parse(String(ids)) })
   );
}

/** Save gallery organization atomically, preserving every model and its revision.
 * @param input Create, replace or remove request from the gallery.
 * @returns The selected library ID, or null when the group was removed.
 */
export function changeModelLibrary(input: unknown): string | null {
   const change = libraryChange.parse(input);
   const id = change.id ?? randomUUID();
   return transaction(() => {
      const current = database.prepare('SELECT revision FROM model_libraries WHERE id=?').get(id);
      if (change.action === 'create') {
         if (current) throw new UserError('Ese ID de librería ya está en uso.');
         database
            .prepare('INSERT INTO model_libraries (id, name, revision) VALUES (?, ?, ?)')
            .run(id, change.name, Date.now());
      } else {
         if (current?.revision !== change.revision)
            throw new UserError('La librería cambió. Vuelve a abrirla para ver los cambios.');
         if (change.action === 'remove') {
            database.prepare('DELETE FROM model_libraries WHERE id=?').run(id);
            return null;
         }
         database
            .prepare('UPDATE model_libraries SET name=?, revision=revision+1 WHERE id=?')
            .run(change.name, id);
         database.prepare('DELETE FROM model_memberships WHERE library=?').run(id);
      }
      const ids = [...new Set(change.modelIds)];
      const result = database
         .prepare(
            `INSERT INTO model_memberships (library, model)
             SELECT ?, id FROM voxel_models WHERE id IN (SELECT value FROM json_each(?))`
         )
         .run(id, JSON.stringify(ids));
      if (result.changes !== ids.length)
         throw new UserError('Uno de los modelos ya no está en la galería.');
      return id;
   });
}

/** Move or remove one publication without overwriting concurrent group edits.
 * @param input Model ID, expected revision and, for a move, source and destination groups.
 * @returns Nothing after committing the model and membership changes together.
 */
export function changeModelCard(input: unknown): void {
   const change = modelCardChange.parse(input);
   const { id } = change;
   transaction(() => {
      const model = database.prepare('SELECT revision FROM voxel_models WHERE id=?').get(id);
      if (model?.revision !== change.revision)
         throw new UserError('El modelo cambió. Vuelve a abrir el menú y reintenta.');

      const current = database
         .prepare('SELECT library FROM model_memberships WHERE model=?')
         .all(id)
         .map(({ library }) => String(library));
      const affected = new Set(current);
      if (change.action === 'move') {
         const expected = new Set(change.from);
         if (expected.size !== affected.size || current.some((library) => !expected.has(library)))
            throw new UserError('Las librerías del modelo cambiaron. Vuelve a abrir el menú.');
         if (change.to !== null) {
            const [destination] = modelLibraries(change.to);
            if (!affected.has(change.to) && destination.modelIds.length >= 10000)
               throw new UserError('La librería está llena.');
            affected.add(change.to);
         }
      }

      database.prepare('DELETE FROM model_memberships WHERE model=?').run(id);
      if (change.action === 'remove') {
         database.prepare('DELETE FROM voxel_models WHERE id=?').run(id);
      } else if (change.to !== null) {
         database
            .prepare('INSERT INTO model_memberships (library, model) VALUES (?, ?)')
            .run(change.to, id);
      }
      const revise = database.prepare('UPDATE model_libraries SET revision=revision+1 WHERE id=?');
      for (const library of affected) revise.run(library);
   });
}
