import { z } from 'zod';

import { api } from './api.ts';
import { findSpace, inSpace } from '../core/projects/database.ts';
import { UserError } from '../core/limits.ts';
import { json, local } from './http.ts';
import { serve } from '../static.ts';

export const isolation = {
   'X-Content-Type-Options': 'nosniff',
   'Cross-Origin-Resource-Policy': 'same-origin',
   'X-Frame-Options': 'DENY',
};

/** Resolve local application requests and translate failures at the transport boundary.
 * @param request Absolute desktop protocol or loopback browser request.
 * @returns A self-contained response without exposing private diagnostic details.
 */
async function dispatch(request: Request): Promise<Response> {
   try {
      const url = new URL(request.url);
      if (!local(request, url)) return new Response(null, { status: 403 });
      if (url.pathname.startsWith('/api/')) {
         const id = url.searchParams.get('workspace') ?? 'legacy';
         url.searchParams.delete('workspace');
         return await inSpace(findSpace(id), () => api(request, url));
      }
      if (request.method !== 'GET') return new Response(null, { status: 405 });
      return await serve(url.pathname);
   } catch (error) {
      if (error instanceof UserError) return json({ error: error.message }, 400);
      if (error instanceof z.ZodError)
         return json({ error: 'Comprueba los datos de la solicitud.' }, 400);
      return json({ error: 'No se pudo completar la operación local.' }, 500);
   }
}

/** Serve the packaged desktop or browser client under one shared isolation policy.
 * @param request A local request with optional streamed upload.
 * @returns A protected response for the native protocol handler or HTTP adapter.
 */
export async function handle(request: Request): Promise<Response> {
   const response = await dispatch(request);
   for (const [key, value] of Object.entries(isolation)) response.headers.set(key, value);
   response.headers.set(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"
   );
   return response;
}
