import { randomUUID } from 'node:crypto';
import { copyFileSync, linkSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Publish one complete file without replacing a concurrent first launch's result.
 * @param source Previous development file.
 * @param target New profile file.
 * @param sqlite Whether to snapshot committed SQLite pages, including the live WAL.
 * @returns Nothing. Any failure other than an existing target aborts startup.
 */
function migrate(source: string, target: string, sqlite: boolean): void {
   if (statSync(target, { throwIfNoEntry: false })) return;
   if (!statSync(source, { throwIfNoEntry: false })?.isFile()) return;
   const temporary = target + '.' + randomUUID();
   try {
      if (sqlite) {
         const original = new DatabaseSync(source, { readOnly: true, timeout: 5000 });
         try {
            original.prepare('VACUUM INTO ?').run(temporary);
         } finally {
            original.close();
         }
      } else {
         copyFileSync(source, temporary);
      }
      try {
         linkSync(temporary, target);
      } catch (error) {
         if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
      }
   } finally {
      rmSync(temporary, { force: true });
   }
}

/**
 * Share one Windows profile across desktop, web and MCP. No inputs.
 * @returns A storage directory or the isolated in-memory sentinel.
 */
function storage(): string {
   const override = process.env.MB_DATA_DIR;
   if (override) return override === ':memory:' ? override : resolve(override);
   const project = resolve(import.meta.dirname, '..');
   const legacy = join(project, '.data');
   if (process.platform !== 'win32') return legacy;
   const local = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
   const profile = resolve(local, 'Blocksmith', 'Data');
   const database = join(profile, 'projects.sqlite');
   if (
      !process.versions.electron &&
      import.meta.filename === join(project, 'server', 'storage.ts') &&
      !statSync(database, { throwIfNoEntry: false }) &&
      statSync(join(project, '.git'), { throwIfNoEntry: false })
   ) {
      mkdirSync(profile, { recursive: true });
      migrate(join(legacy, 'minecraft.path'), join(profile, 'minecraft.path'), false);
      migrate(join(legacy, 'projects.sqlite'), database, true);
   }
   return profile;
}

export const dataDir = storage();
