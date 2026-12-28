import { MathUtils } from 'three';

/** Animate eye height independently of collision geometry. No inputs.
 * @returns A resettable stride clock and vertically damped camera.
 */
export function gait() {
   let height = 0;
   let speed = 0;
   let phase = 0;
   let amplitude = 0;

   /** Clear all momentum when entering the scene.
    * @param eye Initial standing eye height in blocks above the feet.
    * @returns Nothing.
    */
   function reset(eye: number) {
      height = eye;
      speed = amplitude = 0;
      phase = 0.5;
   }

   /** Integrate a critically damped spring and advance steps only on real ground travel.
    * @param frame Resolved motion for the current frame.
    * @param frame.seconds Elapsed seconds.
    * @param frame.eye Target eye height above the feet.
    * @param frame.rise Height climbed automatically, excluding jumps.
    * @param frame.distance Horizontal distance after collisions.
    * @param frame.grounded Whether the player has support after movement.
    * @param frame.takeoff Whether a grounded jump started.
    * @param frame.impact Downward speed on landing, zero otherwise.
    * @param frame.low Whether the body is crouched.
    * @param frame.reduced Whether to omit decorative camera motion.
    * @returns Eye height, footfall strength and whether more frames are needed.
    */
   function update(frame: {
      seconds: number;
      eye: number;
      rise: number;
      distance: number;
      grounded: boolean;
      takeoff: boolean;
      impact: number;
      low: boolean;
      reduced: boolean;
   }) {
      const { seconds, eye, rise, distance, grounded, takeoff, impact, low, reduced } = frame;
      const moving = grounded && !takeoff && distance > 0;
      const running = moving && distance > seconds * 5;
      const before = phase;
      if (takeoff || impact > 0) {
         speed -= takeoff ? 3.6 : Math.min(8, impact * 0.85);
         if (!takeoff) phase = 0;
      } else if (moving) {
         phase = (phase + distance / (low ? 0.95 : running ? 1.95 : 1.55)) % 1;
      }

      let footfall = 0;
      if (impact > 0) footfall = Math.min(1.4, 0.65 + impact / 14);
      else if (moving && phase < before) footfall = low ? 0.25 : running ? 1 : 0.75;
      if (reduced) {
         height = eye;
         speed = amplitude = 0;
         return { height, footfall, active: false };
      }
      const frequency = 23;
      const decay = Math.exp(-frequency * seconds);
      const offset = height - rise - eye;
      const travel = (speed + frequency * offset) * seconds;
      height = eye + (offset + travel) * decay;
      speed = (speed - frequency * travel) * decay;
      if (Math.abs(height - eye) < 0.0005 && Math.abs(speed) < 0.01) {
         height = eye;
         speed = 0;
      }
      const strength = low ? 0.01 : running ? 0.044 : 0.027;
      amplitude = MathUtils.damp(amplitude, moving ? strength : 0, 18, seconds);
      if (amplitude < 0.0005) amplitude = 0;
      return {
         height: height - amplitude * Math.cos(2 * Math.PI * phase),
         footfall,
         active: height !== eye || speed !== 0 || amplitude !== 0,
      };
   }

   return { reset, update };
}
