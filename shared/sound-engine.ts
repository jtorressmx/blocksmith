import { Vector3 } from 'three';

import type { Animation } from './animation-schema.ts';
import {
   compileClip,
   crossfade,
   evaluate,
   type Fade,
   markerCrossings,
   type Program,
} from './model-animation.ts';
import {
   type Appearance,
   appearance,
   inScope,
   type ModelFamily,
   type StaticDesign,
} from './model-family.ts';
import { bindRig } from './model-pose.ts';
import type { Origin, Recording, SoundDefinition, SoundLink } from './sound-schema.ts';
import type { Point } from './types.ts';
import type { VoxelDesign } from './voxels.ts';

export const mixRate = 24000;
type Family = ModelFamily<StaticDesign | VoxelDesign>;
export type Action = {
   singleCycle?: boolean;
   program?: Program;
   fade?: Fade;
   repeat?: boolean;
   eventId?: string;
   soundId?: string;
   linkId?: string;
   sample?: number;
   seed?: number;
   solo?: string;
};
type Hit = { link: SoundLink; sound: SoundDefinition; at: number };
type Voice = {
   recording: Recording;
   gain: number;
   cursor: number;
   step: number;
   age: number;
   length: number;
   attack: number;
   release: number;
   link: SoundLink;
   loop: boolean;
   origin?: Origin;
   ending?: number;
};
export type Played = {
   atMs: number;
   timelineMs: number;
   assetId: string;
   linkId: string;
   soundId: string;
   markerId?: string;
   animationId?: string;
   position?: Point;
   volume: number;
   rate: number;
};

/** Resolve playback associations for a validated appearance.
 * @param family Read-only sound library.
 * @param selection Requested variant and state.
 * @returns Compatible links paired with their reusable definitions.
 */
export function availableSounds(family: Family, selection: Appearance) {
   const v = selection.variantId ?? 'base',
      s = selection.stateId;
   return (family.soundLinks ?? []).flatMap((link) => {
      const sound = family.sounds?.find((d) => d.id === link.soundId);
      const t = link.trigger;
      const scope =
         'eventId' in t
            ? family.events?.find((e) => e.id === t.eventId)
            : 'animationId' in t
              ? family.animations?.find((c) => c.id === t.animationId)
              : { stateIds: [t.stateId] };
      return sound && scope && [scope, sound, link].every((x) => inScope(x, v, s))
         ? [{ link, sound }]
         : [];
   });
}

/** Follow the same layer clock as the pose evaluator, including parent reflections.
 * @param clip Layer cues with the link offsets already applied.
 * @param repeat Whether the layer itself cycles.
 * @param parent Parent that folds the layer clock, absent for an independent timeline.
 * @param from Exclusive departure within a short mixing block.
 * @param to Inclusive arrival, possibly earlier.
 * @returns Cues mapped back to the unfolded parent clock, bounded per audio block.
 */
function blockCues(
   clip: Animation,
   repeat: boolean,
   parent: Animation | undefined,
   from: number,
   to: number
) {
   const limit = 128;
   if (!parent || from === to) return markerCrossings(clip, from, to, repeat, limit);
   const hits: ReturnType<typeof markerCrossings>['hits'] = [];
   const d = parent.durationMs;
   const step = Math.sign(to - from);
   const mirror = parent.mode === 'pingPong';
   const last = Math.floor(to / d);
   for (let leg = Math.floor(from / d); step * (last - leg) >= 0; leg += step) {
      const flipped = mirror && leg % 2 !== 0;
      const base = (flipped ? leg + 1 : leg) * d;
      const direction = flipped ? -1 : 1;
      const start = (from - base) * direction;
      const end = (to - base) * direction;
      // At a turn the incoming leg has already reached the endpoint.
      const edge = mirror ? 0 : 0.000001;
      const a = Math.max(-edge, Math.min(d + edge, start));
      const b = Math.max(0, Math.min(d, end));
      const part = markerCrossings(clip, a, b, repeat, limit - hits.length);
      for (const { at, marker } of part.hits) {
         if (at === 0 && marker.timeMs !== 0) continue;
         hits.push({ at: base + direction * at, marker });
      }
      if (part.truncated) return { hits, truncated: true };
   }
   return { hits, truncated: false };
}

/** Create a block-based, deterministic stereo mixer shared by Web Audio and offline review.
 * @param family Published or private family with spatial references.
 * @param selection Validated appearance.
 * @param assets Decoded PCM indexed by resource ID.
 * @param report Optional callback receiving each accepted contribution and its timing.
 * @returns Activation, chunk rendering, interruption, diagnostics and active voice count.
 */
export function soundEngine(
   family: Family,
   selection: Appearance,
   assets: Map<string, Recording>,
   report?: (play: Played) => void
) {
   const { design, structure } = appearance(family, selection);
   const center = new Vector3(...design.size).multiplyScalar(0.5);
   const scale = family.pixelsPerBlock ?? 16;
   const rig = structure && bindRig(structure);
   const links = availableSounds(family, selection);
   const warnings = new Set<string>();
   const voices: Voice[] = [];
   const pending = new Set<string>();
   const chosen = new Map<string, number>(),
      last = new Map<string, number>();
   let action: Action = {},
      seed = 1,
      clock = 0,
      entry = 0,
      first = false,
      silent = false;
   let schedule: ReturnType<typeof prepare> = [];
   const eye = new Vector3(),
      right = new Vector3(),
      relative = new Vector3(),
      up = new Vector3(0, 1, 0);
   const point = new Vector3();
   let frames: ReturnType<ReturnType<typeof bindRig>> | undefined;
   let frozen: ReturnType<typeof evaluate> | undefined;

   /** Evaluate the rig for spatial review at a precise audio instant.
    * @param at Local playback time.
    * @returns Nothing. Reuses the same borrowed matrices.
    */
   function positionAt(at: number) {
      const program = action.program;
      frames = rig?.(
         structure && program
            ? crossfade(structure, program, at, action.repeat, action.fade)
            : (frozen ?? [])
      );
   }

   /** Construct relative schedules once per activation. Marker times always follow the current clip.
    * @param next Active action selected by the player.
    * @returns Trigger lists with per-link offsets resolved for each participating layer.
    */
   function prepare(next: Action) {
      const program = next.program;
      if (!program || next.linkId || next.soundId) return [];
      const clips = new Set([
         program.clip,
         ...program.layers.filter((l) => l.weight).map((l) => l.clip),
      ]);
      return [...clips].flatMap((clip) => {
         const triggers = new Map<string, Hit>();
         const markers = links.flatMap(({ link, sound }) => {
            const t = link.trigger;
            if (!('animationId' in t) || t.animationId !== clip.id || !t.markerId) return [];
            const marker = clip.markers?.find((m) => m.id === t.markerId);
            if (!marker) return [];
            const at = marker.timeMs + (link.offsetMs ?? 0);
            triggers.set(link.id, { link, sound, at });
            return [{ ...marker, id: link.id, timeMs: at }];
         });
         const repeat = clip === program.clip ? next.repeat : undefined;
         const main = program.clip;
         const cycles = next.repeat ?? (main.mode === 'loop' || main.mode === 'pingPong');
         const folded =
            clip !== main && cycles && (main.mode === 'pingPong' || clip.mode !== 'loop');
         return markers.length
            ? [
                 {
                    clip: { ...clip, markers },
                    parent: folded ? main : undefined,
                    triggers,
                    repeat: repeat ?? (clip.mode === 'loop' || clip.mode === 'pingPong'),
                 },
              ]
            : [];
      });
   }

   /** Next uniform variate for this audition. No inputs.
    * @returns Fraction in the half-open unit interval.
    */
   function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
   }

   /** Resolve an emitter in unframed model coordinates using the current pose.
    * @param origin Optional reference to a joint, attachment point or position.
    * @returns Borrowed world point in pixels.
    */
   function locate(origin: Origin) {
      const frame = origin.partId ? frames?.get(origin.partId) : undefined;
      if (origin.anchorId && frames)
         for (const f of frames.values()) {
            const anchor = f.anchors.find((a) => a.id === origin.anchorId);
            if (anchor) return point.fromArray(anchor.position);
         }
      if (origin.position) {
         point.fromArray(origin.position);
         if (frame) point.applyMatrix4(frame.matrix);
         return point;
      }
      return frame ? point.fromArray(frame.pivot) : point.copy(center);
   }

   /** Schedule a single trigger after scope, probability and concurrency checks.
    * @param hit Resolved sound, trigger and instant.
    * @param delay Frames before the hit in this block.
    * @returns Nothing.
    */
   function fire(hit: Hit, delay: number) {
      const { link, sound, at } = hit;
      const id = sound.id,
         stamp = clock + delay;
      if (
         (action.solo && action.solo !== id) ||
         stamp - (last.get(id) ?? -Infinity) < Math.max(1, (sound.cooldownMs ?? 0) * 24)
      )
         return;
      const entering = action.fade && at < action.fade.durationMs;
      if (entering && link.transition === 'skip') return;
      if (link.probability !== undefined && random() >= link.probability) return;
      const active = voices.filter(
         (v) => v.link.soundId === id && v.ending === undefined && v.age < v.length
      );
      if (sound.loop && active.some((v) => v.link.id === link.id)) return;
      const max = sound.maxVoices ?? 8;
      if (active.length >= max) return;
      let remaining = max - active.length;
      const options = sound.samples,
         prior = chosen.get(id) ?? -1;
      let index = action.sample;
      if (index === undefined) {
         if (sound.selection === 'sequence') index = (prior + 1) % options.length;
         else if (sound.selection === 'weighted') {
            let ticket = random() * options.reduce((a, b) => a + (b.weight ?? 1), 0);
            index = options.findIndex((s) => (ticket -= s.weight ?? 1) < 0);
         } else {
            const skip = prior >= 0 && options.length > 1 && sound.selection !== 'random';
            index = Math.floor(random() * (options.length - Number(skip)));
            if (skip && index >= prior) index++;
         }
      }
      if (!options[index]) {
         warnings.add('Variación inexistente en ' + sound.name);
         return;
      }
      last.set(id, stamp);
      chosen.set(id, index);
      const gain =
         (link.volume ?? 1) *
         (sound.volume ?? 1) *
         (1 + (random() * 2 - 1) * (sound.volumeVariation ?? 0));
      const pitch = (sound.pitch ?? 0) + (random() * 2 - 1) * (sound.pitchVariation ?? 0);
      for (const sample of [options[index], ...(sound.layers ?? [])]) {
         if (remaining-- === 0) {
            warnings.add('Se alcanzó el límite de voces de ' + sound.name + '.');
            break;
         }
         if (voices.length >= 32) {
            warnings.add('Límite de 32 voces simultáneas.');
            break;
         }
         const recording = assets.get(sample.assetId);
         if (!recording) {
            warnings.add('Muestra no disponible en ' + sound.name);
            continue;
         }
         const rate = (sound.speed ?? 1) * 2 ** ((pitch + (sample.pitch ?? 0)) / 12);
         const step = (rate * recording.rate) / mixRate;
         const loop = !!sound.loop;
         const duration = sample.durationMs ?? sound.durationMs;
         const length = Math.min(
            duration === undefined ? Infinity : duration * 24,
            loop ? Infinity : Math.ceil(recording.channels[0].length / step)
         );
         const wait = delay + (sample.delayMs ?? 0) * 24;
         const volume = gain * (sample.volume ?? 1);
         const origin = link.origin ?? sound.origin;
         voices.push({
            recording,
            link,
            origin,
            gain: volume,
            step,
            loop,
            age: -wait,
            length,
            cursor: 0,
            attack: Math.max(
               24,
               (sound.fadeInMs ?? 2) * 24,
               entering && link.transition === 'fade' ? (action.fade?.durationMs ?? 0) * 24 : 0
            ),
            release: Math.max(48, (sound.fadeOutMs ?? 8) * 24),
         });
         const t = link.trigger;
         report?.({
            atMs: (clock + wait) / 24,
            timelineMs: at,
            assetId: sample.assetId,
            linkId: link.id,
            soundId: id,
            markerId: 'markerId' in t ? t.markerId : undefined,
            animationId: 'animationId' in t ? t.animationId : undefined,
            position: origin ? locate(origin).toArray() : undefined,
            volume,
            rate,
         });
      }
   }

   /** Release active sources and cancel delayed attacks.
    * @param transition Respect authored tail behavior during a switch.
    * @returns Nothing.
    */
   function release(transition = false) {
      silent = true;
      for (const v of voices) {
         if (v.age < 0) {
            v.age = v.length;
            continue;
         }
         if (transition && v.link.interrupt === 'finish' && !v.loop) continue;
         const length = transition && v.link.interrupt === 'stop' ? 72 : Math.min(v.release, 24000);
         v.ending = length;
         v.length = Math.min(v.length, v.age + length);
      }
   }

   /** End the sustaining condition without cutting off a final one-shot impact. No inputs.
    * @returns Nothing.
    */
   function finish() {
      silent = true;
      for (const v of voices)
         if (v.loop && v.ending === undefined) {
            v.ending = Math.min(v.release, 24000);
            v.length = Math.min(v.length, Math.max(0, v.age) + v.ending);
         }
   }

   /** Select a clip, event or isolated sample, preserving valid outgoing tails.
    * @param next Requested action with optional seed and explicit sample.
    * @param at Local start time in milliseconds.
    * @param launch Trigger activation and initial markers only for explicit starts.
    * @returns Nothing.
    */
   function enter(next: Action, at: number, launch = true) {
      if (clock === 0) seed = next.seed ?? 1;
      release(true);
      action = next;
      frozen = undefined;
      const trigger = links.find((v) => v.link.id === next.linkId)?.link.trigger;
      if (structure && trigger && 'animationId' in trigger && trigger.markerId) {
         const program = compileClip(
            family.animations ?? [],
            trigger.animationId,
            structure,
            selection.variantId ?? 'base',
            selection.stateId
         );
         const marker = program.clip.markers?.find((m) => m.id === trigger.markerId);
         if (marker) frozen = evaluate(program, marker.timeMs, false);
      }
      schedule = prepare(next);
      silent = false;
      entry = at;
      first = launch;
      pending.clear();
      for (const { link, sound } of links) if (launch || sound.loop) pending.add(link.id);
   }

   /** Collect triggers for a half-open audio block, excluding skipped times.
    * @param start Unwrapped playhead.
    * @param end Next block boundary.
    * @param speed Signed clock multiplier. Audio samples always play forward.
    * @returns Nothing.
    */
   function trigger(start: number, end: number, speed: number) {
      const hits: Hit[] = [];
      const dir = Math.sign(speed);
      if (first && action.soundId) {
         const sound = family.sounds?.find((s) => s.id === action.soundId);
         if (sound)
            hits.push({
               sound,
               link: {
                  id: sound.id,
                  soundId: sound.id,
                  trigger: { eventId: 'preview' },
                  origin:
                     sound.origin ??
                     links.find((v) => v.sound === sound && v.link.origin)?.link.origin,
               },
               at: start,
            });
      }
      for (const { link, sound } of links) {
         const t = link.trigger;
         if (action.linkId || action.soundId) {
            if (first && link.id === action.linkId)
               hits.push({ link: { ...link, probability: 1 }, sound, at: start });
            continue;
         }
         const state = 'stateId' in t;
         const clip =
            'animationId' in t &&
            !t.markerId &&
            (t.animationId === action.program?.clip.id ||
               action.program?.layers.some((l) => l.weight && l.clip.id === t.animationId));
         const event = 'eventId' in t && action.eventId === t.eventId;
         if ((!state && !clip && !event) || !pending.has(link.id)) continue;
         const at = entry + dir * (link.offsetMs ?? 0);
         if (dir * (at - start) >= 0 && dir * (at - end) < 0) {
            hits.push({ link, sound, at });
            pending.delete(link.id);
         }
      }
      for (const item of schedule) {
         const epsilon = dir * 0.000001;
         const set = blockCues(item.clip, item.repeat, item.parent, start - epsilon, end - epsilon);
         if (set.truncated) warnings.add('Demasiados marcadores por intervalo.');
         for (const hit of set.hits) {
            if (hit.at === entry && !first) continue;
            if (first && hit.at === 0 && hit.marker.timeMs !== 0) continue;
            if (first && dir < 0 && hit.at === item.clip.durationMs && hit.marker.timeMs === 0)
               continue;
            const value = item.triggers.get(hit.marker.id);
            if (value) hits.push({ ...value, at: hit.at });
         }
      }
      hits.sort((a, b) => dir * (a.at - b.at));
      for (const hit of hits) {
         if (report && (hit.sound.origin || hit.link.origin)) positionAt(hit.at);
         fire(hit, Math.max(0, Math.round(((hit.at - start) * 24) / speed)));
      }
      first = false;
   }

   /** Fill a small output block, evaluating the moving listener independently of camera fit.
    * @param left Left output channel.
    * @param rightOut Right output channel.
    * @param start Unwrapped local timeline milliseconds.
    * @param speed Signed playhead multiplier.
    * @param direction Model-to-camera unit vector, omitted to disable spatial playback.
    * @returns Peak before soft limiting.
    */
   function render(
      left: Float32Array,
      rightOut: Float32Array,
      start: number,
      speed: number,
      direction?: Point
   ) {
      if (direction) {
         eye.fromArray(direction).normalize();
         right.crossVectors(up, eye).normalize();
      }
      if (!silent) trigger(start, start + (left.length * speed) / 24, speed);
      if (direction && voices.some((v) => v.origin)) positionAt(start);
      for (const v of voices) {
         if (v.age >= v.length) continue;
         let l = v.gain,
            r = v.gain;
         if (direction && v.origin) {
            relative
               .copy(locate(v.origin))
               .sub(center)
               .divideScalar(scale)
               .addScaledVector(eye, -2);
            const dist = relative.length(),
               pan = Math.max(-1, Math.min(1, relative.dot(right) / Math.max(0.001, dist)));
            const factor = Math.min(1, (v.origin.distance ?? 3) / Math.max(0.001, dist));
            l *= Math.sqrt(1 - pan) * factor;
            r *= Math.sqrt(1 + pan) * factor;
         }
         const [a, b = a] = v.recording.channels;
         for (let i = 0; i < left.length && v.age < v.length; i++, v.age++) {
            if (v.age < 0) continue;
            const p = Math.floor(v.cursor),
               q = p + 1 < a.length ? p + 1 : v.loop ? 0 : p,
               f = v.cursor - p;
            const envelope = Math.min(
               1,
               v.age / v.attack,
               v.loop
                  ? Math.min(v.cursor, a.length - v.cursor) / Math.min(a.length / 8, 48 * v.step)
                  : 1,
               (v.length - v.age) / (v.ending ?? v.release)
            );
            left[i] += (a[p] + (a[q] - a[p]) * f) * l * envelope;
            rightOut[i] += (b[p] + (b[q] - b[p]) * f) * r * envelope;
            v.cursor += v.step;
            if (v.cursor >= a.length) {
               if (v.loop) v.cursor %= a.length;
               else {
                  v.age = v.length;
                  break;
               }
            }
         }
      }
      clock += left.length;
      for (let i = voices.length - 1; i >= 0; i--)
         if (voices[i].age >= voices[i].length) voices.splice(i, 1);
      let peak = 0;
      for (const data of [left, rightOut])
         for (let i = 0; i < data.length; i++) {
            peak = Math.max(peak, Math.abs(data[i]));
            if (Math.abs(data[i]) > 0.85)
               data[i] =
                  Math.sign(data[i]) * (0.85 + 0.13 * Math.tanh((Math.abs(data[i]) - 0.85) / 0.13));
         }
      return peak;
   }
   return { enter, render, release, finish, warnings, active: () => voices.length };
}
