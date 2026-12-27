import { UserError } from '../core/limits.ts';
import { blockIds, unpack } from './archive.ts';
import { clients, type Client } from './installations.ts';
import { pathRevision } from './path.ts';

export type Resources = {
   files: Map<string, Uint8Array>;
   ids: string[];
   client: Client;
};

const active = new Map<string, Resources>();
let scanned: Client[] = [];
let validUntil = 0;
let cachedRevision = -1;

/**
 * Get one archive for a batch of operations, evicting old archives by recency.
 * @param version Exact Java version requested by the project.
 * @returns Immutable-by-convention resource set for the installed version.
 */
export function resources(version: string): Resources {
   if (cachedRevision !== pathRevision || performance.now() >= validUntil) {
      scanned = clients();
      cachedRevision = pathRevision;
      validUntil = performance.now() + 500;
   }
   const client = scanned.find((entry) => entry.installation.id === version);
   if (!client)
      throw new UserError('Instala esta versión desde Minecraft Launcher y vuelve a intentarlo.');
   const existing = active.get(version);
   active.delete(version);
   if (existing?.client === client) {
      active.set(version, existing);
      return existing;
   }
   try {
      const files = unpack(client.file, true);
      const result = { client, files, ids: blockIds(files) };
      const oldest = active.keys().next().value;
      if (active.size >= 2 && oldest !== undefined) active.delete(oldest);
      active.set(version, result);
      return result;
   } catch {
      throw new UserError('No se pudo leer el cliente instalado. Vuelve a instalar esta versión.');
   }
}
