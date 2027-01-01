import { UserError } from '../core/limits.ts';

/** Restrict the workspace to local adapters and same-origin requests.
 * @param req Desktop protocol or browser request.
 * @param url Absolute URL resolved by the local adapter.
 * @returns True when scheme, host, origin and request metadata match.
 */
export function local(req: Request, url: URL) {
   const desktop = url.protocol === 'app:' && url.host === 'blocksmith';
   const loopback = url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname);
   const origin = req.headers.get('origin');
   const site = req.headers.get('sec-fetch-site');
   return (
      (desktop || loopback) &&
      (!origin || origin === url.protocol + '//' + url.host) &&
      (!site || site === 'none' || site === 'same-origin') &&
      (req.method === 'GET' || (req.method === 'POST' && (desktop || Boolean(origin))))
   );
}

/** Receive a bounded request body.
 * @param req Request stream.
 * @param limit Maximum bytes allowed.
 * @returns Collected binary body.
 */
export async function bytes(req: Request, limit: number) {
   const parts: Uint8Array[] = [];
   let size = 0;
   if (!req.body) return Buffer.alloc(0);
   for await (const part of req.body) {
      if ((size += part.byteLength) > limit)
         throw new UserError('El archivo o la solicitud supera el límite permitido.');
      parts.push(part);
   }
   return Buffer.concat(parts, size);
}

/** Parse a bounded JSON input.
 * @param req Request containing JSON.
 * @returns Decoded input awaiting schema validation.
 */
export async function payload(req: Request): Promise<unknown> {
   if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
      throw new UserError('Se esperaba una solicitud JSON.');
   const body = await bytes(req, 512 * 1024);
   try {
      return JSON.parse(body.toString('utf8'));
   } catch {
      throw new UserError('No se pudo leer el contenido de la solicitud.');
   }
}

/** Serialize a response.
 * @param value JSON result.
 * @param status HTTP status.
 * @returns A non-cacheable JSON response, using null for empty results.
 */
export function json(value: unknown, status = 200) {
   return Response.json(value ?? null, {
      status,
      headers: { 'Cache-Control': 'no-store' },
   });
}
