import type { Build } from '../../../shared/types.ts';
import { chunkGroup } from './chunks.ts';
import { frameThumbnail } from './framing.ts';
import { rasterPreview } from './raster.ts';
import { indexSpace } from '../space.ts';
import { loadPalette } from '../world.ts';

const previews = new WeakMap<Build, Map<number, string>>();

/** Render a complete inventory item without opening another WebGL context.
 * @param build Project supplying the shared models and textures.
 * @param state Exact block state or base ID for an aggregated material.
 * @returns Cached isometric PNG or an empty string for missing or invisible geometry.
 */
export async function blockPreview(build: Build, state: string) {
   const { atlas, previews: shapes, indices } = await loadPalette(build);
   const index = indices.get(state);
   if (index === undefined || !shapes[index].faces.length) return '';
   const cache = previews.get(build) ?? new Map<number, string>();
   const cached = cache.get(index);
   if (cached) return cached;
   const space = indexSpace([[0, 0, 0, index]]);
   const chunks = chunkGroup(space, shapes, atlas, 'lit');
   try {
      const camera = frameThumbnail(chunks.positions(), space.bounds, 1);
      const image = rasterPreview({ atlas, chunks }, camera, 108, 108).toDataURL('image/png');
      cache.set(index, image);
      previews.set(build, cache);
      return image;
   } finally {
      chunks.dispose();
   }
}
