import type { Server } from 'node:http';

import { database } from './core/projects/database.ts';

/** Share the HTTP listener with Vite and signal local or external SQLite commits.
 * @param server Loopback HTTP server that owns the update socket.
 * @param port Port the browser and custom desktop protocol can both reach.
 * @returns Vite development middleware and its shutdown handle.
 */
export async function development(server: Server, port: number) {
   const { createServer } = await import('vite');
   const vite = await createServer({
      configLoader: 'native',
      server: { middlewareMode: true, ws: { server, clientPort: port, host: '127.0.0.1' } },
   });
   const changes = database.prepare(
      'SELECT data_version AS version, total_changes() AS writes FROM pragma_data_version'
   );
   let last = changes.get();
   const timer = setInterval(() => {
      if (!vite.ws.clients.size) return;
      try {
         const next = changes.get();
         if (next?.version === last?.version && next?.writes === last?.writes) return;
         last = next;
         vite.ws.send('blocksmith:library', {});
      } catch {
         vite.config.logger.warnOnce('No se pudo consultar la biblioteca. Se volverá a intentar.');
      }
   }, 300);
   timer.unref();
   server.once('close', () => clearInterval(timer));
   return vite;
}
