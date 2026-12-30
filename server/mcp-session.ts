import { randomUUID } from 'node:crypto';
import { closeSync, futimesSync, mkdirSync, openSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { mcpBuild } from './mcp-build.ts';
import { dataDir } from './storage.ts';

export const sessionFolder = join(dataDir, 'mcp', 'sessions');
export const sessionInterval = 15000;

/** Advertise an initialized stdio session while its process lives, independent of project activity.
 * @param client Display name from the initialization handshake, without profile paths or arguments.
 * @returns Cleanup callback. A read-only profile still permits MCP use without discovery.
 */
export function announce(client: string) {
   const file = join(sessionFolder, randomUUID() + '.json');
   let descriptor: number | undefined;
   let timer: NodeJS.Timeout | undefined;
   /** Retire this process's lease without interrupting stdio shutdown. No inputs.
    * @returns Nothing. Unremoved leases expire automatically.
    */
   function close() {
      if (descriptor === undefined) return;
      clearInterval(timer);
      process.off('exit', close);
      const handle = descriptor;
      descriptor = undefined;
      try {
         closeSync(handle);
         unlinkSync(file);
      } catch {
         return;
      }
   }
   if (dataDir === ':memory:') return close;
   try {
      mkdirSync(sessionFolder, { recursive: true });
      descriptor = openSync(file, 'wx', 0o600);
      const name = /^[\p{L}\p{N} ._()-]{1,64}$/u.test(client) ? client : 'Cliente MCP';
      writeFileSync(descriptor, JSON.stringify({ name, version: mcpBuild }));
      process.once('exit', close);
      timer = setInterval(() => {
         if (descriptor === undefined) return;
         try {
            const now = new Date();
            futimesSync(descriptor, now, now);
         } catch {
            close();
         }
      }, sessionInterval).unref();
   } catch {
      close();
   }
   return close;
}
