import type { IncomingMessage, ServerResponse } from 'node:http';

import { UserError } from './core/limits.ts';

/** Restrict the workspace to the loopback host and same-origin requests.
 * @param req HTTP request.
 * @param port Bound local port.
 * @returns True when host, origin and request metadata match.
 */
export function local(req: IncomingMessage, port: number) {
   const { host, origin, 'sec-fetch-site': site } = req.headers;
   return (
      (host === '127.0.0.1:' + port || host === 'localhost:' + port) &&
      (!origin || origin === 'http://' + host) &&
      (!site || site === 'none' || site === 'same-origin') &&
      (req.method === 'GET' || (req.method === 'POST' && Boolean(origin)))
   );
}

/** Receive a bounded request body.
 * @param req Request stream.
 * @param limit Maximum bytes allowed.
 * @returns Collected binary body.
 */
export async function bytes(req: IncomingMessage, limit: number) {
   const parts: Buffer[] = [];
   let size = 0;
   for await (const part of req.iterator({ destroyOnReturn: false })) {
      if (!Buffer.isBuffer(part) || (size += part.length) > limit)
         throw new UserError('El archivo o la solicitud supera el límite permitido.');
      parts.push(part);
   }
   return Buffer.concat(parts);
}

/** Parse a bounded JSON input.
 * @param req Request containing JSON.
 * @returns Decoded input awaiting schema validation.
 */
export async function payload(req: IncomingMessage): Promise<unknown> {
   if (!req.headers['content-type']?.startsWith('application/json'))
      throw new UserError('Se esperaba una solicitud JSON.');
   const body = await bytes(req, 512 * 1024);
   try {
      return JSON.parse(body.toString('utf8'));
   } catch {
      throw new UserError('No se pudo leer el contenido de la solicitud.');
   }
}

/** Serialize a response.
 * @param res Open response.
 * @param value JSON result.
 * @param status HTTP status.
 * @returns Nothing.
 */
export function json(res: ServerResponse, value: unknown, status = 200) {
   res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
   });
   res.end(JSON.stringify(value ?? null));
}
