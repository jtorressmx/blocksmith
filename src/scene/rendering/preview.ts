import type { WebGLRenderer } from 'three';

import type { Build } from '../../../shared/types.ts';
import type { DisplayMode } from '../display.ts';
import { frameThumbnail } from './framing.ts';
import { lightingWorker } from './lighting.ts';
import { uploadTerrain } from './upload.ts';
import { createRenderer, loadWorld } from '../world.ts';

const width = 640;
const height = 360;
let renderer: WebGLRenderer | null | undefined;

/** Encode the current frame asynchronously before reusing the drawing surface.
 * @param canvas Rendered WebGL or software thumbnail.
 * @returns A transparent PNG suitable for local storage.
 */
function encode(canvas: HTMLCanvasElement) {
   return new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((image) => {
         if (image) resolve(image);
         else reject(new Error('No se pudo generar la miniatura.'));
      }, 'image/png');
   });
}

/**
 * Render an isometric project thumbnail at noon with a shared drawing context.
 * @param build Complete project snapshot.
 * @param display Selected lighting mode, including for the software fallback.
 * @param signal Cancels pending work when the gallery releases the card.
 * @param workspace Directory project used to read the terrain.
 * @returns Transparent PNG image sized for a gallery card.
 */
export async function thumbnail(
   build: Build,
   display: DisplayMode,
   signal: AbortSignal,
   workspace?: string
) {
   const worker = lightingWorker();
   const world = await loadWorld(build, display, { signal, worker, workspace }).finally(
      worker.dispose
   );
   try {
      signal.throwIfAborted();
      const camera = frameThumbnail(
         world.chunks.positions(),
         world.bounds,
         width / height,
         undefined,
         !!build.world
      );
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
         return encode(rasterPreview(world, camera, width, height));
      }
      await uploadTerrain(renderer, [world], signal);
      renderer.render(world.scene, camera);
      return encode(renderer.domElement);
   } finally {
      world.dispose();
   }
}
