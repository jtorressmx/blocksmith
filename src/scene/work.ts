/** Finish a geometry operation synchronously for tools, workers and small previews.
 * @param task Geometry steps with safe interruption points.
 * @returns The completed operation's result.
 */
export function complete<T>(task: Generator<void, T>) {
   let step = task.next();
   while (!step.done) step = task.next();
   return step.value;
}

/** Resume at normal priority so repeated slices cannot outrank queued animation frames.
 * @param task Geometry steps that do not mutate the displayed model.
 * @param signal Cancels a stale view at the next interruption point.
 * @returns The complete result, never a partially constructed view.
 */
export async function schedule<T>(task: Generator<void, T>, signal: AbortSignal) {
   let start = performance.now();
   while (true) {
      if (signal.aborted) task.throw(signal.reason);
      const step = task.next();
      if (step.done) return step.value;
      if (performance.now() - start < 5) continue;
      if (typeof globalThis.scheduler?.postTask === 'function')
         await scheduler.postTask(() => undefined);
      else await new Promise<void>((resume) => setTimeout(resume, 0));
      start = performance.now();
   }
}
