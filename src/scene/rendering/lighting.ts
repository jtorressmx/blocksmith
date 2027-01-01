import type { Buried } from '../../../shared/overworld.ts';
import type { Build } from '../../../shared/types.ts';
import type { Shape } from './palette.ts';
import type { Block } from '../space.ts';

export type LightRequest = {
   buried?: Buried;
   cells: Int32Array;
   shapes: Shape[];
   figures: Block[];
   cut: number;
};
export type Lighting = Uint8Array[][];

/** Load a single lighting worker per viewer through the packaged asset handler.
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

   /** Start lighting from the same ordered cells before the viewer has built its own index.
    * @param build Immutable project or selection with tight dimensions.
    * @param shapes Palette with all local variants and posed figures.
    * @param figures Fractional figure positions and their shape indices.
    * @param cut Inclusive cutoff or Infinity for the whole project.
    * @param signal Cancels this job when the viewer requests a newer model.
    * @param buried Packed interior terrain for occlusion and cut faces.
    * @returns Samples in region order, or undefined on cancellation or local fallback.
    */
   async function bake(
      build: Pick<Build, 'blocks' | 'size'>,
      shapes: Shape[],
      figures: Block[],
      cut: number,
      signal: AbortSignal,
      buried?: Buried
   ): Promise<Lighting | undefined> {
      const {
         blocks,
         size: [width, height, depth],
      } = build;
      if (
         signal.aborted ||
         !blocks.length ||
         (blocks.length < 4096 && width * height * depth < 131072)
      )
         return;
      if (pending) dispose();
      try {
         const cells = new Int32Array(blocks.length * 4);
         let offset = 0;
         for (const [x, y, z, id] of blocks) {
            cells[offset++] = x;
            cells[offset++] = y;
            cells[offset++] = z;
            cells[offset++] = id;
         }
         const request: LightRequest = { cells, shapes, figures, cut, buried };
         const task = (worker ??= new Worker(new URL('./lightingWorker.ts', import.meta.url), {
            type: 'module',
         }));
         return await new Promise<Lighting | undefined>((resolve) => {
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
      } catch {
         dispose();
      }
   }

   return { bake, dispose };
}

export type LightingWorker = ReturnType<typeof lightingWorker>;
