import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';

import { z } from 'zod';

import { development } from './development.ts';
import { handle, isolation } from './web/handler.ts';
import { local } from './web/http.ts';

const dev = process.argv.includes('--dev');
const desktop = dev && process.argv.includes('--desktop');
const port = z.coerce
   .number()
   .int()
   .min(1024)
   .max(65535)
   .parse(process.env.PORT || (desktop ? 4318 : 4317));
if (!dev && !existsSync(new URL('../dist/index.html', import.meta.url))) {
   await (await import('vite')).build();
}

/** Convert a loopback HTTP request without buffering its upload or allowing host substitution.
 * @param req Untrusted HTTP request whose Host must match the configured port.
 * @param signal Cancellation when the client closes a pending response.
 * @returns The absolute request, or undefined for an unsupported host, target or method.
 */
function adapt(req: IncomingMessage, signal: AbortSignal): Request | undefined {
   const { host } = req.headers;
   if (host !== '127.0.0.1:' + port && host !== 'localhost:' + port) return;
   if (!req.url?.startsWith('/') || (req.method !== 'GET' && req.method !== 'POST')) return;
   const headers = new Headers();
   for (const key of ['content-type', 'origin', 'sec-fetch-site']) {
      const value = req.headers[key];
      if (typeof value === 'string') headers.set(key, value);
   }
   const init: RequestInit & { duplex: 'half' } = {
      method: req.method,
      headers,
      duplex: 'half',
      signal,
   };
   if (req.method === 'POST') {
      const chunks = req.iterator({ destroyOnReturn: false });
      init.body = new ReadableStream<Uint8Array>(
         {
            /** Read only when the handler needs another chunk.
             * @param controller Destination for incoming bytes.
             * @returns Completion once the next chunk or end marker is available.
             */
            async pull(controller) {
               const chunk = await chunks.next();
               if (chunk.done) controller.close();
               else if (Buffer.isBuffer(chunk.value)) controller.enqueue(chunk.value);
               else controller.error(new TypeError('Expected HTTP body bytes.'));
            },
            /** Release the iterator after a bounded read is rejected. No inputs.
             * @returns Completion without closing the response socket.
             */
            async cancel() {
               await chunks.return?.();
               req.resume();
            },
         },
         { highWaterMark: 0 }
      );
   }
   return new Request('http://' + host + req.url, init);
}

const server = createServer();
const vite = dev ? await development(server, port) : null;

server.on('request', async (req, res) => {
   for (const [key, value] of Object.entries(isolation)) res.setHeader(key, value);
   try {
      const controller = new AbortController();
      res.once('close', () => {
         if (!res.writableEnded) controller.abort();
      });
      const request = adapt(req, controller.signal);
      if (!request) return res.writeHead(403).end();
      if (vite) {
         const url = new URL(request.url);
         if (!local(request, url)) return res.writeHead(403).end();
         if (!url.pathname.startsWith('/api/')) return vite.middlewares(req, res);
      }
      const response = await handle(request);
      if (controller.signal.aborted) return;
      const data = await response.bytes();
      res.writeHead(response.status, Object.fromEntries(response.headers)).end(data);
   } catch {
      res.writeHead(500).end();
   }
});
server.listen(port, '127.0.0.1');
await once(server, 'listening');
process.stdout.write('Blocksmith  http://127.0.0.1:' + port + '\n');
if (desktop && vite) {
   try {
      await (await import('../desktop/develop.ts')).preview(port);
   } finally {
      await vite.close();
      server.close();
   }
}
