import { inflateSync } from 'fflate';

import { type TerrainData, unpackTerrain } from '../../shared/overworld.ts';

let cache: { id: string; terrain: TerrainData } | undefined;

/** Load the immutable compressed base once per project.
 * @param id Project UUID.
 * @param signal Cancellation when changing project or leaving the viewer.
 * @returns The decoded full-height fragment.
 */
export async function landscape(id: string, signal?: AbortSignal) {
   if (cache?.id !== id) {
      const response = await fetch('/api/overworld?' + new URLSearchParams({ id }), {
         signal,
      });
      if (!response.ok) throw new Error('No se pudo cargar el terreno.');
      const bytes = new Uint8Array(await response.arrayBuffer());
      signal?.throwIfAborted();
      cache = { id, terrain: unpackTerrain(inflateSync(bytes)) };
   }
   return cache.terrain;
}
