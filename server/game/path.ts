import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = fileURLToPath(new URL('../../.data/', import.meta.url));
const setting = join(directory, 'minecraft.path');

/**
 * Read the shared setting or locate the standard Java launcher on this desktop. No inputs.
 * @returns Absolute path, whether or not the launcher has installed a client.
 */
export function gamePath(): string {
   if (statSync(setting, { throwIfNoEntry: false })) {
      return readFileSync(setting, 'utf8');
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
export function setGamePath(path: string): void {
   if (!path.trim()) {
      rmSync(setting, { force: true });
      return;
   }
   const root = resolve(path.trim());
   if (!isAbsolute(path.trim()) || /^[\\/]{2}/.test(root) || root.includes('\0')) {
      throw new Error('Usa una ruta absoluta a una carpeta local de Minecraft Java.');
   }
   if (!statSync(join(root, 'versions'), { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error('Elige la carpeta de Minecraft Java que contiene la carpeta versions.');
   }
   mkdirSync(directory, { recursive: true });
   const pending = join(directory, randomUUID());
   try {
      writeFileSync(pending, root, { flag: 'wx' });
      renameSync(pending, setting);
   } finally {
      rmSync(pending, { force: true });
   }
}
