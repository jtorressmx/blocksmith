/**
 * Coalesce redraws and start a fresh clock after a pause.
 * @param paint Receives bounded simulation seconds and real elapsed seconds, returning true for another frame.
 * @returns A pausable scheduler that sleeps when the scene is idle.
 */
export function frameScheduler(paint: (seconds: number, elapsed: number) => boolean) {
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
      const elapsed = previous ? (now - previous) / 1000 : 0;
      const seconds = previous ? Math.min(0.05, elapsed) : 1 / 60;
      previous = now;
      if (paint(seconds, elapsed)) request();
      if (!requested) previous = 0;
   }

   /**
    * Request a single update. Takes no inputs.
    * @returns Nothing.
    */
   function request() {
      if (!disposed && !requested) requested = requestAnimationFrame(run);
   }

   /** Discard the pending frame and time spent out of view. Takes no inputs.
    * @returns Nothing.
    */
   function pause() {
      if (requested) cancelAnimationFrame(requested);
      requested = previous = 0;
   }

   /**
    * Stop pending and future work. Takes no inputs.
    * @returns Nothing.
    */
   function dispose() {
      disposed = true;
      pause();
   }

   return { request, pause, dispose };
}
