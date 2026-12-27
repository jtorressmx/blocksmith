import type { IncomingMessage, ServerResponse } from 'node:http';

import { z } from 'zod';

import { importLitematic, litematic } from './core/index.ts';
import { bytes, json } from './http.ts';

/** Download an NBT schematic or accept a binary upload as an independent build.
 * @param req Request stream.
 * @param res Open response.
 * @param query Project ID for exports, or display name and release for imports.
 * @returns Completion of the transfer.
 */
export async function exchange(req: IncomingMessage, res: ServerResponse, query: URLSearchParams) {
   if (req.method === 'POST') {
      const name = z.string().min(1).max(80).parse(query.get('name'));
      const version = z.string().max(80).parse(query.get('version'));
      const file = await bytes(req, 16 * 1024 * 1024);
      return json(res, importLitematic(name, version, file));
   }
   const data = litematic(z.uuid().parse(query.get('id')));
   res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="build.litematic"',
      'Cache-Control': 'no-store',
   });
   res.end(data);
}
