import { DataTexture, LinearFilter, MathUtils } from 'three';

import { type Climate, dayMinutes } from '../environment/climate.ts';
import { defaultBrightness } from '../display.ts';

const brightness = Array.from({ length: 16 }, (_, level) => level / (60 - 3 * level));

/** Follow the Overworld's curved solar path and weather attenuation.
 * @param minute Fractional minutes since midnight.
 * @param weather Active climate preset.
 * @param intensity Precipitation strength from zero to one.
 * @returns Daylight strength, including the moonlit minimum.
 */
export function daylight(minute: number, weather: Climate['weather'], intensity: number) {
   const phase = (minute / dayMinutes + 0.5) % 1;
   const angle = ((2 * phase + 0.5 - 0.5 * Math.cos(Math.PI * phase)) * 2 * Math.PI) / 3;
   const sun = MathUtils.clamp(2 * Math.cos(angle) + 0.2, 0, 1);
   const rain = weather === 'clear' ? 1 : 1 - ((0.5 + 0.5 * intensity) * 5) / 16;
   return 0.2 + 0.8 * sun * rain * (weather === 'thunder' ? rain : 1);
}

/** Convert a light channel to display brightness with Java's shadow floor and gamma curve.
 * @param value Combined sky and block contribution.
 * @param gamma Brightness preference from zero to one.
 * @returns An eight-bit color multiplier.
 */
function channel(value: number, gamma: number) {
   const base = Math.min(1, 0.96 * value + 0.03);
   const bright = 1 - (1 - base) ** 4;
   return Math.round(255 * (0.96 * MathUtils.lerp(base, bright, gamma) + 0.03));
}

/** Create a shared 16 by 16 table for daylight and gently varying block light. No inputs.
 * @returns A daylight-initialized GPU texture, its display-space bytes and an update function.
 */
export function lightmap() {
   const pixels = new Uint8Array(16 * 16 * 4);
   const texture = new DataTexture(pixels, 16, 16);
   texture.magFilter = texture.minFilter = LinearFilter;
   let previousSun = -1;
   let previousGamma = -1;
   let flicker = 0;
   let elapsed = 0;

   /** Recolor light levels, advancing block light at most once per game tick.
    * @param sun Current daylight strength.
    * @param gamma Brightness preference, defaulting to the same level as the gallery.
    * @param seconds Real playback time in seconds, or zero for a steady lightmap.
    * @returns Whether a new texture upload requires redrawing a cached view.
    */
   function update(sun: number, gamma = defaultBrightness, seconds = 0) {
      const previousFlicker = flicker;
      if (!seconds) {
         elapsed = 0;
         flicker = 0;
      } else {
         elapsed += Math.min(seconds, 0.25);
         while (elapsed >= 0.05) {
            elapsed -= 0.05;
            const noise = (Math.random() - Math.random()) * Math.random() * Math.random();
            flicker = 0.9 * (flicker + noise * 0.1);
         }
      }
      if (previousSun === sun && previousGamma === gamma && previousFlicker === flicker)
         return false;
      previousSun = sun;
      previousGamma = gamma;
      const tint = 0.35 + 0.65 * sun;
      let index = 0;
      for (const sky of brightness) {
         const ambient = sky * (0.95 * sun + 0.05);
         for (const block of brightness) {
            const warm = (1.5 + flicker) * block;
            pixels[index++] = channel(ambient * tint + warm, gamma);
            pixels[index++] = channel(ambient * tint + warm * (0.64 + 0.36 * warm), gamma);
            pixels[index++] = channel(ambient + warm * (0.4 + 0.6 * warm * warm), gamma);
            pixels[index++] = 255;
         }
      }
      texture.needsUpdate = true;
      return true;
   }

   update(1);
   return { texture, pixels, update };
}
