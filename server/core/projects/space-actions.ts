import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';

import type { SpaceRemoval } from '../../../shared/spaces.ts';
import { UserError } from '../limits.ts';
import { currentSpace, database, findSpace, retireSpace } from './database.ts';

const removal = z.strictObject({ token: z.string().length(64), mode: z.enum(['keep', 'delete']) });

/** Bind a confirmation to the exact project and revisions being shown. No inputs.
 * @returns Counts of saved resources and an opaque token for the removal dialog.
 */
export function spaceRemoval(): SpaceRemoval {
   const space = currentSpace();
   if (!space) throw new UserError('Selecciona el proyecto que quieres eliminar.');
   const hash = createHash('sha256').update(JSON.stringify(findSpace(space.id)));
   /** Include the identity and revision of each saved entry in stable order.
    * @param table Internal resource table.
    * @returns Entry count.
    */
   function count(table: 'projects' | 'voxel_models' | 'model_libraries' | 'model_plans') {
      const rows = database.prepare(`SELECT id,name,revision FROM ${table} ORDER BY id`).all();
      hash.update(JSON.stringify(rows));
      return rows.length;
   }
   return {
      builds: count('projects'),
      models: count('voxel_models'),
      libraries: count('model_libraries'),
      plans: count('model_plans'),
      token: hash.digest('hex'),
   };
}

// Parents precede children. Only content-addressed resources can be shared by ID.
const tables = [
   'projects',
   'snapshots',
   'overworlds',
   'visual_assets',
   'sound_assets',
   'sound_files',
   'voxel_models',
   'model_sheets',
   'model_plans',
   'model_libraries',
   'model_memberships',
] as const;

/** Stream one table to the global library without decoding or replacing existing designs.
 * @param source Locked project database.
 * @param destination Locked global database.
 * @param table Trusted schema name, identical across project databases.
 * @returns Nothing. Any identity conflict outside shared assets rolls back the transfer.
 */
function preserve(source: DatabaseSync, destination: DatabaseSync, table: (typeof tables)[number]) {
   const rows = source.prepare('SELECT * FROM ' + table);
   const fields = rows.columns().map((column) => column.name);
   const shared = ['visual_assets', 'sound_assets', 'sound_files'].includes(table);
   const insert = destination.prepare(
      `INSERT INTO ${table} (${fields.join(',')}) VALUES (${fields.map(() => '?').join(',')})${shared ? ' ON CONFLICT(id) DO NOTHING' : ''}`
   );
   const keep =
      table === 'projects'
         ? destination.prepare('INSERT INTO retained_builds (id) VALUES (?)')
         : undefined;
   for (const row of rows.iterate()) {
      insert.run(...fields.map((key) => row[key]));
      keep?.run(row.id);
   }
}

/** Lock the project while transferring its contents and retiring its directory entry.
 * @param input Explicit keep/delete decision and token from the confirmation dialog.
 * @returns Nothing. The directory and any retained items commit together before source cleanup.
 */
export function removeSpace(input: unknown) {
   const { mode, token } = removal.parse(input);
   retireSpace((source, destination) => {
      if (spaceRemoval().token !== token)
         throw new UserError(
            'El proyecto cambió. Vuelve a abrir el diálogo para revisar su contenido.'
         );
      if (mode === 'keep') for (const table of tables) preserve(source, destination, table);
      source.exec(`
         DELETE FROM overworlds;
         DELETE FROM projects;
         DELETE FROM model_plans;
         DELETE FROM model_libraries;
         DELETE FROM voxel_models;
         DELETE FROM model_activity;
         DELETE FROM visual_assets;
         DELETE FROM sound_assets;
         DELETE FROM preferences;
      `);
   });
}
