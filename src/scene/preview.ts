import type { WebGLRenderer } from 'three';

import type { Build } from '../../shared/types.ts';
import type { DisplayMode } from './display.ts';
import { frameThumbnail } from './framing.ts';
import { lightingWorker } from './lighting.ts';
import { uploadTerrain } from './upload.ts';
import { createRenderer, loadWorld } from './world.ts';

const width = 640;
const height = 360;
let renderer: WebGLRenderer | null | undefined;

/**
 * Render an isometric project thumbnail at noon with a shared drawing context.
 * @param build Complete project snapshot.
 * @param display Selected lighting mode, including for the software fallback.
 * @param signal Cancels pending work when the gallery releases the card.
 * @returns Transparent PNG data URL sized for a gallery card.
 */
export async function thumbnail(build: Build, display: DisplayMode, signal: AbortSignal) {
   const worker = lightingWorker();
   const world = await loadWorld(build, display, { signal, worker }).finally(worker.dispose);
   try {
      signal.throwIfAborted();
      const camera = frameThumbnail(world.chunks.positions(), world.bounds, width / height);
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
         signal.throwIfAborted();
         return rasterPreview(world, camera, width, height).toDataURL('image/png');
      }
      await uploadTerrain(renderer, [world], signal);
      renderer.render(world.scene, camera);
      return renderer.domElement.toDataURL('image/png');
   } finally {
      world.dispose();
   }
}
