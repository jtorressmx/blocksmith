import { readFile } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { extname, resolve } from 'node:path';

const formats = new Map([
   ['.html', 'text/html; charset=utf-8'],
   ['.css', 'text/css'],
   ['.js', 'text/javascript'],
   ['.svg', 'image/svg+xml'],
   ['.woff2', 'font/woff2'],
   ['.png', 'image/png'],
   ['.webp', 'image/webp'],
]);
/** Serve only public entry points and compiled web assets.
 * @param res Outgoing response.
 * @param path URL path without query.
 * @returns Completion after sending the file or a missing-page message.
 */
export async function serve(res: ServerResponse, path: string) {
   const key = path === '/' ? 'index.html' : path.slice(1);
   const type = formats.get(extname(key));
   if (!type || !/^(?:assets\/)?[a-zA-Z0-9_-]+\.[a-z0-9]+$/.test(key)) {
      res.writeHead(404).end();
      return;
   }
   try {
      const file = await readFile(resolve(import.meta.dirname, '../dist', key));
      res.writeHead(200, {
         'Content-Type': type,
         'Cache-Control': key.startsWith('assets/')
            ? 'public,max-age=31536000,immutable'
            : 'no-cache',
      }).end(file);
   } catch {
      res.writeHead(404).end('Archivo no disponible. Ejecuta npm run build.');
   }
}
