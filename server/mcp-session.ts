import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { mcpBuild } from './mcp-build.ts';
import { dataDir } from './storage.ts';

export const sessionFolder = join(dataDir, 'mcp', 'sessions');
export const sessionInterval = 15000;

/** Publish one connection's task and respond only to requests addressed to this lease.
 * @param client Reported client name from the MCP handshake.
 * @param disconnect Close this connection's stdio transport without arguments.
 * @returns Methods for updating public metadata and retiring the lease.
 */
export function announce(client: string, disconnect: () => Promise<void>) {
   const id = randomUUID();
   const file = join(sessionFolder, id + '.json');
   const stop = join(sessionFolder, id + '.stop');
   const name = /^[\p{L}\p{N} ._()-]{1,64}$/u.test(client) ? client : 'Cliente MCP';
   const started = Date.now();
   let task: string | undefined;
   let tool: string | undefined;
   let lastCall: number | undefined;
   let timer: NodeJS.Timeout | undefined;
   let written = 0;
   let closed = false;

   /** Remove only files belonging to this connection. No inputs.
    * @returns Nothing. Unremoved leases expire automatically.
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

   /** Replace the entire public record so concurrent readers never see partial JSON. No inputs.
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
               task,
               tool,
               lastCall,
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
   if (dataDir !== ':memory:') {
      save();
      process.once('exit', close);
      timer = setInterval(() => {
         if (existsSync(stop)) {
            clearInterval(timer);
            void disconnect().then(close, close);
         } else if (Date.now() - written >= sessionInterval) save();
      }, 750).unref();
   }

   /** Record only a tool identifier, never the arguments or response.
    * @param toolName Name from the incoming tool call.
    * @returns Nothing.
    */
   function observe(toolName: string) {
      if (toolName === 'set_session_task' || !/^[a-z0-9_]{1,64}$/.test(toolName)) return;
      tool = toolName;
      lastCall = Date.now();
      save();
   }
   /** Set the public task caption for this connection.
    * @param title Short user-facing description without private paths or credentials.
    * @returns The caption and whether desktop discovery is available.
    */
   function describe(title: string) {
      task = title;
      return { task, visible: save() };
   }
   return { close, observe, describe };
}
