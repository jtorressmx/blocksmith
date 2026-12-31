import { apiUrl } from '../../api/space.ts';
import type { BlockSpec } from '../../../shared/block-mod.ts';
import type { Appearance, WorkshopModel } from '../../../shared/model-family.ts';
import {
   type Action,
   availableSounds,
   mixRate,
   soundEngine,
} from '../../../shared/sound-engine.ts';
import type { Recording } from '../../../shared/sound-schema.ts';
import type { Point } from '../../../shared/types.ts';
import { volume } from '../../preferences/volume.ts';
import { sampler } from '../environment/samples.ts';

type State = {
   status: 'idle' | 'loading' | 'playing' | 'paused';
   level: number;
   muted: boolean;
   spatial: boolean;
   warning: string;
   label?: string;
};
export type WorkshopAudio = ReturnType<typeof workshopAudio>;

/** Drive live playback with the hardware clock and a short queue of stereo buffers.
 * @param model Published snapshot shared with the scene.
 * @param direction Read the current camera direction without zoom or automatic framing.
 * @returns Local inspection transport and subscribable controls. Activation requires a user gesture.
 */
export function workshopAudio(model: WorkshopModel, direction: () => Point | undefined) {
   const listeners = new Set<() => void>();
   let state: State = {
      status: 'idle',
      level: volume().master,
      muted: volume().muted,
      spatial: true,
      warning: '',
   };
   let context: AudioContext | undefined,
      output: GainNode | undefined,
      engine: ReturnType<typeof soundEngine> | undefined;
   const resources = new Map<string, Recording>();
   const requests = new Map<string, Promise<void>>();
   let abort = new AbortController();
   let timer = 0,
      token = 0,
      scheduled = 0,
      origin = 0,
      offset = 0,
      rate = 1,
      ending = false;
   let current: Action | undefined;
   let material: ReturnType<typeof sampler> | undefined;
   let materialEnd = 0;
   let takeRate = 1,
      wait = 0;
   let prior: { time: number; rate: number } | undefined;
   let pump: (() => void) | undefined;
   /** Notify the control panel only on transport changes.
    * @param changes Updated player properties.
    * @returns Nothing.
    */
   function set(changes: Partial<State>) {
      state = { ...state, ...changes };
      if (context && output)
         output.gain.setTargetAtTime(state.muted ? 0 : state.level, context.currentTime, 0.006);
      for (const listener of listeners) listener();
   }
   /** Subscribe a view to playback control changes.
    * @param listener Receives no arguments.
    * @returns Subscription cleanup.
    */
   function subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
         listeners.delete(listener);
      };
   }
   /** Read the playhead without advancing from a render tick. No inputs.
    * @returns Unwrapped clip time in milliseconds.
    */
   function time() {
      if (prior && context && context.currentTime < origin)
         return offset - (origin - Math.max(prior.time, context.currentTime)) * 1000 * prior.rate;
      return !context || state.status === 'loading'
         ? offset
         : offset + Math.max(0, context.currentTime - origin) * 1000 * rate;
   }
   /** Release the active model or material preview and ramp down the outgoing node. No inputs.
    * @returns Nothing.
    */
   function stop() {
      token++;
      window.clearInterval(timer);
      window.clearTimeout(materialEnd);
      material?.stop();
      material = undefined;
      pump = undefined;
      if (context && output) {
         const node = output;
         node.gain.setTargetAtTime(0, context.currentTime, 0.003);
         window.setTimeout(() => node.disconnect(), 25);
      }
      output = undefined;
      engine = undefined;
      current = undefined;
      prior = undefined;
      set({ status: 'idle', label: undefined, warning: '' });
   }
   /** Connect each new voice to the same volume and mute controls.
    * @param ctx Workshop audio context resumed by a user gesture.
    * @returns Existing gain during transitions, or a fresh output.
    */
   function channel(ctx: AudioContext) {
      if (!output) {
         output = ctx.createGain();
         output.gain.value = 0;
         output.connect(ctx.destination);
      }
      return output;
   }
   /** Audition an installed Java step without requiring the local client for packaging.
    * @param version Exact installed Java version.
    * @param sound Selected native material group.
    * @returns Completion after starting playback, cancellation or a visible error.
    */
   async function footstep(version: string, sound: BlockSpec['sound']) {
      stop();
      const run = token;
      set({ status: 'loading' });
      let warning = 'No se pudo reproducir el paso. Revisa la salida de sonido.';
      try {
         const ctx = (context ??= new AudioContext());
         await ctx.resume();
         if (run !== token) return;
         const node = channel(ctx);
         node.gain.value = state.muted ? 0 : state.level;
         material = sampler(ctx, version, abort.signal, () => {
            warning =
               'Falta el sonido local de Java ' +
               version +
               '. Abre esa versión para escucharlo. Puedes exportar sin instalarla.';
         });
         const duration = await material.play(
            `block.${sound}.step`,
            node,
            1,
            6,
            () => run === token,
            1
         );
         if (run !== token) return;
         if (!duration) throw new Error(warning);
         set({ status: 'playing' });
         materialEnd = window.setTimeout(stop, duration * 1000);
      } catch {
         if (run === token) {
            stop();
            set({ warning });
         }
      }
   }
   /** Obtain one canonical PCM file. Concurrent requests share the same transfer.
    * @param id Content-addressed resource.
    * @returns Completion of decoding and caching.
    */
   function load(id: string) {
      if (resources.has(id)) return Promise.resolve();
      const existing = requests.get(id);
      if (existing) return existing;
      const { signal } = abort;
      const request = fetch(apiUrl('workshop-sound?id=' + id), { signal })
         .then(async (response) => {
            if (!response.ok) throw new Error();
            const bytes = await response.arrayBuffer();
            if (signal.aborted) return;
            const header = new DataView(bytes),
               count = header.getUint16(22, true);
            const samples = new Int16Array(bytes, 44);
            const channels = Array.from({ length: count }, (_, c) =>
               Float32Array.from(
                  { length: samples.length / count },
                  (_, i) => samples[i * count + c] / 32768
               )
            );
            resources.set(id, { channels, rate: header.getUint32(24, true) });
         })
         .finally(() => requests.delete(id));
      requests.set(id, request);
      return request;
   }
   /** Read one take for its waveform without starting or resuming Web Audio.
    * @param id Asset identifier of the selected take.
    * @returns Actual PCM or undefined when unavailable.
    */
   async function recording(id: string) {
      try {
         await load(id);
         return resources.get(id);
      } catch {
         return undefined;
      }
   }
   /** Start an explicit audition or hand the current mix to an incoming transition.
    * @param action Current clip, event, marker link or isolated sound.
    * @param selection Effective variant and state.
    * @param at Animation time in milliseconds.
    * @param speed Signed time multiplier.
    * @param launch Allow initial triggers. A manual seek disables them.
    * @returns Completion of activation, including a visible error on failure.
    */
   async function start(action: Action, selection: Appearance, at = 0, speed = 1, launch = true) {
      const transitioning = !!(action.fade && engine && state.status === 'playing');
      if (!transitioning) stop();
      const run = ++token;
      window.clearInterval(timer);
      current = action;
      prior = undefined;
      offset = at;
      rate = speed;
      ending = false;
      set({
         status: 'loading',
         warning: '',
         label: action.soundId ?? action.linkId ?? action.eventId ?? selection.stateId,
      });
      try {
         const ctx = (context ??= new AudioContext());
         const resumed = ctx.resume();
         const ids = new Set<string>();
         const candidates = availableSounds(model, selection)
            .filter(({ link }) => {
               if (action.linkId) return action.linkId === link.id;
               const t = link.trigger;
               return (
                  'stateId' in t ||
                  ('eventId' in t
                     ? action.eventId === t.eventId
                     : action.program?.clip.id === t.animationId ||
                       action.program?.layers.some((l) => l.clip.id === t.animationId))
               );
            })
            .map((v) => v.sound);
         for (const sound of action.soundId
            ? (model.sounds?.filter((s) => s.id === action.soundId) ?? [])
            : candidates) {
            for (const sample of [...sound.samples, ...(sound.layers ?? [])])
               ids.add(sample.assetId);
         }
         const [loaded] = await Promise.all([Promise.allSettled([...ids].map(load)), resumed]);
         if (run !== token) return;
         if (loaded.some((r) => r.status === 'rejected'))
            set({ warning: 'Hay muestras ausentes o dañadas.' });
         const node = channel(ctx);
         let primary = true;
         const mix = (engine ??= soundEngine(model, selection, resources, (p) => {
            if (!action.soundId || !primary) return;
            primary = false;
            takeRate = p.rate;
            wait = p.atMs;
         }));
         mix.enter(action, at, launch);
         let cursor = at;
         origin = scheduled = transitioning
            ? Math.max(scheduled, ctx.currentTime + 0.008)
            : ctx.currentTime + 0.018;
         const finite = action.program && (!action.repeat || action.singleCycle);
         const duration = action.program?.clip.durationMs ?? 0;
         const end = duration * (action.program?.clip.mode === 'pingPong' ? 2 : 1);
         let tail = 0;
         set({ status: 'playing' });
         /** Queue ahead independently of display refresh. Dropped time never emits a backlog.
          * @returns Nothing. No inputs.
          */
         function fill() {
            if (run !== token || state.status !== 'playing') return;
            if (scheduled < ctx.currentTime) {
               const lost = ctx.currentTime - scheduled;
               cursor += lost * 1000 * rate;
               scheduled = ctx.currentTime;
               if (lost > 0.12 && !ending) mix.enter(action, cursor, false);
            }
            while (scheduled < ctx.currentTime + 0.08) {
               if (!ending && finite && (rate > 0 ? cursor > end : cursor < 0)) {
                  mix.finish();
                  ending = true;
               }
               if (!ending && !action.program && !mix.active() && scheduled - origin > 5.1)
                  ending = true;
               if (ending && !mix.active()) {
                  if (ctx.currentTime >= scheduled) stop();
                  return;
               }
               const audio = ctx.createBuffer(2, 480, mixRate);
               mix.render(
                  audio.getChannelData(0),
                  audio.getChannelData(1),
                  cursor,
                  rate,
                  state.spatial ? direction() : undefined
               );
               if (mix.warnings.size && !state.warning) set({ warning: [...mix.warnings][0] });
               const source = ctx.createBufferSource();
               source.buffer = audio;
               source.connect(node);
               source.onended = () => source.disconnect();
               source.start(scheduled);
               cursor += 20 * rate;
               scheduled += 0.02;
               if (
                  !action.program &&
                  !mix.active() &&
                  ++tail > 3 &&
                  (action.soundId || action.linkId)
               )
                  ending = true;
            }
         }
         /** Fail closed if a later moving pose or hardware buffer becomes unavailable. No inputs.
          * @returns Nothing.
          */
         function queue() {
            try {
               fill();
            } catch {
               stop();
               set({ warning: 'No se pudo continuar la reproducción de audio.' });
            }
         }
         pump = queue;
         queue();
         if (run === token) timer = window.setInterval(queue, 20);
      } catch {
         if (run === token) {
            stop();
            set({ warning: 'No se pudo reproducir el audio. Revisa la salida de sonido.' });
         }
      }
   }
   /** Freeze model playback or cancel a one-shot material preview. No inputs.
    * @returns Nothing.
    */
   function pause() {
      if (state.status === 'loading' || material) {
         stop();
         return;
      }
      if (!context || state.status !== 'playing') return;
      set({ status: 'paused' });
      window.clearInterval(timer);
      void context.suspend().catch(stop);
   }
   /** Resume without re-triggering any marker or activation. No inputs.
    * @returns Nothing.
    */
   function resume() {
      if (state.status !== 'paused' || !context) return;
      set({ status: 'playing' });
      void context
         .resume()
         .then(() => {
            if (pump && state.status === 'playing') {
               window.clearInterval(timer);
               timer = window.setInterval(pump, 20);
               pump();
            }
         })
         .catch(stop);
   }
   /** Rebase the timeline where already queued sound ends.
    * @param next Signed speed multiplier.
    * @returns Nothing.
    */
   function speed(next: number) {
      if (context && engine) {
         prior = { time: origin, rate };
         offset += Math.max(0, scheduled - origin) * 1000 * rate;
         origin = scheduled;
      }
      rate = next;
   }
   /** Release the hardware clock and decoded resources when leaving the family. No inputs.
    * @returns Nothing.
    */
   function dispose() {
      stop();
      abort.abort();
      abort = new AbortController();
      resources.clear();
      requests.clear();
      void context?.close();
      context = undefined;
   }
   return {
      start,
      footstep,
      stop,
      pause,
      resume,
      time,
      progress: () => Math.max(0, time() - wait) * takeRate,
      recording,
      speed,
      dispose,
      subscribe,
      set,
      get: () => state,
      animation: () => current?.program?.clip.id,
   };
}
