import { z } from 'zod';

import { maxStructureBytes } from '../../shared/versions.ts';
import { importLitematic, importStructure, litematic, mcstructure } from '../core/index.ts';
import { placeId } from '../core/editing/map-schema.ts';
import { bytes, json } from './http.ts';

/** Download an NBT schematic or accept a binary upload as an independent build.
 * @param req Request stream.
 * @param query Project ID, optional zone and reviewed revision for exports, or display name and release for imports.
 * @param bedrock Select the .mcstructure endpoint and limits.
 * @returns The imported project's metadata or its native structure file.
 */
export async function exchange(req: Request, query: URLSearchParams, bedrock = false) {
   if (req.method === 'POST') {
      const name = z.string().min(1).max(80).parse(query.get('name'));
      const version = z.string().max(80).parse(query.get('version'));
      const file = await bytes(req, bedrock ? maxStructureBytes : 16 * 1024 * 1024);
      return json(
         bedrock ? importStructure(name, version, file) : importLitematic(name, version, file)
      );
   }
   const id = z.uuid().parse(query.get('id'));
   const zone = placeId.optional().parse(query.get('zone') ?? undefined);
   const revision = z.coerce
      .number()
      .int()
      .positive()
      .optional()
      .parse(query.get('revision') ?? undefined);
   const data = (bedrock ? mcstructure : litematic)(id, zone, revision);
   return new Response(new Uint8Array(data), {
      headers: {
         'Content-Type': 'application/octet-stream',
         'Content-Disposition': bedrock
            ? 'attachment; filename="build.mcstructure"'
            : 'attachment; filename="build.litematic"',
         'Cache-Control': 'no-store',
      },
   });
}
