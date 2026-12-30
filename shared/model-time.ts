import type { Animation, Marker } from './animation-schema.ts';
import type { Program } from './model-animation.ts';

type Source = {
   clip: Animation;
   repeat: boolean;
   parent?: Animation;
   layerId?: string;
   stop?: number;
};
type Hit = { parentCycle?: number; at: number; marker: Marker; cycle: number; direction: number };

/** Enumerate chronological crossings, excluding departure and including arrival in either direction.
 * @param clip Primary clip. Zero and duration are separate cues at a loop seam. Reflections count endpoints once.
 * @param from Previous unwrapped time. Starting playback itself is a separate action.
 * @param to New unwrapped time. Equal times yield no crossings.
 * @param repeat Traverse the authored cycle, including reflected legs.
 * @param limit Maximum number of hits emitted in traversal order.
 * @returns Absolute instants, markers and explicit truncation for dense intervals.
 */
function markerCrossings(clip: Animation, from: number, to: number, repeat: boolean, limit = 2048) {
   const hits: Hit[] = [];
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
         const endpoint = marker.timeMs === d;
         const backwards =
            mirror &&
            (offset > d || (offset === 0 && direction > 0) || (endpoint && direction < 0));
         hits.push({
            at,
            marker,
            cycle: cycle - Number(repeat && offset === 0 && (mirror ? direction > 0 : endpoint)),
            direction: backwards ? -direction : direction,
         });
      }
   }
   return { hits, truncated: false };
}

/** Resolve sources once, using the same masked tracks and folded clocks as pose evaluation.
 * @param program Appearance-specific clip and its active channels.
 * @param repeat Optional main cycle override.
 * @returns Positive-weight sources. Explicit masks retain global cues and parts with a surviving channel.
 */
export function cueSources(program: Program, repeat?: boolean): Source[] {
   const main = program.clip;
   const cycles = repeat ?? (main.mode === 'loop' || main.mode === 'pingPong');
   const sources: Source[] = [];
   if ((main.weight ?? 1) > 0) sources.push({ clip: main, repeat: cycles });
   for (const layer of program.layers) {
      const clip = layer.clip;
      if (clip === main || !layer.weight) continue;
      const spec = main.layers?.find((s) => s.animationId === clip.id);
      const markers =
         spec?.partIds || spec?.channels
            ? clip.markers?.filter((m) => {
                 const id =
                    m.partId ??
                    (m.anchorId &&
                       program.structure?.parts.find((p) =>
                          p.anchors?.some((a) => a.id === m.anchorId)
                       )?.id);
                 return !id || layer.tracks.some((t) => t.partId === id);
              })
            : clip.markers;
      const folded = cycles && (main.mode === 'pingPong' || clip.mode !== 'loop');
      sources.push({
         clip: { ...clip, markers },
         layerId: clip.id,
         repeat: clip.mode === 'loop' || clip.mode === 'pingPong',
         parent: folded ? main : undefined,
         stop: cycles ? undefined : main.durationMs,
      });
   }
   return sources;
}

/** Traverse one source in absolute program time. Continuous loops keep their own phase.
 * @param source Active clock including any link-specific marker offsets.
 * @param from Exclusive departure.
 * @param to Inclusive arrival.
 * @param limit Maximum returned crossings.
 * @returns Ordered hits with source cycles, signed local travel and explicit overflow.
 */
export function sourceCrossings(source: Source, from: number, to: number, limit: number) {
   const { clip, parent, repeat, stop } = source;
   const hits: Hit[] = [];
   if (!clip.markers?.length || from === to) return { hits, truncated: false };
   if (!parent) {
      const a = stop === undefined ? from : Math.max(-0.000001, Math.min(stop + 0.000001, from));
      const b = stop === undefined ? to : Math.max(-0.000001, Math.min(stop + 0.000001, to));
      if (stop !== undefined && (Math.max(from, to) < 0 || Math.min(from, to) > stop))
         return { hits, truncated: false };
      return markerCrossings(clip, a, b, repeat, limit);
   }
   const d = parent.durationMs,
      step = Math.sign(to - from),
      mirror = parent.mode === 'pingPong';
   const last = step > 0 ? Math.floor(to / d) : Math.ceil(to / d) - 1;
   const first = step > 0 ? Math.floor(from / d) : Math.ceil(from / d) - 1;
   for (let leg = first; step * (last - leg) >= 0; leg += step) {
      if (Math.abs(leg - first) >= 4096) return { hits, truncated: true };
      const flipped = mirror && leg % 2 !== 0,
         base = (flipped ? leg + 1 : leg) * d,
         sign = flipped ? -1 : 1;
      const edge = mirror ? 0 : 0.000001;
      const a = Math.max(-edge, Math.min(d + edge, (from - base) * sign));
      const b = Math.max(0, Math.min(d, (to - base) * sign));
      const part = markerCrossings(clip, a, b, repeat, limit - hits.length + 1);
      for (const hit of part.hits) {
         if (hit.at === 0 && hit.marker.timeMs !== 0) continue;
         if (hits.length >= limit) return { hits, truncated: true };
         hits.push({
            ...hit,
            parentCycle: mirror ? Math.floor(leg / 2) : leg,
            at: base + sign * hit.at,
         });
      }
      if (part.truncated) return { hits, truncated: true };
   }
   return { hits, truncated: false };
}

/** Merge qualified cues before fan-out to sound and visual links.
 * @param program Resolved animation for one appearance.
 * @param from Exclusive unwrapped departure in milliseconds.
 * @param to Inclusive arrival, possibly earlier.
 * @param repeat Optional parent repetition override.
 * @param limit Combined crossing budget.
 * @returns Chronological marker identities independent of frame sampling.
 */
export function programCues(
   program: Program,
   from: number,
   to: number,
   repeat?: boolean,
   limit = 2048
) {
   let truncated = false;
   const hits = cueSources(program, repeat)
      .flatMap((source) => {
         const part = sourceCrossings(source, from, to, limit);
         truncated ||= part.truncated;
         return part.hits.map(({ marker, at, cycle, parentCycle, direction }) => ({
            atMs: at,
            animationId: source.clip.id,
            mainAnimationId: program.clip.id,
            layerId: source.layerId,
            markerId: marker.id,
            localMs: marker.timeMs,
            cycle,
            parentCycle,
            direction,
            partId: marker.partId,
            anchorId: marker.anchorId,
            name: marker.name,
            description: marker.description,
         }));
      })
      .sort((a, b) => Math.sign(to - from) * (a.atMs - b.atMs));
   return { hits: hits.slice(0, limit), truncated: truncated || hits.length > limit };
}
