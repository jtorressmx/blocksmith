import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { unzipSync } from 'fflate';
import { z } from 'zod';

import { UserError } from '../core/limits.ts';
import { packaged } from '../runtime.ts';
import { dataDir } from '../storage.ts';

declare const BLOCKSMITH_BEDROCK_ROOT: string | undefined;
export const serverVersion = '1.26.71.1';
export const executable = 'bedrock_server.exe';
export const packs = ['behavior_packs', 'resource_packs', 'data', 'definitions'];
const archiveHash = 'eb4e3845b3d4bb31b4bbb520fa0c102e4106e2f94df3dd9b17dc57273d2d29ed';
const marker = '.blocksmith-managed';
const external = process.env.BLOCKSMITH_BEDROCK_SERVER;
export const root = resolve(
   external ||
      (typeof BLOCKSMITH_BEDROCK_ROOT === 'string'
         ? BLOCKSMITH_BEDROCK_ROOT
         : packaged
           ? join(dataDir, 'bedrock-server')
           : join(import.meta.dirname, '../../.data/bedrock-server'))
);
const supported = process.platform === 'win32' && process.arch === 'x64';
export const dependencyRequest = z.discriminatedUnion('action', [
   z.strictObject({ action: z.literal('install'), acceptedTerms: z.literal(true) }),
   z.strictObject({ action: z.literal('remove'), confirmRemoval: z.literal(true) }),
   z.strictObject({ action: z.literal('status') }),
]);
let changing = false;

/** Inspect the installation without launching a process or exposing local paths. No inputs.
 * @returns Availability and ownership for settings and MCP.
 */
export function bedrockStatus() {
   let installed = false;
   let managed = false;
   if (supported && existsSync(root)) {
      try {
         if (
            !external &&
            lstatSync(root).isDirectory() &&
            lstatSync(join(root, marker), { throwIfNoEntry: false })?.isFile()
         )
            managed = readFileSync(join(root, marker), 'utf8') === archiveHash;
         installed =
            lstatSync(join(root, executable)).isFile() &&
            packs.every((name) => lstatSync(join(root, name)).isDirectory());
      } catch {
         installed = false;
      }
   }
   return {
      version: serverVersion,
      supported,
      installed,
      managed,
      external: !!external || (!managed && existsSync(root)),
   };
}

/** Download only the pinned Microsoft archive and publish a complete installation atomically.
 * @param signal Cancellation propagated from the settings panel or MCP.
 * @returns Completion after the verified runtime is in place.
 */
async function install(signal: AbortSignal) {
   const url =
      'https://www.minecraft.net/bedrockdedicatedserver/bin-win/bedrock-server-' +
      serverVersion +
      '.zip';
   const response = await fetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]),
   });
   if (!response.ok || !response.body)
      throw new UserError(
         'Minecraft no ofrece la versión compatible. Revisa tu conexión o actualiza Blocksmith.'
      );
   const hash = createHash('sha256');
   const parts: Uint8Array[] = [];
   let size = 0;
   for await (const part of response.body) {
      size += part.length;
      if (size > 100 * 1024 * 1024)
         throw new UserError('La descarga de Bedrock supera el tamaño esperado.');
      hash.update(part);
      parts.push(part);
   }
   if (hash.digest('hex') !== archiveHash)
      throw new UserError('El paquete descargado no corresponde al servidor oficial compatible.');
   const files = unzipSync(Buffer.concat(parts), {
      filter: ({ name }) =>
         !name.endsWith('/') && (name === executable || packs.includes(name.split('/')[0])),
   });
   await mkdir(dirname(root), { recursive: true });
   const temp = await mkdtemp(join(dirname(root), 'blocksmith-install-'));
   try {
      const dirs = new Set<string>();
      for (const [name, bytes] of Object.entries(files)) {
         signal.throwIfAborted();
         if (
            name.includes('\\') ||
            name.includes(':') ||
            name.split('/').some((part) => !part || part === '.' || part === '..')
         )
            throw new RangeError();
         const target = join(temp, name);
         const directory = dirname(target);
         if (!dirs.has(directory)) {
            await mkdir(directory, { recursive: true });
            dirs.add(directory);
         }
         await writeFile(target, bytes, { flag: 'wx' });
      }
      if (!files[executable] || !packs.every((name) => existsSync(join(temp, name))))
         throw new RangeError();
      await writeFile(join(temp, marker), archiveHash, { flag: 'wx' });
      signal.throwIfAborted();
      await rename(temp, root);
   } finally {
      await rm(temp, { recursive: true, force: true, maxRetries: 3 });
   }
}

/** Manage only Blocksmith's private runtime, never a user-supplied server or saved worlds.
 * Deletion requires an unshared executable. Running jobs hold a hard link to it.
 * @param request Explicit action with consent for the requested change.
 * @param signal Cancels the download before the installation becomes visible.
 * @returns Current server capabilities after the operation.
 */
export async function manageBedrock(
   request: z.infer<typeof dependencyRequest>,
   signal: AbortSignal
) {
   const status = bedrockStatus();
   if (request.action === 'status') return status;
   if (!supported || status.external)
      throw new UserError('Solo se administra la instalación propia de Blocksmith en Windows x64.');
   if (changing) throw new UserError('Hay otra operación de Bedrock en curso.');
   changing = true;
   try {
      if (request.action === 'install') {
         if (!status.installed) {
            if (status.managed)
               throw new UserError(
                  'Elimina la instalación incompleta y vuelve a instalar el servidor.'
               );
            await install(signal);
         }
      } else if (status.managed) {
         const binary = lstatSync(join(root, executable), { throwIfNoEntry: false });
         if (binary && binary.nlink > 1)
            throw new UserError(
               'Hay una generación de Bedrock en curso. Espera a que termine para eliminar el servidor.'
            );
         const allowed = new Set([...packs, executable, marker]);
         if ((await readdir(root)).some((name) => !allowed.has(name)))
            throw new UserError(
               'La carpeta contiene archivos externos. Se ha conservado la instalación.'
            );
         signal.throwIfAborted();
         await rm(root, { recursive: true, maxRetries: 3 });
      }
      return bedrockStatus();
   } catch (error) {
      if (error instanceof UserError) throw error;
      if (signal.aborted) throw new UserError('Instalación cancelada.');
      throw new UserError(
         request.action === 'remove'
            ? 'No se pudo eliminar el servidor. Espera a que termine la generación.'
            : 'No se pudo instalar Bedrock Dedicated Server. Revisa la conexión y el espacio disponible.'
      );
   } finally {
      changing = false;
   }
}
