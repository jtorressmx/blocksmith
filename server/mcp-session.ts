import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { mcpBuild } from './mcp-build.ts';
import { dataDir } from './storage.ts';

export const sessionFolder = join(dataDir, 'mcp', 'sessions');
export const sessionInterval = 15000;
export const sessionIdle = 60000;

/** Track visible work on one reusable stdio connection.
 * @param client Reported client name from the MCP handshake.
 * @param workspace Callback without arguments returning the current project label.
 * @param disconnect Close this connection's stdio transport without arguments.
 * @returns Methods to advertise active calls, retire the indicator and close the lease.
 */
export function announce(
   client: string,
   disconnect: () => Promise<void>,
   workspace: () => string | undefined
) {
   const id = randomUUID();
   const file = join(sessionFolder, id + '.json');
   const stop = join(sessionFolder, id + '.stop');
   const name = /^[\p{L}\p{N} ._()-]{1,64}$/u.test(client) ? client : 'Cliente MCP';
   const started = Date.now();
   let pending = 0;
   let lastCall = 0;
   let timer: NodeJS.Timeout | undefined;
   let written = 0;
   let closed = false;
   let finishing = false;
   let summary: string | undefined;

   /** Withdraw the indicator while leaving the connection and its drafts available. No inputs.
    * @returns Nothing.
    */
   function idle() {
      if (timer && existsSync(stop)) {
         clearInterval(timer);
         timer = undefined;
         void disconnect().then(close, close);
         return;
      }
      clearInterval(timer);
      timer = undefined;
      written = 0;
      summary = undefined;
      if (dataDir === ':memory:') return;
      try {
         unlinkSync(file);
      } catch {
         return;
      }
   }

   /** Remove the connection's lease and control files on shutdown. No inputs.
    * @returns Nothing. A stale lease expires if the process cannot clean up.
    */
   function close() {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      process.off('exit', close);
      if (dataDir === ':memory:') return;
      for (const path of [file, stop, file + '.tmp']) {
         try {
            unlinkSync(path);
         } catch {
            continue;
         }
      }
   }

   /** Refresh the active lease with its optional public summary. No inputs.
    * @returns Whether the update was visible to the desktop app.
    */
   function save() {
      if (closed || dataDir === ':memory:') return false;
      try {
         mkdirSync(sessionFolder, { recursive: true });
         writeFileSync(
            file + '.tmp',
            JSON.stringify({
               name,
               version: mcpBuild,
               started,
               workspace: workspace(),
               summary,
               active: true,
               canDisconnect: true,
            }),
            { mode: 0o600, flag: 'wx' }
         );
         renameSync(file + '.tmp', file);
         written = Date.now();
         return true;
      } catch {
         try {
            unlinkSync(file + '.tmp');
         } catch {
            return false;
         }
         return false;
      }
   }

   /** Show the indicator and reset its inactivity period. No inputs.
    * @returns Whether the connection has an active desktop lease.
    */
   function activate(): boolean {
      if (closed || dataDir === ':memory:') return false;
      finishing = false;
      lastCall = Date.now();
      if (timer) return written > 0;
      const visible = save();
      timer = setInterval(() => {
         const now = Date.now();
         if (existsSync(stop) || (!pending && now - lastCall >= sessionIdle)) idle();
         else if (now - written >= sessionInterval) save();
      }, 750).unref();
      return visible;
   }

   /** Set the brief public summary for the current project or model.
    * @param text Localized description supplied by the agent.
    * @returns Whether the activity is visible in Blocksmith.
    */
   function describe(text: string): boolean {
      if (summary === text) return activate();
      summary = text;
      const active = timer !== undefined;
      const visible = activate();
      return active ? save() : visible;
   }

   /** End the task indicator once all currently running tools return. No inputs.
    * @returns Whether work is still visible while outstanding calls complete.
    */
   function finish(): boolean {
      finishing = true;
      if (!pending) idle();
      return timer !== undefined;
   }

   /** Keep the indicator alive until a tool finishes, even during a long computation.
    * @param action Callback receiving no arguments and running one tool request.
    * @returns The tool result or its original failure.
    */
   async function run<T>(action: () => Promise<T>): Promise<T> {
      pending++;
      activate();
      try {
         return await action();
      } finally {
         pending--;
         lastCall = Date.now();
         if (!pending && finishing) idle();
      }
   }

   if (dataDir !== ':memory:') process.once('exit', close);
   return { close, describe, finish, run };
}
