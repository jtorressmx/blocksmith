import { apiUrl } from '../../api/space.ts';
import { inflateSync } from 'fflate';

import { type TerrainData, unpackTerrain } from '../../../shared/overworld.ts';

let cache: { id: string; chunks: number; terrain: TerrainData } | undefined;

/** Reload the compressed base when another client adds terrain.
 * @param id Project UUID.
 * @param chunks Loaded column count for the displayed revision.
 * @param signal Cancellation when changing project or leaving the viewer.
 * @returns The decoded full-height fragment.
 */
export async function landscape(id: string, chunks: number, signal?: AbortSignal) {
   if (cache?.id !== id || cache.chunks !== chunks) {
      const response = await fetch(
         apiUrl('overworld?' + new URLSearchParams({ id, chunks: String(chunks) })),
         {
            signal,
         }
      );
      if (!response.ok) throw new Error('No se pudo cargar el terreno.');
      const bytes = new Uint8Array(await response.arrayBuffer());
      signal?.throwIfAborted();
      cache = { id, chunks, terrain: unpackTerrain(inflateSync(bytes)) };
   }
   return cache.terrain;
}
