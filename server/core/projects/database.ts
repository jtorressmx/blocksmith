import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { dataDir } from '../../storage.ts';

export { dataDir };

/**
 * Open shared local storage, honoring the isolated in-memory test target.
 * No inputs.
 * @returns A database with foreign keys and a bounded wait for concurrent writers.
 */
function connect(): DatabaseSync {
   const memory = dataDir === ':memory:';
   if (!memory) mkdirSync(dataDir, { recursive: true });
   const connection = new DatabaseSync(memory ? ':memory:' : resolve(dataDir, 'projects.sqlite'), {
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

export const database = connect();

/** Read the latest block language across desktop, browser and MCP processes. No inputs.
 * @returns Saved Minecraft locale, or null before the first selection.
 */
export function blockLanguage(): string | null {
   const value = database
      .prepare("SELECT value FROM preferences WHERE key = 'block-language'")
      .get()?.value;
   return typeof value === 'string' ? value : null;
}

/** Publish a language selection to every process sharing this profile.
 * @param locale Validated Minecraft dictionary code.
 * @returns Nothing.
 */
export function setBlockLanguage(locale: string): void {
   database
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
   database.exec('BEGIN IMMEDIATE');
   try {
      const result = write();
      database.exec('COMMIT');
      return result;
   } catch (error) {
      database.exec('ROLLBACK');
      throw error;
   }
}
