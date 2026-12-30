import type { Animation, Interpolation, Marker, Track } from './animation-schema.ts';
import { AppearanceError, inScope } from './model-family.ts';
import type { Motion, Pose, Structure } from './model-parts.ts';

type Address = Pick<Track, 'axis' | 'kind' | 'partId'>;
type Bound = Address & Motion;
type SampleTrack = Track & { angles?: number[] };
type Layer = {
   clip: Animation;
   priority: number;
   weight: number;
   blend: 'add' | 'override';
   tracks: SampleTrack[];
};
export type Program = { clip: Animation; layers: Layer[]; bounds: Map<string, Bound> };
export type Fade = { from: Pose; durationMs: number; easing?: Interpolation };

/** Key one independently controlled local channel.
 * @param channel Part and joint axis.
 * @returns Unambiguous track identity within one clip.
 */
export function channelId(channel: Address) {
   return channel.partId + '.' + channel.kind + '.' + channel.axis;
}

/** Resolve track exceptions in increasing specificity.
 * @param clip Animation with optional replacement tracks.
 * @param variantId Selected local variant.
 * @param stateId Active condition, absent for the plain appearance.
 * @returns One effective track per channel.
 */
export function tracksFor(clip: Animation, variantId: string, stateId?: string) {
   const tracks = new Map(clip.tracks.map((track) => [channelId(track), track]));
   for (const state of stateId ? [undefined, stateId] : [undefined]) {
      const override = clip.overrides?.find(
         (o) => o.variantId === variantId && o.stateId === state
      );
      for (const track of override?.tracks ?? []) tracks.set(channelId(track), track);
   }
   return [...tracks.values()];
}

/** Bind the requested clip and its flat, masked layers to one effective structure.
 * @param library Family animation definitions.
 * @param id Main clip ID.
 * @param structure Effective rig after condition-specific model substitution.
 * @param variantId Selected identity before substitution.
 * @param stateId Optional active condition.
 * @returns Stable evaluation order, track bindings and legal ranges.
 */
export function compileClip(
   library: Animation[],
   id: string,
   structure: Structure | undefined,
   variantId: string,
   stateId?: string
): Program {
   const clip = library.find((c) => c.id === id);
   if (!clip || !inScope(clip, variantId, stateId))
      throw new AppearanceError('Animación no disponible para esta apariencia: ' + id + '.');
   const bounds = new Map<string, Bound>();
   const layers: Layer[] = [];
   for (const spec of [...(clip.layers ?? []), undefined]) {
      const source = spec ? library.find((c) => c.id === spec.animationId) : clip;
      if (!source || !inScope(source, variantId, stateId) || (spec && source.layers?.length))
         throw new AppearanceError(
            'Capa inexistente, anidada o incompatible en «' +
               clip.name +
               '»: ' +
               spec?.animationId +
               '.'
         );
      const tracks: SampleTrack[] = tracksFor(source, variantId, stateId).filter(
         (t) =>
            (!spec?.partIds || spec.partIds.includes(t.partId)) &&
            (!spec?.channels || spec.channels.some((c) => channelId(c) === channelId(t)))
      );
      if (!spec && !tracks.length && layers.length) continue;
      if (
         !tracks.length ||
         spec?.partIds?.some((p) => !tracks.some((t) => t.partId === p)) ||
         spec?.channels?.some((c) => !tracks.some((t) => channelId(c) === channelId(t)))
      )
         throw new AppearanceError('Máscara sin pista compatible en «' + clip.name + '».');
      for (const [index, track] of tracks.entries()) {
         const key = channelId(track);
         const limit = structure?.parts
            .find((p) => p.id === track.partId)
            ?.motion?.find((m) => m.kind === track.kind && m.axis === track.axis);
         if (!limit || track.keys.some((k) => k.value < limit.min || k.value > limit.max))
            throw new AppearanceError(
               '«' +
                  source.name +
                  '», ' +
                  key +
                  ' en ' +
                  variantId +
                  '/' +
                  (stateId ?? 'sin estado') +
                  ': canal inexistente o valor fuera de límites.'
            );
         bounds.set(key, { ...limit, partId: track.partId });
         if (track.kind === 'rotation' && limit.max - limit.min >= 360) {
            const angles = [track.keys[0].value];
            for (let i = 1; i < track.keys.length; i++) {
               const prior = track.keys[i - 1];
               let delta = track.keys[i].value - prior.value;
               if (!prior.direct && Math.abs(delta) > 180) delta -= 360 * Math.round(delta / 360);
               angles.push(angles[i - 1] + delta);
            }
            tracks[index] = { ...track, angles };
         }
      }
      layers.push({
         clip: source,
         tracks,
         priority: spec?.priority ?? source.priority ?? 0,
         weight: spec?.weight ?? source.weight ?? 1,
         blend: spec?.blend ?? source.blend ?? 'override',
      });
   }
   layers.sort((a, b) => a.priority - b.priority);
   const program = { clip, layers, bounds };
   alignLayers(program);
   return program;
}

/** Align each weighted rotation with the turns already contributed at its first key.
 * @param program Freshly compiled bindings with private angle arrays in priority order.
 * @returns Nothing. Authored tracks remain unchanged.
 */
function alignLayers(program: Program) {
   for (const [index, layer] of program.layers.entries()) {
      if (!layer.weight || layer.weight === 1) continue;
      const prior = { ...program, layers: program.layers.slice(0, index) };
      const starts = new Map<number, Map<string, number>>();
      for (const track of layer.tracks) {
         if (!track.angles) continue;
         const time = track.keys[0].timeMs;
         let reference = 0;
         if (layer.blend === 'override' && index) {
            const earlier = starts.get(time) ?? contributions(prior, time, true);
            starts.set(time, earlier);
            reference = earlier.get(channelId(track)) ?? 0;
         }
         const gap = track.angles[0] - reference;
         if (Math.abs(gap) > 180) {
            const offset = 360 * Math.round(gap / 360);
            track.angles = track.angles.map((angle) => angle - offset);
         }
      }
   }
}

/** Map normalized segment time to a monotone fraction.
 * @param kind Outgoing curve.
 * @param t Unit time.
 * @returns Eased fraction without overshoot.
 */
export function ease(kind: Interpolation, t: number) {
   if (t <= 0) return 0;
   if (t >= 1) return 1;
   switch (kind) {
      case 'step':
         return 0;
      case 'smooth':
         return t * t * (3 - 2 * t);
      case 'easeIn':
         return t * t;
      case 'easeOut':
         return t * (2 - t);
      case 'easeInOut':
         return (1 - Math.cos(Math.PI * t)) / 2;
      case 'linear':
         return t;
   }
}

/** Read the channel's rest value.
 * @param channel Bound or track.
 * @returns One for scale, zero otherwise.
 */
function neutral(channel: Address) {
   return channel.kind === 'scale' ? 1 : 0;
}

/** Project an accumulated value into a joint's allowed range, preserving whole turns.
 * @param limit Legal channel range.
 * @param value Continuous channel value before final projection.
 * @returns Legal offset, or an equivalent angle for a full-circle joint.
 */
function project(limit: Bound, value: number) {
   if (limit.kind === 'rotation' && limit.max - limit.min >= 360) {
      if (value > limit.max) value -= 360 * Math.ceil((value - limit.max) / 360);
      if (value < limit.min) value += 360 * Math.ceil((limit.min - value) / 360);
   }
   return Math.max(limit.min, Math.min(limit.max, value));
}

/** Map elapsed time directly to local clip time, including reflected cycles.
 * @param clip Time domain and playback mode.
 * @param elapsed Absolute elapsed milliseconds.
 * @param repeat Honor the authored cycle by default. False allows inspection of its exact endpoint.
 * @returns Local milliseconds or undefined after a released one-shot.
 */
export function localTime(clip: Animation, elapsed: number, repeat?: boolean) {
   const d = clip.durationMs;
   if (repeat ?? (clip.mode === 'loop' || clip.mode === 'pingPong')) {
      const period = clip.mode === 'pingPong' ? 2 * d : d;
      const t = ((elapsed % period) + period) % period;
      return t > d ? period - t : t;
   }
   if (elapsed > d && clip.mode === 'once' && repeat === undefined) return undefined;
   return Math.max(0, Math.min(d, elapsed));
}

/** Binary search for the outgoing segment without maintaining a playback cursor.
 * @param track Ordered keys for one channel.
 * @param time Local clip milliseconds.
 * @param clip Owning clip and end behavior.
 * @param continuous Preserve accumulated turns across key boundaries when mixing.
 * @returns Interpolated offset, or no contribution before this track starts.
 */
function trackValue(track: SampleTrack, time: number, clip: Animation, continuous: boolean) {
   const keys = track.keys;
   if (time < keys[0].timeMs) return undefined;
   let lo = 0,
      hi = keys.length;
   while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (keys[mid].timeMs <= time) lo = mid;
      else hi = mid;
   }
   const a = keys[lo],
      b = keys[lo + 1];
   const value = continuous && track.angles ? track.angles[lo] : a.value;
   if (b) {
      const delta = track.angles ? track.angles[lo + 1] - track.angles[lo] : b.value - a.value;
      return value + delta * ease(a.easing ?? 'linear', (time - a.timeMs) / (b.timeMs - a.timeMs));
   }
   if (clip.mode !== 'rest' || a.timeMs === clip.durationMs) return value;
   const t = ease('smooth', (time - a.timeMs) / (clip.durationMs - a.timeMs));
   const rest = track.angles && !continuous ? 360 * Math.round(value / 360) : neutral(track);
   return value + (rest - value) * t;
}

/** Combine layers before projecting full-circle channels back to their legal intervals.
 * @param program Prevalidated animation and layers.
 * @param time Resolved clip time or undefined after release.
 * @param blending Whether the values will contribute to a transition.
 * @param elapsed Unfolded playback time for counting intentional revolutions.
 * @returns Local offsets with uninterrupted angular paths.
 */
function contributions(
   program: Program,
   time: number | undefined,
   blending = false,
   elapsed = time
) {
   const values = new Map<string, number>();
   if (time === undefined || (program.clip.mode === 'rest' && time === program.clip.durationMs))
      return values;
   for (const layer of program.layers) {
      if (!layer.weight) continue;
      const main = layer.clip === program.clip;
      const clock =
         elapsed !== undefined &&
         program.clip.mode !== 'pingPong' &&
         (main || layer.clip.mode === 'loop')
            ? elapsed
            : time;
      const at = main ? time : localTime(layer.clip, clock);
      if (at === undefined) continue;
      for (const track of layer.tracks) {
         const key = channelId(track),
            limit = program.bounds.get(key);
         if (!limit) continue;
         let value = trackValue(
            track,
            at,
            layer.clip,
            blending || layer.weight !== 1 || program.layers.length > 1
         );
         if (value === undefined) continue;
         if (track.angles) {
            const cycles =
               main && program.clip.mode !== 'pingPong'
                  ? Math.round((clock - time) / layer.clip.durationMs)
                  : !main && layer.clip.mode === 'loop'
                    ? Math.floor(clock / layer.clip.durationMs)
                    : 0;
            if (cycles && (blending || layer.weight !== 1 || program.layers.length > 1)) {
               const last = track.angles[track.angles.length - 1];
               value += cycles * 360 * Math.round((last - track.angles[0]) / 360);
            }
         }
         const rest = neutral(track),
            base = values.get(key) ?? rest;
         const weight =
            layer.clip !== program.clip && program.clip.mode === 'rest'
               ? layer.weight * (1 - ease('smooth', (5 * time) / program.clip.durationMs - 4))
               : layer.weight;
         const next =
            layer.blend === 'add' ? base + (value - rest) * weight : base + (value - base) * weight;
         values.set(key, track.angles ? next : project(limit, next));
      }
   }
   return values;
}

/** Evaluate all layers at an arbitrary time without accumulating transforms.
 * @param program Prevalidated animation and layers.
 * @param elapsed Absolute milliseconds since activation.
 * @param repeat Playback override for the main cycle.
 * @returns Complete non-neutral joint contributions in stable order.
 */
export function evaluate(program: Program, elapsed: number, repeat?: boolean): Pose {
   const values = contributions(
      program,
      localTime(program.clip, elapsed, repeat),
      false,
      (repeat ?? program.clip.mode === 'loop') ? elapsed : undefined
   );
   const pose: Pose = [];
   for (const [key, limit] of program.bounds) {
      const raw = values.get(key);
      if (raw === undefined) continue;
      const value = project(limit, raw);
      if (value !== neutral(limit))
         pose.push({ kind: limit.kind, partId: limit.partId, axis: limit.axis, value });
   }
   return pose;
}

/** Blend from a captured pose. Align angles at entry to avoid reversing at 180 degrees.
 * @param rig Current effective structure.
 * @param program Destination animation.
 * @param elapsed Time since the crossfade began.
 * @param repeat Optional playback override.
 * @param fade Optional frozen source, curve and duration.
 * @returns A deterministic pose, suitable for another immediate interruption.
 */
export function crossfade(
   rig: Structure,
   program: Program,
   elapsed: number,
   repeat?: boolean,
   fade?: Fade
): Pose {
   if (!fade || elapsed >= fade.durationMs) return evaluate(program, elapsed, repeat);
   if (elapsed <= 0) return fade.from;
   const t = ease(fade.easing ?? 'smooth', elapsed / fade.durationMs);
   const a = new Map(fade.from.map((c) => [channelId(c), c.value]));
   const first = contributions(program, 0, true);
   const b = contributions(
      program,
      localTime(program.clip, elapsed, repeat),
      true,
      (repeat ?? program.clip.mode === 'loop') ? elapsed : undefined
   );
   const result: Pose = [];
   for (const part of rig.parts)
      for (const axis of part.motion ?? []) {
         const bound = { ...axis, partId: part.id };
         const key = channelId(bound),
            rest = neutral(bound);
         if (!a.has(key) && !b.has(key)) continue;
         let from = a.get(key) ?? rest;
         if (axis.kind === 'rotation' && axis.max - axis.min >= 360) {
            const gap = (first.get(key) ?? rest) - from;
            if (Math.abs(gap) > 180) from += Math.round(gap / 360) * 360;
         }
         const value = project(bound, from + ((b.get(key) ?? rest) - from) * t);
         if (value !== rest)
            result.push({ partId: part.id, axis: axis.axis, kind: axis.kind, value });
      }
   return result;
}

/** Sample effective tracks for preflight and a stable camera without scanning an entire timeline.
 * @param program Bound animation including overrides and masked layers.
 * @param count Number of clips sharing the frame budget.
 * @returns Regular samples plus a bounded selection of authored instants.
 */
export function* motionSamples(program: Program, count: number) {
   const segments = Math.min(48, Math.max(4, Math.floor(384 / count)));
   const duration = program.clip.durationMs;
   const times = new Set(Array.from({ length: segments + 1 }, (_, i) => (duration * i) / segments));
   for (const layer of program.layers) {
      for (const track of layer.tracks) {
         if (times.size >= 2 * segments) break;
         for (const key of track.keys) {
            if (times.size >= 2 * segments || key.timeMs > duration) break;
            times.add(key.timeMs);
         }
      }
   }
   for (const time of times) yield evaluate(program, time, false);
}

/** Enumerate chronological crossings, excluding departure and including arrival in either direction.
 * @param clip Primary clip. Zero and duration are separate cues at a loop seam. Reflections count endpoints once.
 * @param from Previous unwrapped time. Starting playback itself is a separate action.
 * @param to New unwrapped time. Equal times yield no crossings.
 * @param repeat Traverse the authored cycle, including reflected legs.
 * @param limit Maximum number of hits emitted in traversal order.
 * @returns Absolute instants, markers and explicit truncation for dense intervals.
 */
export function markerCrossings(
   clip: Animation,
   from: number,
   to: number,
   repeat: boolean,
   limit = 2048
) {
   const hits: { at: number; marker: Marker }[] = [];
   if (from === to || !clip.markers?.length) return { hits, truncated: false };
   const d = clip.durationMs,
      mirror = repeat && clip.mode === 'pingPong',
      period = mirror ? 2 * d : d;
   const direction = to > from ? 1 : -1;
   const points = clip.markers
      .flatMap((marker) => {
         const t = marker.timeMs;
         const offsets = mirror && t > 0 && t < d ? [t, period - t] : [t];
         return offsets.map((offset) => ({
            offset: repeat && offset === period ? 0 : offset,
            marker,
         }));
      })
      .sort((a, b) => direction * (a.offset - b.offset || b.marker.timeMs - a.marker.timeMs));
   const last = repeat ? Math.floor(to / period) : 0;
   for (
      let cycle = repeat ? Math.floor(from / period) : 0;
      direction * (last - cycle) >= 0;
      cycle += direction
   ) {
      for (const { offset, marker } of points) {
         const at = cycle * period + offset;
         if (direction * (at - from) <= 0 || direction * (to - at) < 0) continue;
         if (hits.length >= limit) return { hits, truncated: true };
         hits.push({ at, marker });
      }
   }
   return { hits, truncated: false };
}

/** Collect crossings, optionally dropping old cues for the live indicator after suspension.
 * @param clip Active clip.
 * @param from Last rendered time.
 * @param to Current time.
 * @param repeat Whether cycles are active.
 * @param live Use the last 120 ms for a real-time indicator.
 * @returns Ordered markers within the requested traversal budget.
 */
export function crossedMarkers(
   clip: Animation,
   from: number,
   to: number,
   repeat: boolean,
   live = false
) {
   const recent = live && Math.abs(to - from) > 120 ? to - Math.sign(to - from) * 120 : from;
   return markerCrossings(clip, recent, to, repeat, live ? 128 : 2048).hits.map((h) => h.marker);
}

/** Compare effective boundary poses by channel, recognizing equivalent revolutions.
 * @param program Clip and resolved layers.
 * @returns Discontinuous channels at the loop join, including a final stepped jump.
 */
export function loopBreaks(program: Program) {
   const start = new Map(evaluate(program, 0, false).map((c) => [channelId(c), c.value]));
   const end = new Map(
      evaluate(program, program.clip.durationMs - 1e-7, false).map((c) => [channelId(c), c.value])
   );
   const changed: string[] = [];
   for (const [id, limit] of program.bounds) {
      let delta = (start.get(id) ?? neutral(limit)) - (end.get(id) ?? neutral(limit));
      if (limit.kind === 'rotation') delta -= Math.round(delta / 360) * 360;
      if (Math.abs(delta) > 0.001) changed.push(id);
   }
   return changed;
}
