/**
 * Coalesce redraws, bounding elapsed time when a tab resumes after suspension.
 * @param paint Called with elapsed seconds and returns true while motion continues.
 * @returns A cancellable scheduler that sleeps when the scene is idle.
 */
export function frameScheduler(paint: (seconds: number) => boolean) {
   let requested = 0;
   let previous = 0;
   let disposed = false;

   /**
    * Render a pending update and optionally schedule further motion.
    * @param now Animation timestamp in milliseconds.
    * @returns Nothing.
    */
   function run(now: number) {
      requested = 0;
      const seconds = previous ? Math.min(0.05, (now - previous) / 1000) : 1 / 60;
      previous = now;
      if (paint(seconds)) request();
      if (!requested) previous = 0;
   }

   /**
    * Request a single update. Takes no inputs.
    * @returns Nothing.
    */
   function request() {
      if (!disposed && !requested) requested = requestAnimationFrame(run);
   }

   /**
    * Stop pending and future work. Takes no inputs.
    * @returns Nothing.
    */
   function dispose() {
      disposed = true;
      if (requested) cancelAnimationFrame(requested);
   }

   return { request, dispose };
}
