import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const dataDir = resolve(
   process.env.MB_DATA_DIR || resolve(import.meta.dirname, '../../.data')
);

/**
 * Open shared local storage, honoring the isolated in-memory test target.
 * No inputs.
 * @returns A database with foreign keys and a bounded wait for concurrent writers.
 */
function connect(): DatabaseSync {
   const memory = process.env.MB_DATA_DIR === ':memory:';
   if (!memory) mkdirSync(dataDir, { recursive: true });
   const connection = new DatabaseSync(memory ? ':memory:' : resolve(dataDir, 'projects.sqlite'), {
      timeout: 5000,
   });
   connection.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS projects (
         id TEXT PRIMARY KEY,
         name TEXT NOT NULL,
         version TEXT NOT NULL,
         created INTEGER NOT NULL,
         updated INTEGER NOT NULL,
         revision INTEGER NOT NULL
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
   `);
   return connection;
}

export const database = connect();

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
