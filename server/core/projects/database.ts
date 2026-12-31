import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { z } from 'zod';

import { modCatalogs } from '../../../shared/mod-releases.ts';
import type { ProjectSpace } from '../../../shared/spaces.ts';
import { UserError } from '../limits.ts';
import { dataDir } from '../../storage.ts';

export { dataDir };

/**
 * Open shared local storage, honoring the isolated in-memory test target.
 * @param file Internal profile filename.
 * @returns A database with foreign keys and a bounded wait for concurrent writers.
 */
function connect(file = 'projects.sqlite'): DatabaseSync {
   const memory = dataDir === ':memory:';
   if (!memory) mkdirSync(dataDir, { recursive: true });
   const connection = new DatabaseSync(memory ? ':memory:' : resolve(dataDir, file), {
      timeout: 5000,
   });
   connection.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS preferences (
         key TEXT PRIMARY KEY,
         value TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS model_activity (
         session TEXT NOT NULL,
         id TEXT NOT NULL,
         base INTEGER,
         updated INTEGER NOT NULL,
         name TEXT NOT NULL,
         style TEXT NOT NULL,
         size TEXT NOT NULL,
         count INTEGER NOT NULL,
         cover BLOB,
         PRIMARY KEY (session,id)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS voxel_models (
         id TEXT PRIMARY KEY,
         revision INTEGER NOT NULL,
         updated INTEGER NOT NULL,
         name TEXT NOT NULL,
         stage TEXT NOT NULL CHECK(stage IN ('sketch','final')),
         count INTEGER NOT NULL,
         stepCount INTEGER NOT NULL,
         size TEXT NOT NULL,
         design TEXT NOT NULL,
         cover BLOB NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS model_sheets (
         model TEXT PRIMARY KEY REFERENCES voxel_models(id) ON DELETE CASCADE,
         revision INTEGER NOT NULL,
         plan TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS model_plans (
         id TEXT PRIMARY KEY,
         name TEXT NOT NULL,
         model TEXT UNIQUE REFERENCES voxel_models(id) ON DELETE CASCADE,
         revision INTEGER,
         plan TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS model_libraries (
         id TEXT PRIMARY KEY,
         name TEXT NOT NULL,
         revision INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS model_memberships (
         library TEXT NOT NULL REFERENCES model_libraries(id) ON DELETE CASCADE,
         model TEXT NOT NULL REFERENCES voxel_models(id) ON DELETE CASCADE,
         PRIMARY KEY (library, model)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS visual_assets (
         id TEXT PRIMARY KEY,
         local TEXT,
         png BLOB,
         CHECK ((local IS NULL) <> (png IS NULL))
      ) STRICT;
      CREATE TABLE IF NOT EXISTS sound_assets (
         id TEXT PRIMARY KEY,
         info TEXT NOT NULL,
         pcm BLOB
      ) STRICT;
      CREATE TABLE IF NOT EXISTS sound_files (
         id TEXT PRIMARY KEY REFERENCES sound_assets(id) ON DELETE CASCADE,
         file TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS projects (
         id TEXT PRIMARY KEY,
         name TEXT NOT NULL,
         version TEXT NOT NULL,
         created INTEGER NOT NULL,
         updated INTEGER NOT NULL,
         revision INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS retained_builds (
         id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE
      ) STRICT;
      CREATE TABLE IF NOT EXISTS overworlds (
         id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
         settings TEXT NOT NULL,
         data BLOB NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS snapshots (
         id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
         sequence INTEGER NOT NULL,
         count INTEGER NOT NULL,
         x INTEGER NOT NULL,
         y INTEGER NOT NULL,
         z INTEGER NOT NULL,
         data BLOB NOT NULL,
         PRIMARY KEY (id, sequence)
      ) STRICT;
      -- Older clients sharing this profile sweep zero-block projects without checking for terrain.
      CREATE TRIGGER IF NOT EXISTS protect_preloaded_worlds BEFORE DELETE ON projects
      WHEN EXISTS (SELECT 1 FROM overworlds WHERE id=OLD.id)
         AND (SELECT count FROM snapshots WHERE id=OLD.id ORDER BY sequence DESC LIMIT 1)=0
      BEGIN
         SELECT RAISE(IGNORE);
      END;
   `);
   return connection;
}

const profile = connect();
profile.exec(
   'CREATE TABLE IF NOT EXISTS spaces (id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE COLLATE NOCASE,target TEXT NOT NULL) STRICT'
);
const scope = new AsyncLocalStorage<ProjectSpace | null>();
const connections = new Map<string, DatabaseSync>();
export const spaceInput = z.object({
   name: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[^\p{Cc}\p{Cf}]+$/u),
   target: z.enum(modCatalogs.map((item) => item.id)),
});
const entry = spaceInput
   .extend({ id: z.uuid() })
   .transform((row) => ({ ...row, version: row.target.replace(/^fabric:/, '') }));

/** Resolve a project without trusting raw paths.
 * @param id Registered UUID or legacy.
 * @returns Validated metadata or null for the previous library.
 */
export function findSpace(id: string): ProjectSpace | null {
   if (id === 'legacy') return null;
   const row = profile.prepare('SELECT * FROM spaces WHERE id=?').get(id);
   if (!row) throw new UserError('El proyecto seleccionado no existe.');
   return entry.parse(row);
}

/** List projects and supported releases. No inputs.
 * @returns Project directory and catalog targets.
 */
export function spaceDirectory() {
   return {
      spaces: profile
         .prepare('SELECT * FROM spaces ORDER BY rowid DESC')
         .all()
         .map((row) => entry.parse(row)),
      targets: modCatalogs.map((item) => item.id),
   };
}

/** Register a versioned project without affecting other sessions.
 * @param input Project details.
 * @param input.name Unique single-line label.
 * @param input.target Exact release.
 * @returns Registered project.
 */
export function createSpace(input: z.infer<typeof spaceInput>) {
   const space = entry.parse({ ...input, id: randomUUID() });
   if (
      !profile
         .prepare('INSERT OR IGNORE INTO spaces VALUES(?,?,?)')
         .run(space.id, space.name, space.target).changes
   )
      throw new UserError('Ya existe un proyecto con ese nombre.');
   return space;
}

/** Change only the selected project's name, preserving its UUID, storage and release.
 * @param input Proposed and observed labels.
 * @returns Nothing. Rejects stale or duplicate names.
 */
export function renameSpace(input: unknown) {
   const space = currentSpace();
   if (!space) throw new UserError('Selecciona un proyecto para cambiar su nombre.');
   const { previous, name } = spaceInput
      .pick({ name: true })
      .extend({ previous: spaceInput.shape.name })
      .strict()
      .parse(input);
   if (previous !== space.name)
      throw new UserError('El nombre cambió. Vuelve a abrir el proyecto.');
   const result = profile
      .prepare('UPDATE OR IGNORE spaces SET name=? WHERE id=? AND name=? COLLATE BINARY')
      .run(name, space.id, previous);
   if (!result.changes) {
      if (findSpace(space.id)?.name !== previous)
         throw new UserError('El nombre cambió. Vuelve a abrir el proyecto.');
      throw new UserError('Ya existe un proyecto con ese nombre.');
   }
}

/** Bind asynchronous operations to a single project.
 * @param space Validated metadata or legacy library.
 * @param action Callback without arguments.
 * @returns Callback result.
 */
export function inSpace<T>(space: ProjectSpace | null, action: () => T): T {
   return scope.run(space, action);
}

/** Read this request's project. No inputs.
 * @returns Current metadata or null for legacy operations.
 */
export function currentSpace() {
   return scope.getStore() ?? null;
}

/** Enforce the project's mod release.
 * @param target Requested release ID.
 * @returns Nothing when compatible.
 */
export function requireTarget(target: string) {
   const space = currentSpace();
   if (space && space.target !== target)
      throw new UserError('Este proyecto requiere ' + space.target + '.');
}

/** Check whether a previously bound session can still access its project. No inputs.
 * @returns True for the global library or a registered project.
 */
export function spaceAvailable() {
   const space = currentSpace();
   return !space || !!profile.prepare('SELECT 1 FROM spaces WHERE id=?').get(space.id);
}

/** Resolve synchronous storage and bound idle disk connections. No inputs.
 * @returns Active project database.
 */
function activeDatabase() {
   const space = currentSpace();
   if (!space) return profile;
   const id = space.id;
   let db = connections.get(id);
   if (!db?.isTransaction && !spaceAvailable()) throw new UserError('Este proyecto se eliminó.');
   if (db) connections.delete(id);
   else {
      db = connect('space-' + id + '.sqlite');
      if (dataDir !== ':memory:' && connections.size >= 12) {
         for (const [key, other] of connections) {
            if (other.isTransaction) continue;
            other.close();
            connections.delete(key);
            break;
         }
      }
   }
   connections.set(id, db);
   return db;
}
export const database = {
   /** Compile a scoped query.
    * @param sql Trusted SQL.
    * @returns Native statement.
    */
   prepare(sql: string) {
      return activeDatabase().prepare(sql);
   },
   /** Execute scoped transaction commands.
    * @param sql Trusted SQL.
    * @returns Nothing.
    */
   exec(sql: string) {
      activeDatabase().exec(sql);
   },
};

/** Read the latest block language across desktop, browser and MCP processes. No inputs.
 * @returns Saved Minecraft locale, or null before the first selection.
 */
export function blockLanguage(): string | null {
   const value = profile
      .prepare("SELECT value FROM preferences WHERE key = 'block-language'")
      .get()?.value;
   return typeof value === 'string' ? value : null;
}

/** Publish a language selection to every process sharing this profile.
 * @param locale Validated Minecraft dictionary code.
 * @returns Nothing.
 */
export function setBlockLanguage(locale: string): void {
   profile
      .prepare(
         "INSERT INTO preferences (key, value) VALUES ('block-language', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      )
      .run(locale);
}

/**
 * Commit a synchronous write as a single unit across UI and MCP processes.
 * @param write Callback receiving no arguments, executed after obtaining the writer lock.
 * @returns The committed result. Failures roll back before propagating.
 */
export function transaction<T>(write: () => T): T {
   return locked(activeDatabase(), write);
}

/** Run a synchronous operation with a specific database's writer lock.
 * @param db Database to commit or roll back.
 * @param write Callback without arguments.
 * @returns The callback result after a successful commit.
 */
function locked<T>(db: DatabaseSync, write: () => T): T {
   db.exec('BEGIN IMMEDIATE');
   try {
      const result = write();
      db.exec('COMMIT');
      return result;
   } catch (error) {
      db.exec('ROLLBACK');
      throw error;
   }
}

/** Retire the selected project with both databases locked. Publish the directory
 * change and any retained data together before committing source cleanup.
 * @param transfer Validate the selection and move or clear its contents using the source and profile connections.
 * @returns Nothing. Failures during the transfer roll back both transactions.
 */
export function retireSpace(transfer: (source: DatabaseSync, destination: DatabaseSync) => void) {
   const space = currentSpace();
   if (!space) throw new UserError('Selecciona el proyecto que quieres eliminar.');
   const source = activeDatabase();
   locked(source, () =>
      locked(profile, () => {
         transfer(source, profile);
         if (!profile.prepare('DELETE FROM spaces WHERE id=?').run(space.id).changes)
            throw new UserError('El proyecto ya no existe.');
      })
   );
   connections.delete(space.id);
   try {
      if (dataDir !== ':memory:') source.exec('VACUUM');
   } catch {
      process.emitWarning('No se pudo compactar el almacenamiento del proyecto eliminado.');
   } finally {
      source.close();
   }
}
