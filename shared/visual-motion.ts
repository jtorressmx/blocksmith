import { Color, MathUtils, Vector3 } from 'three';

import { ease } from './model-animation.ts';
import type { Emitter, Material, Particle, Trail } from './visual-schema.ts';

/** Derive an independent stream for each birth, without stepping past earlier emissions.
 * @param key Stable source, seed, cycle, burst and particle index.
 * @returns A generator without inputs returning unit samples.
 */
export function stream(key: string) {
   let s = 2166136261;
   for (let i = 0; i < key.length; i++) s = Math.imul(s ^ key.charCodeAt(i), 16777619);
   return () => {
      s = (s + 0x6d2b79f5) | 0;
      let n = Math.imul(s ^ (s >>> 15), s | 1);
      n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
      return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
   };
}

/** Draw a uniformly distributed point in the emitter's rest coordinates.
 * @param emitter Shape and dimensions in pixels.
 * @param random Independent unit sampler without inputs.
 * @returns Model-space displacement, excluding a separately sampled part surface.
 */
function offset(emitter: Emitter, random: () => number) {
   const r = emitter.radius ?? 1,
      extent = new Vector3(...(emitter.extent ?? [1, 1, 1]));
   const a = 2 * Math.PI * random(),
      side = new Vector3(Math.cos(a), 0, Math.sin(a));
   switch (emitter.shape) {
      case 'line':
         return extent.multiplyScalar(random());
      case 'box':
      case 'plane':
         return extent.multiply(
            new Vector3(
               random() - 0.5,
               emitter.shape === 'box' ? random() - 0.5 : 0,
               random() - 0.5
            )
         );
      case 'ring':
         return side.multiplyScalar(r);
      case 'disk':
         return side.multiplyScalar(r * Math.sqrt(random()));
      case 'sphere': {
         const y = random() * 2 - 1;
         return side
            .multiplyScalar(Math.sqrt(1 - y * y))
            .setY(y)
            .multiplyScalar(r * Math.cbrt(random()));
      }
      case 'cone': {
         const h = Math.cbrt(random());
         return side.multiplyScalar(r * h * Math.sqrt(random())).setY(h * extent.y);
      }
      default:
         return new Vector3();
   }
}

/** Interpolate one lifespan in the same display color space as the voxel mesh.
 * @param def Particle, material, light or trail parameters.
 * @param age Elapsed milliseconds.
 * @param span Effective lifetime.
 * @param gain Composition multiplier.
 * @param reduced Suppress pulsing for reduced motion.
 * @param base Optional sampled palette color.
 * @returns RGB, opacity, interpolation factor and luminous contribution.
 */
export function evolve(
   def: Particle | Material | Trail,
   age: number,
   span: number,
   gain: number,
   reduced: boolean,
   base?: string
) {
   const t = ease(def.easing ?? 'linear', age / span);
   const color = new Color(base ?? def.color ?? '#ffffff').convertLinearToSRGB();
   if (def.endColor) color.lerp(new Color(def.endColor).convertLinearToSRGB(), t);
   const pulse =
      !reduced && 'pulseHz' in def && def.pulseHz
         ? MathUtils.lerp(
              def.minimum ?? 0.3,
              1,
              0.5 + 0.5 * Math.cos((age * def.pulseHz * Math.PI) / 500)
           )
         : 1;
   const fade = Math.min(
      1,
      def.fadeInMs ? age / def.fadeInMs : 1,
      def.fadeOutMs ? (span - age) / def.fadeOutMs : 1
   );
   const intensity =
      MathUtils.lerp(def.intensity ?? 1, def.endIntensity ?? def.intensity ?? 1, t) * gain * pulse;
   const opacity = MathUtils.clamp(
      MathUtils.lerp(def.opacity ?? 1, def.endOpacity ?? def.opacity ?? 1, t) * fade,
      0,
      1
   );
   return { color, intensity, opacity, t };
}

/** Evaluate a ballistic trajectory analytically, with linear drag and seeded deviations.
 * @param def Particle appearance and motion.
 * @param emitter Shape and spatial distribution.
 * @param age Milliseconds since birth.
 * @param gain Nested intensity.
 * @param random Per-birth unit sampler without inputs.
 * @returns A rest-space particle, or undefined after death.
 */
export function trajectory(
   def: Particle,
   emitter: Emitter,
   age: number,
   gain: number,
   random: () => number
) {
   const life = (def.lifeMs ?? 600) * (1 - random() * (def.variation ?? 0));
   if (age < 0 || age >= life) return;
   const base = def.colors?.[Math.floor(random() * def.colors.length)];
   const { t, ...paint } = evolve(def, age, life, gain, false, base);
   const s = age / 1000,
      k = def.drag ?? 0;
   const v = k > 1e-5 ? -Math.expm1(-k * s) / k : s,
      acc = k > 1e-5 ? (s - v) / k : (s * s) / 2;
   const position = offset(emitter, random);
   const speed = new Vector3(...(def.velocity ?? [0, 0, 0]));
   const gravity = new Vector3(...(def.acceleration ?? [0, 0, 0]));
   gravity.y -= def.gravity ?? 0;
   for (const axis of ['x', 'y', 'z'] as const) {
      speed[axis] += (random() * 2 - 1) * (def.spread ?? 0);
      const phase = random() * Math.PI * 2;
      position[axis] += (def.noise ?? 0) * (Math.sin(phase + s * 7) - Math.sin(phase));
   }
   position.addScaledVector(speed, v).addScaledVector(gravity, acc);
   if (def.attractor)
      position.lerp(new Vector3(...def.attractor), 1 - Math.exp(-(def.attraction ?? 1) * s));
   if (def.orbitHz) position.applyAxisAngle(new Vector3(0, 1, 0), s * def.orbitHz * Math.PI * 2);
   const size = MathUtils.lerp(def.size ?? 1, def.endSize ?? def.size ?? 1, t);
   const shape = def.shape ?? (def.textureIds ? 'sprite' : 'pixel');
   const scale = new Vector3(
      ...(def.scale ?? (shape === 'shard' ? [1, 0.4, 0.55] : [1, 1, 1]))
   ).multiplyScalar(size);
   const rotation = MathUtils.degToRad((def.rotation ?? 0) + (def.spin ?? 0) * s);
   const texture = def.textureIds?.[Math.floor(age / (def.frameMs ?? 100)) % def.textureIds.length];
   return { ...paint, position, shape, scale, rotation, orientation: def.orientation, texture };
}
