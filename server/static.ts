import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';

const formats = new Map([
   ['.html', 'text/html; charset=utf-8'],
   ['.css', 'text/css'],
   ['.js', 'text/javascript'],
   ['.svg', 'image/svg+xml'],
   ['.woff2', 'font/woff2'],
   ['.png', 'image/png'],
   ['.ogg', 'audio/ogg'],
   ['.webp', 'image/webp'],
]);
/** Serve only public entry points and compiled web assets.
 * @param path URL path without query.
 * @returns A typed asset response or a missing-page message.
 */
export async function serve(path: string) {
   const key = path === '/' ? 'index.html' : path.slice(1);
   const type = formats.get(extname(key));
   if (!type || !/^(?:assets\/)?[a-zA-Z0-9_-]+\.[a-z0-9]+$/.test(key)) {
      return new Response(null, { status: 404 });
   }
   try {
      const file = await readFile(resolve(import.meta.dirname, '../dist', key));
      return new Response(file, {
         headers: {
            'Content-Type': type,
            'Cache-Control': key.startsWith('assets/')
               ? 'public,max-age=31536000,immutable'
               : 'no-cache',
         },
      });
   } catch {
      return new Response('Archivo no disponible. Vuelve a instalar o compilar Blocksmith.', {
         status: 404,
      });
   }
}
