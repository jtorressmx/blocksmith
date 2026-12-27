import type { WebGLRenderer } from 'three';

import type { Build } from '../../shared/types.ts';
import { frameThumbnail } from './framing.ts';
import { createRenderer, loadWorld } from './world.ts';

const width = 640;
const height = 360;
let renderer: WebGLRenderer | null | undefined;

/**
 * Render an isometric project thumbnail with a shared drawing context.
 * @param build Complete project snapshot.
 * @returns Transparent PNG data URL sized for a gallery card.
 */
export async function thumbnail(build: Build) {
   const world = await loadWorld(build, true);
   try {
      const camera = frameThumbnail(world.chunks.positions(), world.space.bounds, width / height);
      if (renderer === undefined) {
         try {
            renderer = createRenderer();
            renderer.setSize(width, height, false);
         } catch {
            renderer = null;
         }
      }
      if (!renderer || renderer.getContext().isContextLost()) {
         const { rasterPreview } = await import('./raster.ts');
         return rasterPreview(world, camera, width, height);
      }
      renderer.render(world.scene, camera);
      return renderer.domElement.toDataURL('image/png');
   } finally {
      world.dispose();
   }
}
