import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { crc32 } from 'node:zlib';
import { type Entry, openPromise } from 'yauzl';

import { UserError } from '../core/limits.ts';
import { registerWorld } from './saves.ts';

const limit = 1024 ** 3;
const files =
   /^(?:level\.dat|data\/minecraft\/world_gen_settings\.dat|(?:dimensions\/minecraft\/overworld\/)?region\/r\.-?\d+\.-?\d+\.mca|db\/(?:CURRENT|MANIFEST-\d+|\d+\.(?:ldb|log)))$/;

/** Receive an explicitly selected .zip or .mcworld without buffering the archive in memory.
 * @param input Binary upload or stream from a local file.
 * @param signal Abort on dialog close or MCP cancellation.
 * @returns A session handle after validating the root, paths, sizes and checksums.
 */
export async function importWorld(input: AsyncIterable<Uint8Array>, signal: AbortSignal) {
   const temp = await mkdtemp(join(tmpdir(), 'blocksmith-import-'));
   const archive = join(temp, 'source.zip');
   const root = join(temp, 'world');
   let retained = false;
   try {
      await pipeline(
         async function* () {
            let size = 0;
            for await (const chunk of input) {
               if ((size += chunk.byteLength) > limit)
                  throw new UserError(
                     'El archivo supera 1 GiB. Abre la carpeta del mundo desde la aplicación.'
                  );
               yield chunk;
            }
         },
         createWriteStream(archive, { flags: 'wx' }),
         { signal }
      );
      const zip = await openPromise(archive, { autoClose: false, strictFileNames: true });
      try {
         const entries: Entry[] = [];
         const prefixes: string[] = [];
         if (zip.entryCount > 100000) throw new RangeError();
         for await (const entry of zip.eachEntry()) {
            signal.throwIfAborted();
            if (/(^|\/)level\.dat$/.test(entry.fileName))
               prefixes.push(entry.fileName.slice(0, -9));
            entries.push(entry);
         }
         if (prefixes.length !== 1)
            throw new UserError('Selecciona un solo mundo con su archivo level.dat.');
         let total = 0;
         for (const entry of entries) {
            if (!entry.fileName.startsWith(prefixes[0])) continue;
            const name = entry.fileName.slice(prefixes[0].length);
            if (!files.test(name)) continue;
            if (
               entry.isEncrypted() ||
               entry.uncompressedSize > limit ||
               (total += entry.uncompressedSize) > 2 * limit
            )
               throw new UserError(
                  'El mundo está cifrado o supera 2 GiB descomprimido. Usa la carpeta local.'
               );
            signal.throwIfAborted();
            const dest = join(root, name);
            await mkdir(join(dest, '..'), { recursive: true });
            const stream = await zip.openReadStreamPromise(entry);
            let checksum = 0;
            await pipeline(
               stream,
               async function* (blocks: AsyncIterable<Buffer>) {
                  for await (const block of blocks) {
                     checksum = crc32(block, checksum);
                     yield block;
                  }
               },
               createWriteStream(dest, { flags: 'wx' }),
               { signal }
            );
            if (checksum !== entry.crc32) throw new RangeError();
         }
      } finally {
         zip.close();
      }
      await rm(archive, { maxRetries: 3 });
      signal.throwIfAborted();
      const info = registerWorld(root, temp);
      retained = true;
      return info;
   } catch (error) {
      if (error instanceof UserError) throw error;
      throw new UserError(
         signal.aborted
            ? 'Importación cancelada.'
            : 'No se pudo abrir la partida. Comprueba el archivo .zip o .mcworld.'
      );
   } finally {
      if (!retained) await rm(temp, { recursive: true, force: true, maxRetries: 3 });
   }
}

/** Open a folder or archive explicitly selected through a trusted local interface.
 * @param path Absolute path supplied by the native picker or local agent.
 * @param signal Cancellation of a pending upload.
 * @returns Public metadata and a temporary label, never the source path.
 */
export async function openWorld(path: string, signal: AbortSignal) {
   if (!isAbsolute(path) || /^[\\/]{2}/.test(path))
      throw new UserError('Elige una partida local con ruta absoluta.');
   const stat = await lstat(path).catch(() => undefined);
   if (stat?.isDirectory()) return registerWorld(path);
   if (stat?.isFile() && /\.(zip|mcworld)$/i.test(path))
      return importWorld(createReadStream(path), signal);
   throw new UserError('Elige la carpeta del mundo o un archivo .zip o .mcworld.');
}
