/**
 * Coalesce cursor samples and redraws, bounding elapsed time after suspension.
 * @param paint Receives elapsed seconds and whether a scene change requires a draw.
 * Returns true while navigation needs another frame.
 * @returns A cancellable scheduler with separate redraw and inspection requests.
 */
export function frameScheduler(paint: (seconds: number, dirty: boolean) => boolean) {
   let requested = 0;
   let previous = 0;
   let disposed = false;
   let dirty = false;

   /**
    * Consume pending changes and optionally schedule further motion.
    * @param now Animation timestamp in milliseconds.
    * @returns Nothing.
    */
   function run(now: number) {
      requested = 0;
      const seconds = previous ? Math.min(0.05, (now - previous) / 1000) : 1 / 60;
      previous = now;
      const changed = dirty;
      dirty = false;
      if (paint(seconds, changed)) request();
      if (!requested) previous = 0;
   }

   /**
    * Schedule a cursor check without forcing a draw. Takes no inputs.
    * @returns Nothing.
    */
   function inspect() {
      if (!disposed && !requested) requested = requestAnimationFrame(run);
   }

   /** Mark the scene dirty even when an inspection is pending. Takes no inputs.
    * @returns Nothing.
    */
   function request() {
      dirty = true;
      inspect();
   }

   /**
    * Stop pending and future work. Takes no inputs.
    * @returns Nothing.
    */
   function dispose() {
      disposed = true;
      if (requested) cancelAnimationFrame(requested);
   }

   return { request, inspect, dispose };
}
