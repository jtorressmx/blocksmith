import { minecraftVersion } from '../../../shared/versions.ts';
import { UserError } from '../../core/limits.ts';
import { blockIds, unpack } from './archive.ts';
import { bedrock } from './bedrock.ts';
import { artwork, clients, type Client } from './installations.ts';
import { pathRevision } from './path.ts';

export type Resources = {
   files: Map<string, Uint8Array>;
   ids: string[];
   version: string;
   client?: Client;
   bedrock?: ReturnType<typeof bedrock>;
};

const active = new Map<string, Resources>();
let scanned: Client[] = [];
let validUntil = 0;
let cachedRevision = -1;

/**
 * Get one archive for a batch of operations, evicting old archives by recency.
 * @param version Exact edition and release key requested by the project.
 * @returns Registry and local art, sharing an optional Java archive for Bedrock previews.
 */
export function resources(version: string): Resources {
   if (cachedRevision !== pathRevision || performance.now() >= validUntil) {
      scanned = clients();
      cachedRevision = pathRevision;
      validUntil = performance.now() + 500;
   }
   const target = bedrock(version);
   if (!target && minecraftVersion(version).edition === 'bedrock')
      throw new UserError('Elige una versión de Bedrock disponible en Blocksmith.');
   const client = target
      ? artwork(scanned)
      : scanned.find((entry) => entry.installation.id === version);
   if (!client && !target)
      throw new UserError('Instala esta versión desde Minecraft Launcher y vuelve a intentarlo.');
   const existing = active.get(version);
   active.delete(version);
   if (existing && existing.client === client) {
      active.set(version, existing);
      return existing;
   }
   const shared =
      client && [...active.values()].find((item) => item.client === client && item.files.size);
   let files = shared?.files;
   try {
      if (client && !files) files = unpack(client.file, true);
   } catch {
      if (!target)
         throw new UserError(
            'No se pudo leer el cliente instalado. Vuelve a instalar esta versión.'
         );
   }
   files ??= new Map<string, Uint8Array>();
   const ids = target ? [...target.dictionary.keys()].sort() : blockIds(files);
   const result = { version, bedrock: target, client, files, ids };
   const oldest = active.keys().next().value;
   if (active.size >= 2 && oldest !== undefined) active.delete(oldest);
   active.set(version, result);
   return result;
}
