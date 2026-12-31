import { apiUrl } from '../../api/space.ts';
import { inflateSync } from 'fflate';

import { type TerrainData, unpackTerrain } from '../../../shared/overworld.ts';

let cache: { workspace?: string; id: string; chunks: number; terrain: TerrainData } | undefined;

/** Reload the compressed base when another client adds terrain.
 * @param id Project UUID.
 * @param chunks Loaded column count for the displayed revision.
 * @param signal Cancellation when changing project or leaving the viewer.
 * @param workspace Explicit project for directory thumbnails.
 * @returns The decoded full-height fragment.
 */
export async function landscape(
   id: string,
   chunks: number,
   signal?: AbortSignal,
   workspace?: string
) {
   if (cache?.id !== id || cache.chunks !== chunks || cache.workspace !== workspace) {
      const response = await fetch(
         apiUrl('overworld?' + new URLSearchParams({ id, chunks: String(chunks) }), workspace),
         {
            signal,
         }
      );
      if (!response.ok) throw new Error('No se pudo cargar el terreno.');
      const bytes = new Uint8Array(await response.arrayBuffer());
      signal?.throwIfAborted();
      cache = { workspace, id, chunks, terrain: unpackTerrain(inflateSync(bytes)) };
   }
   return cache.terrain;
}
