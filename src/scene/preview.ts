import type { WebGLRenderer } from 'three';

import type { Build } from '../../shared/types.ts';
import type { DisplayMode } from './display.ts';
import { frameThumbnail } from './framing.ts';
import { createRenderer, loadWorld } from './world.ts';

const width = 640;
const height = 360;
let renderer: WebGLRenderer | null | undefined;

/**
 * Render an isometric project thumbnail with a shared drawing context.
 * @param build Complete project snapshot.
 * @param display Selected lighting mode, including for the software fallback.
 * @returns Transparent PNG data URL sized for a gallery card.
 */
export async function thumbnail(build: Build, display: DisplayMode) {
   const world = await loadWorld(build, true, display);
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
      renderer.shadowMap.enabled = display === 'lit';
      renderer.render(world.scene, camera);
      return renderer.domElement.toDataURL('image/png');
   } finally {
      world.dispose();
   }
}
