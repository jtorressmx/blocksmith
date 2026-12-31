import { addAbortSignal } from 'node:stream';
import { crc32 } from 'node:zlib';

import { zipSync } from 'fflate';
import { type Entry, fromBufferPromise, type ZipFile } from 'yauzl';
import { z } from 'zod';

import { maxModelProjectBytes } from '../../../shared/model-project.ts';
import { UserError } from '../limits.ts';
import { modelStage, modelTarget } from './model-schema.ts';
import { readModelSnapshot, restoreModel } from './models.ts';
import { projectSound, projectSounds, restoreSounds } from './sound-assets.ts';
import { projectTextures, restoreTextures } from './visual-assets.ts';

const kind = 'blocksmith-workshop-model';
const version = 1;
const manifestPath = 'project.json';
const header = z.object({ kind: z.literal(kind), version: z.int().positive() });
const manifestV1 = z.strictObject({
   kind: z.literal(kind),
   version: z.literal(1),
   name: z.string().min(1).max(80),
   stage: modelStage,
   origin: modelTarget.extend({ updated: z.int() }),
   family: z.unknown(),
   sounds: z.array(projectSound).max(96),
});
/** Locate a WAV within the archive.
 * @param id Sample content ID.
 * @returns Logical ZIP entry name.
 */
function wavPath(id: string): string {
   return 'sounds/' + id + '.wav';
}

/** Locate a PNG within the archive.
 * @param id Texture content ID.
 * @returns Logical ZIP entry name.
 */
function pngPath(id: string): string {
   return 'textures/' + id + '.png';
}

/** Package the approved workshop revision and its independent media as a versioned ZIP.
 * @param id Published family UUID.
 * @param revision Exact revision selected for export.
 * @returns Complete portable project bytes.
 */
export function exportModelProject(id: string, revision: number): Uint8Array<ArrayBuffer> {
   const { info, family, document } = readModelSnapshot(id, revision);
   const files: Record<string, Uint8Array> = {};
   const sounds = projectSounds(family).map(({ info, file, pcm }) => {
      if (pcm) files[wavPath(info.id)] = pcm;
      return { info, file };
   });
   for (const [id, png] of projectTextures(family)) files[pngPath(id)] = png;
   files[manifestPath] = Buffer.from(
      JSON.stringify({
         kind,
         version,
         name: info.name,
         stage: info.stage,
         origin: { id, revision, updated: info.updated },
         family: JSON.parse(document),
         sounds,
      })
   );
   return new Uint8Array(zipSync(files, { level: 3 }));
}

/** Read a bounded archive entry and check its CRC before returning it for validation.
 * @param zip Open in-memory archive.
 * @param entry Entry with a prevalidated size.
 * @param signal Cancellation of the original import request.
 * @returns Verified bytes with no file system side effects.
 */
async function readEntry(zip: ZipFile, entry: Entry, signal: AbortSignal): Promise<Buffer> {
   signal.throwIfAborted();
   const stream = addAbortSignal(signal, await zip.openReadStreamPromise(entry));
   const data = Buffer.alloc(entry.uncompressedSize);
   let offset = 0,
      checksum = 0;
   for await (const chunk of stream) {
      if (!Buffer.isBuffer(chunk) || offset + chunk.length > data.length) throw new RangeError();
      offset += chunk.copy(data, offset);
      checksum = crc32(chunk, checksum);
   }
   if (offset !== data.length || checksum !== entry.crc32) throw new RangeError();
   return data;
}

/** Read the manifest first and accept only bounded resource entries for its supported version.
 * @param archive Complete uploaded project bytes.
 * @param signal Cancellation while decoding the archive.
 * @returns Validated manifest and media indexed by logical ZIP paths.
 */
async function openProject(archive: Buffer, signal: AbortSignal) {
   if (archive.length > maxModelProjectBytes)
      throw new UserError('El proyecto de taller supera los 32 MiB.');
   try {
      const zip = await fromBufferPromise(archive, { autoClose: false, strictFileNames: true });
      try {
         if (zip.entryCount > 129)
            throw new UserError('El proyecto de taller contiene demasiados archivos.');
         const entries = new Map<string, Entry>();
         let total = 0;
         for await (const entry of zip.eachEntry()) {
            signal.throwIfAborted();
            if (
               entry.isEncrypted() ||
               entries.has(entry.fileName) ||
               (total += entry.uncompressedSize) > maxModelProjectBytes
            )
               throw new UserError(
                  'El proyecto contiene archivos duplicados, cifrados o demasiado grandes.'
               );
            entries.set(entry.fileName, entry);
         }
         const manifest = entries.get(manifestPath);
         if (!manifest || manifest.uncompressedSize > 4 * 1024 * 1024)
            throw new UserError('Falta un manifiesto válido para el proyecto de taller.');
         entries.delete(manifestPath);
         const data: unknown = JSON.parse(
            new TextDecoder('utf-8', { fatal: true }).decode(await readEntry(zip, manifest, signal))
         );
         const project = header.safeParse(data);
         if (!project.success)
            throw new UserError('El archivo no identifica un proyecto de Taller 3D de Blocksmith.');
         if (project.data.version !== version)
            throw new UserError(
               'La versión ' + project.data.version + ' del proyecto de taller no es compatible.'
            );
         const parsed = manifestV1.safeParse(data);
         if (!parsed.success)
            throw new UserError('El manifiesto del proyecto de taller es inválido.');
         const files = new Map<string, Buffer>();
         for (const [path, entry] of entries) {
            const limit = /^sounds\/[0-9a-f]{64}\.wav$/.test(path)
               ? 6 * 1024 * 1024
               : /^textures\/[0-9a-f]{64}\.png$/.test(path)
                 ? 65536
                 : 0;
            if (!limit || entry.uncompressedSize > limit)
               throw new UserError(
                  'El proyecto contiene un archivo inesperado o demasiado grande.'
               );
            files.set(path, await readEntry(zip, entry, signal));
         }
         return { manifest: parsed.data, files };
      } finally {
         zip.close();
      }
   } catch (error) {
      if (error instanceof UserError) throw error;
      throw new UserError(
         signal.aborted
            ? 'Importación cancelada.'
            : 'No se pudo leer el archivo .bsmodel. Comprueba que esté completo.'
      );
   }
}

/** Restore a complete project as a separate publication, rolling back on any missing or extra asset.
 * @param archive Uploaded .bsmodel file.
 * @param signal Cancellation before committing the publication.
 * @returns Metadata for the new model in the local gallery.
 */
export async function importModelProject(archive: Buffer, signal: AbortSignal) {
   const { manifest, files } = await openProject(archive, signal);
   signal.throwIfAborted();

   /** Retrieve an expected asset once so the import can detect unused files.
    * @param path Logical resource path derived from a validated content ID.
    * @returns Bytes of the asset required by the model.
    */
   function take(path: string): Buffer {
      const bytes = files.get(path);
      if (!bytes) throw new UserError('Falta un recurso referenciado en el proyecto de taller.');
      files.delete(path);
      return bytes;
   }

   return restoreModel(manifest.name, manifest.stage, manifest.family, (family) => {
      restoreSounds(family, manifest.sounds, (id) => take(wavPath(id)));
      restoreTextures(family, (id) => take(pngPath(id)));
      if (files.size) throw new UserError('El paquete contiene recursos ajenos al proyecto.');
   });
}
