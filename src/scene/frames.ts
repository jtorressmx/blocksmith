/**
 * Coalesce redraws and cursor checks and start a fresh clock after a pause.
 * @param paint Receives bounded simulation seconds, active elapsed seconds, a redraw flag
 * and a cursor check flag. Returns true while navigation or climate needs another frame.
 * @param onFailure Called without arguments when drawing fails and scheduling stops.
 * @returns A pausable scheduler that sleeps when the scene is idle.
 */
export function frameScheduler(
   paint: (seconds: number, elapsed: number, dirty: boolean, inspect: boolean) => boolean,
   onFailure: () => void
) {
   let requested = 0;
   let previous = 0;
   let disposed = false;
   let dirty = false;
   let pointer = false;

   /**
    * Consume pending changes and stop a broken renderer before requesting recovery.
    * @param now Animation timestamp in milliseconds.
    * @returns Nothing.
    */
   function run(now: number) {
      requested = 0;
      const elapsed = previous ? (now - previous) / 1000 : 0;
      const seconds = previous ? Math.min(0.05, elapsed) : 1 / 60;
      previous = now;
      const changed = dirty;
      const check = pointer;
      dirty = pointer = false;
      try {
         if (paint(seconds, elapsed, changed, check)) request();
      } catch {
         dispose();
         onFailure();
         return;
      }
      if (!requested) previous = 0;
   }

   /**
    * Schedule a single callback for the pending requests. Takes no inputs.
    * @returns Nothing.
    */
   function schedule() {
      if (!disposed && !requested) requested = requestAnimationFrame(run);
   }

   /** Check the cursor without forcing a draw. Takes no inputs.
    * @returns Nothing.
    */
   function inspect() {
      pointer = true;
      schedule();
   }

   /** Mark the scene dirty even when an inspection is pending. Takes no inputs.
    * @returns Nothing.
    */
   function request() {
      dirty = true;
      schedule();
   }

   /** Discard the pending frame and time spent out of view. Takes no inputs.
    * @returns Nothing.
    */
   function pause() {
      if (requested) cancelAnimationFrame(requested);
      requested = previous = 0;
      dirty = pointer = false;
   }

   /**
    * Stop pending and future work. Takes no inputs.
    * @returns Nothing.
    */
   function dispose() {
      disposed = true;
      pause();
   }

   return { request, inspect, pause, dispose };
}
