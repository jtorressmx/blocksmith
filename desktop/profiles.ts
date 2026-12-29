import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync } from 'node:fs';
import { link, mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, normalize } from 'node:path';

import type { AgentId } from '../shared/agents.ts';

const profileLimit = 2 * 1024 * 1024;
export class AmbiguousOpenCodeProfile extends Error {}

/** Resolve only supported user profiles, including the packaged Claude application.
 * @param id Validated client identifier.
 * @returns Local user settings path independent of renderer input.
 */
export function profile(id: AgentId): string {
   const home = homedir();
   const roaming = process.env.APPDATA || join(home, 'AppData', 'Roaming');
   switch (id) {
      case 'codex':
         return join(process.env.CODEX_HOME || join(home, '.codex'), 'config.toml');
      case 'vscode':
         return join(roaming, 'Code', 'User', 'mcp.json');
      case 'cursor':
         return join(home, '.cursor', 'mcp.json');
      case 'claude-code':
         return join(process.env.CLAUDE_CONFIG_DIR || home, '.claude.json');
      case 'gemini':
         return join(home, '.gemini', 'settings.json');
      case 'opencode': {
         const dir = join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'opencode');
         const json = join(dir, 'opencode.json');
         const jsonc = join(dir, 'opencode.jsonc');
         if (existsSync(json) && existsSync(jsonc)) throw new AmbiguousOpenCodeProfile();
         return existsSync(json) ? json : jsonc;
      }
      case 'claude': {
         const local = process.env.LOCALAPPDATA || join(home, 'AppData', 'Local');
         const packaged = join(
            local,
            'Packages',
            'Claude_pzs8sxrjxfjjc',
            'LocalCache',
            'Roaming',
            'Claude'
         );
         const classic = join(roaming, 'Claude');
         const name = 'claude_desktop_config.json';
         if (existsSync(join(classic, name)) && existsSync(join(packaged, name)))
            throw new Error('Hay dos perfiles de Claude Desktop.');
         return join(
            existsSync(join(classic, name)) || !existsSync(packaged) ? classic : packaged,
            name
         );
      }
   }
}

/** Reject remote paths, linked directories, special files and oversized local files.
 * @param file Allowlisted local configuration file or MCP artifact.
 * @param limit Maximum permitted size in bytes.
 * @returns Original bytes including the BOM, or null when not yet created.
 */
export async function readProfile(file: string, limit = profileLimit): Promise<Buffer | null> {
   if (!/^[a-z]:\\/i.test(file) || normalize(file) !== file)
      throw new Error('Ruta de configuración no admitida.');
   for (let dir = dirname(file); dirname(dir) !== dir; dir = dirname(dir)) {
      const stat = lstatSync(dir, { throwIfNoEntry: false });
      if (stat && !stat.isDirectory()) throw new Error('Carpeta no admitida.');
   }
   const stat = lstatSync(file, { throwIfNoEntry: false });
   if (!stat) return null;
   if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit)
      throw new Error('Archivo de configuración no admitido.');
   return readFile(file);
}

/** Publish a verified edit beside its target, rejecting concurrent changes.
 * @param file Fixed user settings path.
 * @param before Original bytes, or null for a new file.
 * @param next Complete validated configuration without the optional byte order mark.
 * @returns Completion after publication and removal of the temporary name.
 */
export async function updateProfile(file: string, before: Buffer | null, next: string) {
   const bom = before?.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])) ? '\uFEFF' : '';
   const bytes = Buffer.from(bom + next);
   if (bytes.length > profileLimit) throw new Error('Configuración demasiado grande.');
   if (!before) await mkdir(dirname(file), { recursive: true });
   const pending = file + '.' + randomUUID() + '.tmp';
   const handle = await open(pending, 'wx', 0o600);
   let moved = false;
   try {
      try {
         await handle.writeFile(bytes);
         await handle.sync();
      } finally {
         await handle.close();
      }
      const latest = await readProfile(file);
      if (before === null) {
         if (latest) throw new Error('Perfil creado por otra aplicación.');
         await link(pending, file);
      } else {
         if (!latest || !before.equals(latest)) throw new Error('El perfil ha cambiado.');
         await rename(pending, file);
         moved = true;
      }
   } finally {
      if (!moved) await unlink(pending);
   }
}
