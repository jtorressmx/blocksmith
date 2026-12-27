import { existsSync } from 'node:fs';
import { createServer } from 'node:http';

import { z } from 'zod';

import { api } from './api.ts';
import { UserError } from './core/index.ts';
import { json, local } from './http.ts';
import { serve } from './static.ts';

const port = z.coerce
   .number()
   .int()
   .min(1024)
   .max(65535)
   .parse(process.env.PORT || 4317);
const dev = process.argv.includes('--dev');
if (!dev && !existsSync(new URL('../dist/index.html', import.meta.url))) {
   await (await import('vite')).build();
}
const vite = dev
   ? await (await import('vite')).createServer({ server: { middlewareMode: true } })
   : null;

const server = createServer(async (req, res) => {
   res.setHeader('X-Content-Type-Options', 'nosniff');
   res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
   res.setHeader('X-Frame-Options', 'DENY');
   if (!local(req, port)) {
      res.writeHead(403).end();
      return;
   }
   try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      if (vite) return vite.middlewares(req, res);
      res.setHeader(
         'Content-Security-Policy',
         "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"
      );
      await serve(res, url.pathname);
   } catch (error) {
      if (error instanceof UserError) json(res, { error: error.message }, 400);
      else if (error instanceof z.ZodError)
         json(res, { error: 'Comprueba los datos de la solicitud.' }, 400);
      else json(res, { error: 'No se pudo completar la operación local.' }, 500);
   }
});
server.listen(port, '127.0.0.1', () =>
   process.stdout.write('Blocksmith  http://127.0.0.1:' + port + '\n')
);
