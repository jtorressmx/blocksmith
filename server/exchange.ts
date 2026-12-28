import { z } from 'zod';

import { importLitematic, litematic } from './core/index.ts';
import { placeId } from './core/map-schema.ts';
import { bytes, json } from './http.ts';

/** Download an NBT schematic or accept a binary upload as an independent build.
 * @param req Request stream.
 * @param query Project ID and optional zone for exports, or display name and release for imports.
 * @returns The imported project's metadata or a downloadable Litematica file.
 */
export async function exchange(req: Request, query: URLSearchParams) {
   if (req.method === 'POST') {
      const name = z.string().min(1).max(80).parse(query.get('name'));
      const version = z.string().max(80).parse(query.get('version'));
      const file = await bytes(req, 16 * 1024 * 1024);
      return json(importLitematic(name, version, file));
   }
   const data = litematic(
      z.uuid().parse(query.get('id')),
      placeId.optional().parse(query.get('zone') ?? undefined)
   );
   return new Response(new Uint8Array(data), {
      headers: {
         'Content-Type': 'application/octet-stream',
         'Content-Disposition': 'attachment; filename="build.litematic"',
         'Cache-Control': 'no-store',
      },
   });
}
