import type { Shape } from './palette.ts';
import type { Block, Space } from './space.ts';

export type LightRequest = {
   cells: Int32Array;
   shapes: Shape[];
   figures: Block[];
   cut: number;
};
export type Lighting = Uint8Array[][];

/** Keep one lighting worker per viewer, with synchronous sampling as a compatibility path.
 * No inputs.
 * @returns A cancellable lighting pass and a no-argument disposer.
 */
export function lightingWorker() {
   let worker: Worker | undefined;
   let pending: ((result?: Lighting) => void) | undefined;

   /** Release the worker and any intermediate light volumes. No inputs.
    * @returns Nothing.
    */
   function dispose() {
      worker?.terminate();
      worker = undefined;
      pending?.();
   }

   /** Transfer a compact copy of the occupied cells, leaving the active scene interactive.
    * @param space Newly indexed, immutable occupancy.
    * @param shapes Palette with all local variants and posed figures.
    * @param figures Fractional figure positions and their shape indices.
    * @param cut Inclusive cutoff or Infinity for the whole project.
    * @param signal Cancels this job when the viewer requests a newer model.
    * @returns Lighting in region and material order, or undefined to sample locally.
    */
   async function bake(
      space: Space,
      shapes: Shape[],
      figures: Block[],
      cut: number,
      signal: AbortSignal
   ): Promise<Lighting | undefined> {
      signal.throwIfAborted();
      const count = space.regions.reduce((total, region) => total + region.cells.length, 0);
      if (!count || (count < 4096 && space.lighting.size(cut) < 131072)) return;
      const cells = new Int32Array(count * 4);
      let offset = 0;
      for (const region of space.regions) {
         for (const [x, y, z, id] of region.cells) {
            cells[offset++] = x;
            cells[offset++] = y;
            cells[offset++] = z;
            cells[offset++] = id;
         }
      }
      const request: LightRequest = { cells, shapes, figures, cut };
      if (pending) dispose();
      try {
         const task = (worker ??= new Worker(new URL('./lighting.worker.ts', import.meta.url), {
            type: 'module',
         }));
         const result = await new Promise<Lighting | undefined>((resolve) => {
            pending = (result) => {
               pending = undefined;
               task.onmessage = task.onerror = task.onmessageerror = null;
               signal.removeEventListener('abort', dispose);
               resolve(result);
            };
            signal.addEventListener('abort', dispose, { once: true });
            task.onmessage = (event: MessageEvent<Lighting>) => pending?.(event.data);
            task.onerror = task.onmessageerror = dispose;
            task.postMessage(request, [cells.buffer]);
         });
         signal.throwIfAborted();
         return result;
      } catch {
         signal.throwIfAborted();
         dispose();
      }
   }

   return { bake, dispose };
}

export type LightingWorker = ReturnType<typeof lightingWorker>;
