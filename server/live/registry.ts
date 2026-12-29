import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
   lstatSync,
   mkdirSync,
   readdirSync,
   readFileSync,
   rmdirSync,
   unlinkSync,
   writeFileSync,
} from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import type { McpStatus } from '../../shared/api.ts';
import { dataDir } from '../storage.ts';

const renewal = 5000;
const windows = process.platform === 'win32';
const record = z.strictObject({
   projectId: z.uuid(),
   sessionId: z.uuid(),
   secret: z.hex().length(64),
   drafting: z.boolean(),
   active: z.int().positive(),
});

export type Endpoint = z.infer<typeof record> & { path: string };

/** Locate a private socket namespace shared only by this account and profile.
 * @param create Whether a publisher needs to initialize this directory.
 * @returns A short local path or an error when discovery must stay disabled.
 */
function directory(create: boolean): string {
   if (dataDir === ':memory:') throw new Error('No shared profile');
   const user = userInfo();
   const hash = createHash('sha256')
      .update(JSON.stringify([user.uid, user.homedir, windows ? dataDir.toLowerCase() : dataDir]))
      .digest('hex')
      .slice(0, 32);
   const base = windows ? join(user.homedir, 'AppData', 'Local', 'Temp') : '/tmp';
   const root = join(base, 'blocksmith-' + hash);
   if (create) mkdirSync(root, { recursive: true, mode: 0o700 });
   const stats = lstatSync(root);
   if (!stats.isDirectory() || (!windows && (stats.uid !== user.uid || stats.mode & 0o077)))
      throw new Error('Insecure discovery directory');
   return root;
}

/** Derive the local pipe from a validated random name, never a registry-supplied path.
 * @param root Private discovery directory.
 * @param id Random endpoint UUID.
 * @returns The OS-specific pipe or Unix socket address.
 */
function address(root: string, id: string): string {
   return windows ? '\\\\.\\pipe\\blocksmith-' + id : join(root, id + '.sock');
}

/** Retire one endpoint, including a Unix socket left open when stdio exits.
 * @param root Private discovery directory.
 * @param id Validated endpoint UUID.
 * @returns Nothing. Concurrent publishers may still need the directory.
 */
function withdraw(root: string, id: string): void {
   try {
      const socket = address(root, id);
      if (!windows && lstatSync(socket, { throwIfNoEntry: false })?.isSocket()) unlinkSync(socket);
      const file = join(root, id + '.json');
      if (lstatSync(file, { throwIfNoEntry: false })?.isFile()) unlinkSync(file);
      rmdirSync(root);
   } catch {
      return;
   }
}

/** Read unexpired publisher leases for this local profile. No inputs.
 * @returns Available endpoints, empty if discovery is unavailable.
 */
function endpoints(): Endpoint[] {
   const sessions: Endpoint[] = [];
   try {
      const root = directory(false);
      const cutoff = Date.now() - renewal * 3;
      for (const name of readdirSync(root)) {
         const id = name.slice(0, -5);
         if (!name.endsWith('.json') || !z.uuid().safeParse(id).success) continue;
         const file = join(root, name);
         try {
            const stats = lstatSync(file);
            if (!stats.isFile() || stats.size > 512) continue;
            if (stats.mtimeMs < cutoff) {
               withdraw(root, id);
               continue;
            }
            const entry = record.parse(JSON.parse(readFileSync(file, 'utf8')));
            sessions.push({ ...entry, path: address(root, id) });
         } catch {
            continue;
         }
      }
   } catch {
      return [];
   }
   return sessions;
}

/** Discover authenticated candidates, preferring active drafts and then recent edits.
 * @param projectId Saved project being observed.
 * @returns Available sessions in priority order, empty if discovery is unavailable.
 */
export function discover(projectId: string): Endpoint[] {
   return endpoints()
      .filter((entry) => entry.projectId === projectId)
      .sort((a, b) => Number(b.drafting) - Number(a.drafting) || b.active - a.active);
}

/** Summarize MCP activity in one scan without exposing private connection details. No inputs.
 * @returns A status per project, giving priority to sessions with a draft.
 */
export function projectActivity() {
   const activity = new Map<string, McpStatus>();
   for (const { projectId, drafting } of endpoints()) {
      if (drafting || !activity.has(projectId))
         activity.set(projectId, drafting ? 'drafting' : 'connected');
   }
   return activity;
}

/** Reserve a fresh endpoint and keep only connection metadata in the registry.
 * @param sessionId Public identifier of the MCP process.
 * @param projectId Saved project receiving activity.
 * @returns An unadvertised lease to start only when the pipe is listening.
 */
export function reserve(sessionId: string, projectId: string) {
   const root = directory(true);
   const id = randomUUID();
   const file = join(root, id + '.json');
   const secret = randomBytes(32).toString('hex');
   let active = Date.now();
   let drafting = false;
   let timer: NodeJS.Timeout | undefined;
   let pending: NodeJS.Immediate | undefined;

   /** Refresh the lease without advancing the activity timestamp. No inputs.
    * @returns Nothing. Transient write failures are retried at the next renewal.
    */
   function refresh(): void {
      clearImmediate(pending);
      pending = undefined;
      try {
         directory(true);
         const body = JSON.stringify({ sessionId, projectId, secret, active, drafting });
         writeFileSync(file, body, { mode: 0o600 });
      } catch {
         return;
      }
   }

   /** Withdraw discovery information on shutdown, including normal stdio exit. No inputs.
    * @returns Nothing. Concurrent readers or publishers may keep the directory in use.
    */
   function close(): void {
      process.off('exit', close);
      clearInterval(timer);
      clearImmediate(pending);
      timer = undefined;
      withdraw(root, id);
   }

   return {
      path: address(root, id),
      secret,
      /** Advertise a listening endpoint and expire after three missed renewals. No inputs.
       * @returns Nothing.
       */
      start(): void {
         refresh();
         timer = setInterval(refresh, renewal).unref();
         process.once('exit', close);
      },
      /** Record an accepted operation independently of the heartbeat.
       * @param draft Whether a current draft can be inspected.
       * @returns Nothing.
       */
      touch(draft: boolean): void {
         active = Date.now();
         drafting = draft;
         if (timer) pending ??= setImmediate(refresh).unref();
      },
      close,
   };
}
