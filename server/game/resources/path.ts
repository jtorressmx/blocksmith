import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

import { UserError } from '../../core/limits.ts';
import { dataDir } from '../../storage.ts';

const setting = dataDir === ':memory:' ? undefined : join(dataDir, 'minecraft.path');
let sessionPath: string | undefined;
export let pathRevision = 0;

/**
 * Read the shared setting or locate the standard Java launcher on this desktop. No inputs.
 * @returns Absolute path, whether or not the launcher has installed a client.
 */
export function gamePath(): string {
   if (sessionPath) return sessionPath;
   try {
      if (setting && statSync(setting, { throwIfNoEntry: false }))
         return readFileSync(setting, 'utf8');
   } catch {
      throw new UserError('No se pudo leer la carpeta configurada para Minecraft Java.');
   }
   if (process.platform === 'win32') {
      return join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), '.minecraft');
   }
   if (process.platform === 'darwin') {
      return join(homedir(), 'Library', 'Application Support', 'minecraft');
   }
   return join(homedir(), '.minecraft');
}

/**
 * Atomically update the launcher root for new HTTP and MCP requests.
 * @param path Absolute local directory containing versions, or an empty string to reset.
 * @returns Nothing. Throws if the folder is unsuitable or the setting cannot be saved.
 */
function persist(path: string): void {
   if (!path.trim()) {
      if (setting) rmSync(setting, { force: true });
      else sessionPath = undefined;
      return;
   }
   const root = resolve(path.trim());
   if (!isAbsolute(path.trim()) || /^[\\/]{2}/.test(root) || root.includes('\0')) {
      throw new UserError('Usa una ruta absoluta a una carpeta local de Minecraft Java.');
   }
   if (!statSync(join(root, 'versions'), { throwIfNoEntry: false })?.isDirectory()) {
      throw new UserError('Elige la carpeta de Minecraft Java que contiene la carpeta versions.');
   }
   if (!setting) {
      sessionPath = root;
      return;
   }
   mkdirSync(dataDir, { recursive: true });
   const pending = join(dataDir, randomUUID());
   try {
      writeFileSync(pending, root, { flag: 'wx' });
      renameSync(pending, setting);
   } finally {
      rmSync(pending, { force: true });
   }
}

/**
 * Publish the new launcher root and invalidate in-process lookups on success.
 * @param path Local absolute installation path, or empty to restore the platform default.
 * @returns Nothing. Filesystem details are redacted from user-facing failures.
 */
export function setGamePath(path: string): void {
   try {
      persist(path);
      pathRevision++;
   } catch (error) {
      if (error instanceof UserError) throw error;
      throw new UserError('No se pudo guardar la ruta. Revisa los permisos de la carpeta.');
   }
}
