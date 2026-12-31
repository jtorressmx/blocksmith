import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import type { Installation } from '../../../shared/types.ts';
import { minecraftVersion } from '../../../shared/versions.ts';
import { UserError } from '../../core/limits.ts';
import { blockIds, unpack } from './archive.ts';
import { bedrock, bedrockInstallations } from './bedrock.ts';
import { json } from './json.ts';
import { gamePath } from './path.ts';

export type Client = {
   installation: Extract<Installation, { edition: 'java' }>;
   root: string;
   file: string;
   stamp: string;
};

const previous = new Map<string, { stamp: string; result?: Client }>();

/**
 * Identify the actual game release even in a loader-specific folder.
 * @param root Launcher directory.
 * @param source Directory name under versions.
 * @param file Absolute path to the local JAR.
 * @param stamp File revision for archive invalidation.
 * @returns Client metadata, or undefined for missing and unsupported manifests.
 */
function identify(root: string, source: string, file: string, stamp: string): Client | undefined {
   const entries = unpack(file, false);
   const { id, world_version: dataVersion } = json(entries.get('version.json'));
   const count = blockIds(entries).length;
   if (
      typeof id !== 'string' ||
      !/^[\w.-]{1,80}$/.test(id) ||
      typeof dataVersion !== 'number' ||
      !Number.isSafeInteger(dataVersion) ||
      dataVersion < 1 ||
      dataVersion > 2_147_483_647 ||
      !count
   )
      return;
   return {
      installation: { id, edition: 'java', release: id, source, count, dataVersion },
      root,
      file,
      stamp,
   };
}

/**
 * Find a complete client, ignoring broken downloads and unrelated libraries.
 * @param root Launcher directory.
 * @param source Folder name returned by the local directory listing.
 * @returns Metadata for a usable JAR, reused while the file is unchanged.
 */
function inspect(root: string, source: string): Client | undefined {
   const file = join(root, 'versions', source, source + '.jar');
   try {
      const stats = lstatSync(file, { throwIfNoEntry: false });
      if (!stats?.isFile() || stats.size > 128 * 1024 * 1024) return;
      const stamp = stats.mtimeMs + ':' + stats.size;
      const cached = previous.get(file);
      if (cached?.stamp === stamp) return cached.result;
      const result = identify(root, source, file, stamp);
      previous.set(file, { stamp, result });
      return result;
   } catch {
      return;
   }
}

/**
 * Discover installed Java releases, preferring the vanilla folder per version. No inputs.
 * @returns Deduplicated clients, newest world data version first.
 */
export function clients(): Client[] {
   const root = gamePath();
   const versions = new Map<string, Client>();
   try {
      for (const dir of readdirSync(join(root, 'versions'), { withFileTypes: true })) {
         if (!dir.isDirectory()) continue;
         const client = inspect(root, dir.name);
         if (!client) continue;
         const { id } = client.installation;
         if (!versions.has(id) || id === dir.name) versions.set(id, client);
      }
   } catch {
      return [];
   }
   return [...versions.values()].sort(
      (a, b) => b.installation.dataVersion - a.installation.dataVersion
   );
}

/** Select a stable local art source without using it as the Bedrock block registry.
 * @param installed Local Java clients, newest first.
 * @returns The newest regular release, if present.
 */
export function artwork(installed: Client[]) {
   return installed.find((client) => /^\d+(?:\.\d+)+$/.test(client.installation.id));
}

/**
 * List usable installations without revealing absolute paths. No inputs.
 * @returns Local Java clients followed by built-in Bedrock targets.
 */
export function installations(): Installation[] {
   return [...clients().map((client) => client.installation), ...bedrockInstallations()];
}

/** Require the exact registry selected by the user without switching editions.
 * @param version Stored version key.
 * @returns The matching installation or an actionable availability error.
 */
export function installation(version: string): Installation {
   const found =
      bedrock(version)?.installation ??
      clients().find((client) => client.installation.id === version)?.installation;
   if (found) return found;
   throw new UserError(
      minecraftVersion(version).edition === 'bedrock'
         ? 'Elige una versión de Bedrock disponible en Blocksmith.'
         : 'Instala la versión seleccionada desde Minecraft Launcher y vuelve a intentarlo.'
   );
}
