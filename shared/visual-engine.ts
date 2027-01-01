import { Matrix4, Vector3 } from 'three';

import { crossfade, type Fade, type Program } from './model-animation.ts';
import { type Appearance, inScope } from './model-family.ts';
import type { Structure } from './model-parts.ts';
import { bindRig } from './model-pose.ts';
import { cueSources, sourceCrossings } from './model-time.ts';
import type { Point } from './types.ts';
import { evolve, stream, trajectory } from './visual-motion.ts';
import type {
   Effect,
   Material,
   Particle,
   VisualLink,
   VisualOrigin,
   Visuals,
} from './visual-schema.ts';

export type VisualSegment = { start: number; program: Program; fade?: Fade };
export type VisualOptions = {
   seed?: number;
   repeat?: boolean;
   eventId?: string;
   effectIds?: string[];
   isolate?: { kind: 'emitter' | 'material' | 'trail' | 'light'; id: string };
   reduced?: boolean;
   stateTime?: number;
   disabled?: boolean;
   limit?: number;
};
export type Mote = {
   position: Vector3;
   scale: Vector3;
   rotation: number;
   shape: NonNullable<Particle['shape']> | 'glow';
   color: ReturnType<typeof evolve>['color'];
   opacity: number;
   intensity: number;
   texture?: string;
   orientation?: Particle['orientation'];
   end?: Vector3;
};
type Activation = {
   effect: Effect;
   start: number;
   link?: VisualLink;
   until: number;
   origin?: VisualOrigin;
   gain: number;
   key: string;
};
type Glow = ReturnType<typeof evolve> & { position: Vector3; radius: number };
type Field = ReturnType<typeof evolve> & { material: Material; age: number };
type Surface = (partId: string, index: number) => Vector3 | undefined;

/** Resolve finite trigger history, independent of the current render rate or seek direction.
 * @param library Validated definitions.
 * @param selection Effective appearance.
 * @param segments Timeline, including interrupted transitions.
 * @param now Absolute time in milliseconds.
 * @param options Audition overrides.
 * @param warnings Frame diagnostics.
 * @returns Bounded active instances before expansion.
 */
function occurrences(
   library: Visuals,
   selection: Appearance,
   segments: VisualSegment[],
   now: number,
   options: VisualOptions,
   warnings: Set<string>
) {
   const result: Activation[] = [];
   const v = selection.variantId ?? 'base',
      s = selection.stateId;
   const enabled = library.effects?.filter((e) => inScope(e, v, s)) ?? [];
   const links = (library.links ?? []).filter(
      (l) => inScope(l, v, s) && enabled.some((e) => e.id === l.effectId)
   );
   /** Schedule the current instance and only cycles whose particles may still be alive.
    * @param effect Source definition.
    * @param at Activation clock.
    * @param until Next interruption or infinity.
    * @param link Optional binding.
    * @returns Nothing.
    */
   function add(effect: Effect, at: number, until: number, link?: VisualLink) {
      if (at > now || at >= until) return;
      if (
         effect.mode === 'loop' &&
         link &&
         'animationId' in link.trigger &&
         result.some((r) => r.link === link && r.until === until)
      )
         return;
      let gain = 1;
      if (now >= until) {
         if (!link?.transition || link.transition === 'stop') return;
         if (link.transition === 'fade') gain = Math.max(0, 1 - (now - until) / 250);
         if (!gain) return;
      }
      const duration = effect.durationMs;
      const last =
         effect.mode === 'loop' ? Math.floor((Math.min(now, until - 0.000001) - at) / duration) : 0;
      for (let i = last; i >= 0; i--) {
         const start = at + i * duration;
         if (now - start >= duration + 5000) break;
         if (result.length >= 128) {
            warnings.add('Límite de 128 activaciones.');
            break;
         }
         result.push({
            effect,
            start,
            until,
            link,
            gain,
            origin: link?.origin,
            key: (link?.id ?? effect.id) + ':' + at + ':' + i,
         });
      }
   }
   if (options.effectIds) {
      for (const e of enabled) if (options.effectIds.includes(e.id)) add(e, 0, Infinity);
      return result;
   }
   for (const l of links) {
      const t = l.trigger,
         e = enabled.find((e) => e.id === l.effectId);
      if (!e) continue;
      if ('stateId' in t && t.stateId === s) add(e, now - (options.stateTime ?? now), Infinity, l);
      if ('eventId' in t && t.eventId === options.eventId)
         add(e, 0, segments[1]?.start ?? Infinity, l);
   }
   for (let i = segments.length - 1; i >= 0; i--) {
      const { program, start } = segments[i],
         until = segments[i + 1]?.start ?? Infinity;
      if (start > now || now - until > 35_000) continue;
      for (const source of cueSources(program, options.repeat)) {
         const clip = source.clip;
         const bindings = new Map<string, VisualLink[]>();
         const markers = new Map<string, { timeMs: number; id: string; name: string }>();
         for (const l of links) {
            const t = l.trigger;
            if (!('animationId' in t) || t.animationId !== clip.id) continue;
            const marker =
               'markerId' in t ? clip.markers?.find((m) => m.id === t.markerId) : undefined;
            if ('markerId' in t && !marker) continue;
            const timeMs =
               marker?.timeMs ??
               ('timeMs' in t ? t.timeMs : 'phase' in t && t.phase === 'end' ? clip.durationMs : 0);
            const id = marker?.id ?? '@' + timeMs;
            markers.set(id, { timeMs, id, name: id });
            const group = bindings.get(id) ?? [];
            group.push(l);
            bindings.set(id, group);
         }
         if (!markers.size) continue;
         const limit = 128;
         const sustained = [...bindings.values()].some((group) =>
            group.some((l) => enabled.some((e) => e.id === l.effectId && e.mode === 'loop'))
         );
         const crossed = sourceCrossings(
            { ...source, clip: { ...clip, markers: [...markers.values()] } },
            Math.min(now + 0.000001, until - 0.000001) - start,
            sustained ? 0 : Math.max(0, now - start - 35000),
            limit
         );
         if (crossed.truncated) warnings.add('Se ha limitado el historial de activaciones.');
         for (const hit of crossed.hits) {
            if (hit.at === 0 && hit.marker.timeMs !== 0) continue;
            for (const l of bindings.get(hit.marker.id) ?? []) {
               const effect = enabled.find((e) => e.id === l.effectId);
               if (effect) add(effect, start + hit.at, until, l);
            }
         }
      }
   }
   return result;
}

/** Bind the analytic visual evaluator once per resolved model and rig.
 * @param library Validated visual definitions.
 * @param size Unscaled model dimensions.
 * @param structure Effective hierarchy, possibly absent.
 * @param selection Variant and state IDs.
 * @param surface Lookup receiving a part ID and unit sample, returning a rest surface point.
 * @returns A stateless time sampler sharing only rig scratch storage.
 */
export function visualEngine(
   library: Visuals,
   size: Point,
   structure: Structure | undefined,
   selection: Appearance,
   surface: Surface
) {
   const rig = structure && bindRig(structure);
   const center = new Vector3(...size).multiplyScalar(0.5);
   const identity = new Matrix4();
   const variant = selection.variantId ?? 'base';
   /** Reconstruct only the visible birth and trail history.
    * @param now Global time in milliseconds.
    * @param segments Ordered program changes.
    * @param options Temporary inspection controls.
    * @returns Model-space render data and auditable resource usage.
    */
   return function sample(
      now: number,
      segments: VisualSegment[] = [],
      options: VisualOptions = {}
   ) {
      const seed = options.seed ?? 1;
      const motes: Mote[] = [],
         fields: Field[] = [],
         lights: Glow[] = [];
      const warnings = new Set<string>();
      const origins: {
         id: string;
         position: Point;
         origin?: VisualOrigin;
         atMs: number;
         durationMs: number;
         effectId: string;
         seed: number;
      }[] = [];
      let generated = 0,
         discarded = 0,
         emitters = 0,
         samples = 0,
         nodes = 0,
         bursts = 0;
      const limit = Math.min(options.limit ?? 1024, 1024);
      let last = NaN;
      let matrices: ReturnType<NonNullable<typeof rig>> | undefined;
      /** Evaluate a binding in rest units without retaining mutable rig matrices.
       * @param origin Local attachment or implicit center.
       * @param at Historical or current time.
       * @param offset Additional rest displacement.
       * @param point Optional surface override.
       * @returns Point transformed through the active hierarchy.
       */
      function locate(
         origin: VisualOrigin | undefined,
         at: number,
         offset = new Vector3(),
         point?: Vector3
      ) {
         const part = structure?.parts.find((p) =>
            origin?.partId
               ? p.id === origin.partId
               : origin?.anchorId && p.anchors?.some((a) => a.id === origin.anchorId)
         );
         if (part && rig && structure && last !== at) {
            const segment = segments.findLast((s) => s.start <= at);
            matrices = rig(
               segment
                  ? crossfade(
                       structure,
                       segment.program,
                       at - segment.start,
                       options.repeat,
                       segment.fade
                    )
                  : [],
               false
            );
            last = at;
         }
         const frame = part && matrices?.get(part.id);
         const local =
            origin?.position ??
            part?.anchors?.find((a) => a.id === origin?.anchorId)?.position ??
            part?.pivot;
         const position =
            point ??
            (local
               ? new Vector3(...local)
               : frame
                 ? new Vector3().setFromMatrixPosition(frame.bind)
                 : center.clone());
         if (origin?.offset) position.add(new Vector3(...origin.offset));
         return position.add(offset).applyMatrix4(frame?.matrix ?? identity);
      }
      /** Expand one bounded composition including independently timed children.
       * @param instance Active definition, binding, time and accumulated strength.
       * @param span Parent duration cap.
       * @returns Nothing.
       */
      function expand(instance: Activation, span: number) {
         const { effect, start, gain, key } = instance;
         for (const [index, component] of effect.components.entries()) {
            if (++nodes > 512) {
               warnings.add('Presupuesto de composición alcanzado.');
               return;
            }
            const { kind, id } = component;
            const birth = start + (component.delayMs ?? 0),
               age = now - birth;
            const duration = Math.min(span - (birth - start), component.durationMs ?? span);
            if (instance.link?.transition === 'fade' && birth >= instance.until) continue;
            if (age < 0 || duration <= 0 || age >= duration + 5000) continue;
            const binding = instance.origin ?? component.origin;
            const factor = Math.min(options.reduced ? 1 : 8, gain * (component.intensity ?? 1));
            const path = key + ':' + index + ':' + (effect.seed ?? seed);
            if (kind === 'effect') {
               const child = library.effects?.find((e) => e.id === id);
               if (!child) continue;
               const lastCycle =
                  child.mode === 'loop'
                     ? Math.floor(Math.min(age, duration - 0.000001) / child.durationMs)
                     : 0;
               for (let i = lastCycle; i >= 0 && nodes <= 512; i--) {
                  const offset = i * child.durationMs;
                  if (age - offset >= child.durationMs + 5000) break;
                  expand(
                     {
                        ...instance,
                        effect: child,
                        start: birth + offset,
                        gain: factor,
                        key: path + ':' + i,
                        origin: binding,
                     },
                     Math.min(duration - offset, child.durationMs)
                  );
               }
               continue;
            }
            if (options.isolate && (options.isolate.kind !== kind || options.isolate.id !== id))
               continue;
            const def =
               kind === 'emitter'
                  ? library.emitters?.find((e) => e.id === id)
                  : kind === 'light'
                    ? library.lights?.find((e) => e.id === id)
                    : kind === 'trail'
                      ? library.trails?.find((e) => e.id === id)
                      : library.materials?.find((e) => e.id === id);
            if (!def) continue;
            const origin = binding ?? ('origin' in def ? def.origin : undefined);
            if (!('particleId' in def) && age >= duration) continue;
            const position = locate(origin, now);
            if ('particleId' in def) {
               const p = library.particles?.find((p) => p.id === def.particleId);
               const elapsed = age - (def.delayMs ?? 0);
               const window = Math.min(
                  duration - (def.delayMs ?? 0),
                  def.durationMs ?? duration,
                  instance.link?.transition === 'fade'
                     ? instance.until - birth - (def.delayMs ?? 0)
                     : Infinity
               );
               if (
                  !p ||
                  window <= 0 ||
                  elapsed < 0 ||
                  elapsed >= window + (p.lifeMs ?? 600) ||
                  (!def.rate && elapsed >= (p.lifeMs ?? 600))
               )
                  continue;
               if (emitters >= 24) {
                  warnings.add('Límite de emisores.');
                  discarded++;
                  continue;
               }
               emitters++;
               const period = def.rate ? 1000 / def.rate : Infinity;
               const end = def.rate ? Math.floor(Math.min(elapsed, window - 0.000001) / period) : 0;
               for (let burst = end; burst >= 0; burst--) {
                  const life = elapsed - (burst ? burst * period : 0);
                  if (life >= (p.lifeMs ?? 600)) break;
                  if (++bursts > 1024 || generated >= 2048) {
                     warnings.add('Presupuesto de emisión alcanzado.');
                     break;
                  }
                  for (let j = 0; j < (def.count ?? 1) && generated < 2048; j++) {
                     generated++;
                     if (motes.length >= limit || (options.reduced && (j > 1 || burst % 3 !== 0))) {
                        discarded++;
                        continue;
                     }
                     const random = stream(seed + ':' + path + ':' + burst + ':' + j);
                     const mote = trajectory(p, def, life, factor, random);
                     if (!mote) continue;
                     const owner =
                        origin?.partId ??
                        structure?.parts.find((part) =>
                           part.anchors?.some((a) => a.id === origin?.anchorId)
                        )?.id;
                     const point =
                        def.shape === 'surface' && owner ? surface(owner, random()) : undefined;
                     mote.position = locate(
                        origin,
                        def.space === 'local' ? now : now - life,
                        mote.position,
                        point
                     );
                     motes.push(mote);
                  }
               }
            } else if ('regions' in def) {
               if (fields.length >= 24) {
                  warnings.add('Límite de materiales.');
                  continue;
               }
               if (inScope(def, variant, selection.stateId))
                  fields.push({
                     ...evolve(def, age, duration, factor, !!options.reduced),
                     material: def,
                     age,
                  });
            } else if (kind === 'trail') {
               const trail = library.trails?.find((t) => t.id === id);
               if (!trail || options.reduced) continue;
               const history = trail.historyMs ?? 400,
                  n = trail.samples ?? 20;
               const segment = segments.findLast((s) => s.start <= now);
               let since = Math.max(birth, segment?.start ?? 0);
               if (
                  segment &&
                  (options.repeat ?? segment.program.clip.mode === 'loop') &&
                  segment.program.clip.mode !== 'pingPong'
               ) {
                  const d = segment.program.clip.durationMs;
                  since = Math.max(since, now - ((now - segment.start) % d));
               }
               let previous = position,
                  length = 0;
               for (let i = 1; i <= n; i++) {
                  if (++samples > 256) {
                     warnings.add('Límite de muestras de estela.');
                     break;
                  }
                  const old = Math.max(since, now - (history * i) / n),
                     point = locate(origin, old);
                  const width = (trail.width ?? 0.8) * (1 - (0.85 * i) / n);
                  length += previous.distanceTo(point);
                  if (length > (trail.length ?? Infinity)) break;
                  const tint = evolve(trail, now - old, history, factor, false);
                  if (motes.length < limit && point.distanceToSquared(previous) > 1e-9)
                     motes.push({
                        ...tint,
                        opacity: tint.opacity * (1 - (now - old) / history),
                        position: point,
                        end: trail.mode === 'pixels' ? undefined : previous,
                        shape: 'square',
                        scale: new Vector3(width, width, width),
                        rotation: 0,
                     });
                  previous = point;
                  if (old === since) break;
               }
            } else {
               const light = library.lights?.find((l) => l.id === id);
               if (!light) continue;
               const paint = evolve(light, age, duration, factor, !!options.reduced);
               const wave = light.waveMs ? Math.min(1, age / light.waveMs) : 1;
               const radius = (light.glow ?? (light.lightRadius ? 0 : 2)) * wave;
               if (radius && motes.length < limit)
                  motes.push({
                     ...paint,
                     position,
                     scale: new Vector3().setScalar(radius * 2),
                     rotation: 0,
                     shape: 'glow',
                  });
               if (light.lightRadius && wave) {
                  if (lights.length < 6)
                     lights.push({ ...paint, position, radius: light.lightRadius * wave });
                  else warnings.add('Límite de luces.');
               }
            }
            if (origins.length < 64)
               origins.push({
                  id,
                  effectId: effect.id,
                  origin,
                  position: position.toArray(),
                  atMs: birth + ('particleId' in def ? (def.delayMs ?? 0) : 0),
                  durationMs: duration,
                  seed: effect.seed ?? seed,
               });
            else warnings.add('Se limitaron los orígenes informados.');
         }
      }
      if (!options.disabled) {
         for (const instance of occurrences(library, selection, segments, now, options, warnings))
            expand(instance, instance.effect.durationMs);
      }
      if (discarded)
         warnings.add(
            options.reduced ? 'Movimiento reducido.' : 'Se redujo la densidad de partículas.'
         );
      return {
         motes,
         fields,
         lights,
         stats: {
            seed,
            emitters,
            generated,
            live: motes.length,
            discarded,
            trailSamples: samples,
            origins,
            warnings: [...warnings],
         },
      };
   };
}

export type VisualFrame = ReturnType<ReturnType<typeof visualEngine>>;
