import { terrainChunks } from '@shared/overworld.ts';
import type { Project } from '@shared/types.ts';
import { read } from '@/api/client.ts';
import { pageSpace } from '@/api/space.ts';
import { type DisplayMode, displayModes } from '@/scene/display.ts';

const images = new Map<string, Blob>();
let database: Promise<IDBDatabase> | undefined;
let pending = Promise.resolve();

/** Identify the rendered content independently of names or gallery layout.
 * @param id Local project identifier.
 * @param snapshot Geometry revision shown on the card.
 * @param chunks Loaded terrain coverage independent of model edits.
 * @param display Lighting mode for this image.
 * @returns Shared memory and disk cache key.
 */
function imageKey(id: string, snapshot: number, chunks: number, display: DisplayMode) {
   return id + ':' + snapshot + (chunks ? ':' + chunks : '') + ':' + display;
}

/** Open the profile's disposable image store once. No inputs.
 * @returns A connection shared by the visible cards.
 */
function openStore() {
   return new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('blocksmith-thumbnails', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('images');
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('La caché de imágenes está ocupada.'));
      request.onsuccess = () => {
         const db = request.result;
         db.onversionchange = () => {
            db.close();
            database = undefined;
         };
         resolve(db);
      };
   });
}

/** Run an optional disk operation, keeping memory previews usable without storage access.
 * @param mode Read or update access for this transaction.
 * @param run Receives the image store and returns the request whose result to read.
 * @returns The committed result or undefined if storage is unavailable.
 */
async function access<T>(
   mode: 'readonly' | 'readwrite',
   run: (store: IDBObjectStore) => IDBRequest<T>
) {
   try {
      const db = await (database ??= openStore());
      return await new Promise<T>((resolve, reject) => {
         const transaction = db.transaction('images', mode);
         const request = run(transaction.objectStore('images'));
         transaction.oncomplete = () => resolve(request.result);
         transaction.onabort = () => reject(transaction.error);
      });
   } catch {
      return undefined;
   }
}

/** Keep only the current nonempty snapshots, including every lighting variant.
 * @param projects Complete library before filtering or pagination.
 * @param workspace Project whose cache entries can be pruned.
 * @returns Completion after obsolete image keys have been removed.
 */
export async function pruneThumbnails(projects: Project[], workspace: string) {
   const active = new Set<string>();
   for (const { id, snapshot, count, world } of projects) {
      if (!count && !world) continue;
      for (const mode of displayModes)
         active.add(workspace + '/' + imageKey(id, snapshot, terrainChunks(world), mode));
   }
   for (const key of images.keys())
      if (key.startsWith(workspace + '/') && !active.has(key)) images.delete(key);
   await access('readwrite', (store) => {
      const keys = store.getAllKeys();
      keys.onsuccess = () => {
         for (const key of keys.result)
            if (
               typeof key !== 'string' ||
               !key.includes('/') ||
               (key.startsWith(workspace + '/') && !active.has(key))
            )
               store.delete(key);
      };
      return keys;
   });
}

/** Read visible images in parallel and serialize only the missing models on the GPU.
 * @param id Local project identifier.
 * @param snapshot Geometry revision shown on the card, unaffected by renames.
 * @param chunks Loaded terrain coverage shown on the card.
 * @param display Lighting mode used to render the image.
 * @param signal Cancels a card that left the gallery.
 * @param repair Bypass both caches if the browser could not decode the stored image.
 * @param workspace Explicit project ID when rendering directory thumbnails.
 * @returns The stored or newly rendered PNG for this exact snapshot.
 */
export async function projectThumbnail(
   id: string,
   snapshot: number,
   chunks: number,
   display: DisplayMode,
   signal: AbortSignal,
   repair: boolean,
   workspace?: string
) {
   const key = (workspace ?? pageSpace()) + '/' + imageKey(id, snapshot, chunks, display);
   if (repair) images.delete(key);
   const stored: unknown = repair
      ? undefined
      : (images.get(key) ?? (await access('readonly', (store) => store.get(key))));
   signal.throwIfAborted();
   let image: Blob;
   if (stored instanceof Blob && stored.type === 'image/png' && stored.size) {
      image = stored;
   } else {
      const render = pending.then(async () => {
         signal.throwIfAborted();
         const ready = images.get(key);
         if (ready) return ready;
         const { thumbnail } = await import('@/scene/rendering/preview.ts');
         signal.throwIfAborted();
         const build = await read(id, false, signal, workspace);
         if (build.snapshot !== snapshot || terrainChunks(build.world) !== chunks)
            throw new Error('El proyecto ha cambiado.');
         const png = await thumbnail(build, display, signal, workspace);
         signal.throwIfAborted();
         void access('readwrite', (store) => store.put(png, key));
         return png;
      });
      pending = render.then(
         () => undefined,
         () => undefined
      );
      image = await render;
   }
   if (images.size >= 42 && !images.has(key)) {
      const first = images.keys().next().value;
      if (first) images.delete(first);
   }
   images.set(key, image);
   return image;
}
