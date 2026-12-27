import type { IncomingMessage, ServerResponse } from 'node:http';

import { z } from 'zod';

import { command } from './commands.ts';
import { configuration } from './configuration.ts';
import { list, read, UserError } from './core/index.ts';
import { exchange } from './exchange.ts';
import { catalog, model, texture } from './game/index.ts';
import { json, payload } from './http.ts';
import { starters } from './starters.ts';

const version = z.string().min(1).max(80);
const batch = z.object({ version, states: z.array(z.string().max(512)).max(512) });

/** Dispatch same-origin library and rendering requests.
 * @param req Local browser request.
 * @param res HTTP response.
 * @param url Parsed path and query.
 * @returns Completion after sending JSON or bytes.
 */
export async function api(req: IncomingMessage, res: ServerResponse, url: URL) {
   const { pathname, searchParams: q } = url;
   if (pathname === '/api/litematic') return exchange(req, res, q);
   switch (req.method + ' ' + pathname) {
      case 'GET /api/setup': {
         const setup = configuration();
         starters(setup);
         return json(res, setup);
      }
      case 'GET /api/projects':
         return json(res, list());
      case 'GET /api/build':
         return json(res, read(z.uuid().parse(q.get('id'))));
      case 'POST /api/command':
         return json(res, command(await payload(req)));
      case 'GET /api/catalog':
         return json(res, catalog(version.parse(q.get('version'))));
      case 'POST /api/models': {
         const data = batch.parse(await payload(req));
         return json(
            res,
            data.states.map((state) => model(data.version, state))
         );
      }
      case 'GET /api/texture': {
         const release = version.parse(q.get('version'));
         const state = q.get('state');
         const key = state ? model(release, state).faces[0]?.texture : q.get('key');
         if (!key) throw new UserError('Este bloque no tiene una textura visible.');
         const png = texture(release, key);
         res.writeHead(200, {
            'Content-Type': 'image/png',
            'Cache-Control': 'private,max-age=3600',
         });
         res.end(png);
         return;
      }
      default:
         json(res, { error: 'La ruta no existe.' }, 404);
   }
}
