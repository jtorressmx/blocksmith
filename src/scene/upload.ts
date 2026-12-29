import { Camera, Mesh, Scene, WebGLRenderTarget, type WebGLRenderer } from 'three';

import { ChunkMesh } from './chunks.ts';
import type { World } from './world.ts';

const batchBytes = 2 * 1024 * 1024;

/** Yield to input without waiting indefinitely for a throttled animation frame.
 * @param signal Lifetime of the incoming view.
 * @returns Completion at the next frame, cancellation, visibility change or timer fallback.
 */
function nextFrame(signal: AbortSignal) {
   return new Promise<void>((resolve) => {
      const frame = requestAnimationFrame(resume);
      const fallback = window.setTimeout(resume, 32);
      signal.addEventListener('abort', resume, { once: true });
      document.addEventListener('visibilitychange', resume, { once: true });

      /** Release the competing wakeups once a single one has fired. No inputs.
       * @returns Nothing.
       */
      function resume() {
         cancelAnimationFrame(frame);
         window.clearTimeout(fallback);
         signal.removeEventListener('abort', resume);
         document.removeEventListener('visibilitychange', resume);
         resolve();
      }
   });
}

/** Upload large sets of new vertex buffers in short offscreen passes before a view swap.
 * @param renderer Active WebGL context, shared with normal animation frames.
 * @param worlds Prepared foreground and optional exterior.
 * @param signal Cancels outstanding work for a superseded view.
 * @returns Completion once the new meshes can be drawn without a single bulk upload.
 */
export async function uploadTerrain(renderer: WebGLRenderer, worlds: World[], signal: AbortSignal) {
   /** Stop scheduling buffers after cancellation or graphics memory loss. No inputs.
    * @returns Nothing. Throws if the prepared scene can no longer be displayed.
    */
   function checkContext() {
      signal.throwIfAborted();
      if (renderer.getContext().isContextLost())
         throw new Error(
            'Se perdió la conexión con la tarjeta gráfica. Vuelve a abrir el proyecto.'
         );
   }

   checkContext();
   const pending: ChunkMesh[] = [];
   let bytes = 0;
   for (const world of worlds) {
      for (const mesh of world.chunks.root.children) {
         if (!(mesh instanceof ChunkMesh) || mesh.shared) continue;
         pending.push(mesh);
         bytes += mesh.positions.byteLength;
      }
   }
   if (bytes < batchBytes) return;

   const scene = new Scene();
   const camera = new Camera();
   const target = new WebGLRenderTarget(1, 1);
   const ranges: { mesh: ChunkMesh; start: number; count: number }[] = [];

   /** Bind a bounded set of buffers with no visible triangles. No inputs.
    * @returns Nothing. Restores the active target and draw ranges before yielding.
    */
   function flush() {
      const previous = renderer.getRenderTarget();
      try {
         for (const { mesh } of ranges) mesh.geometry.setDrawRange(0, 0);
         renderer.setRenderTarget(target);
         renderer.render(scene, camera);
      } finally {
         renderer.setRenderTarget(previous);
         for (const { mesh, start, count } of ranges) mesh.geometry.setDrawRange(start, count);
         ranges.length = 0;
         scene.clear();
      }
   }

   try {
      let size = 0;
      for (const mesh of pending) {
         const proxy = new Mesh(mesh.geometry, mesh.material);
         proxy.frustumCulled = false;
         ranges.push({ mesh, ...mesh.geometry.drawRange });
         scene.add(proxy);
         size += mesh.positions.byteLength;
         if (size < batchBytes) continue;
         flush();
         size = 0;
         if (!document.hidden) await nextFrame(signal);
         checkContext();
      }
      if (scene.children.length) {
         flush();
         checkContext();
      }
   } finally {
      target.dispose();
   }
}
