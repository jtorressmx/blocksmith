import clearing from '../art/clearing.ogg';
import { type Channel, channels, subscribeVolume, volume } from '../volume.ts';

/** Smooth transitions without queuing a new ramp on every render.
 * @param context Clock for this audio graph.
 * @param target Audio parameter to adjust.
 * @param initial Initial parameter value.
 * @param seconds Time constant of the exponential transition.
 * @returns A setter receiving the next target value.
 */
export function smooth(
   context: BaseAudioContext,
   target: AudioParam,
   initial: number,
   seconds: number
) {
   let current = initial;
   target.value = initial;
   return (next: number) => {
      if (next === current || (Math.abs(next - current) < 0.001 && next !== 0)) return;
      current = next;
      target.setTargetAtTime(next, context.currentTime, seconds);
   };
}

/** Connect a quiet, continuous outdoor recording to the background bus.
 * @param output Scene's background volume control.
 * @param signal Aborted when this viewer closes.
 * @returns Completion after the loop starts or the request is cancelled.
 */
async function background(output: GainNode, signal: AbortSignal) {
   const context = output.context;
   const response = await fetch(clearing, { signal });
   const buffer = await context.decodeAudioData(await response.arrayBuffer());
   if (signal.aborted) return;
   const source = context.createBufferSource();
   source.buffer = buffer;
   source.loop = true;
   const fade = context.createGain();
   const level = smooth(context, fade.gain, 0, 0.6);
   source.connect(fade).connect(output);
   source.start(0, Math.random() * buffer.duration);
   level(1);
}

/** Route independent category gains through one master and a soft peak limiter.
 * @param context Activated playback context owned by this view.
 * @returns The channel inputs and a callback that applies the latest saved levels.
 */
function mixer(context: AudioContext) {
   const limiter = context.createDynamicsCompressor();
   limiter.threshold.value = -8;
   limiter.knee.value = 6;
   const master = context.createGain();
   master.gain.value = 0;
   master.connect(limiter).connect(context.destination);
   const inputs = {
      ambience: context.createGain(),
      weather: context.createGain(),
      blocks: context.createGain(),
      steps: context.createGain(),
   } satisfies Record<Channel, GainNode>;
   for (const node of Object.values(inputs)) node.connect(master);

   /** Apply perceptual volume curves and keep the saved mix intact while muted. No inputs.
    * @returns Nothing.
    */
   function apply() {
      const mix = volume();
      for (const [key] of channels) {
         const node = key === 'master' ? master : inputs[key];
         const level = key === 'master' && mix.muted ? 0 : mix[key] ** 1.5;
         node.gain.setTargetAtTime(level, context.currentTime, 0.012);
      }
   }

   apply();
   return { inputs, apply };
}

/** Start audio on user activation and follow the lifetime of the live viewport.
 * @param warn Receives a localized issue if the device or recording is unavailable.
 * @returns Visibility and cleanup controls independent of the WebGL frame loop.
 */
export function createAudio(warn: (message: string) => void) {
   const events = new AbortController();
   const { signal } = events;
   let visible = false;
   let context: AudioContext | undefined;
   let mix: ReturnType<typeof mixer> | undefined;

   /** Report unavailable output only while this scene owns the controls. No inputs.
    * @returns Nothing.
    */
   function unavailable() {
      if (!signal.aborted) warn('No se pudo iniciar el sonido. Revisa la salida de audio.');
   }

   /** Unlock Web Audio after opening a project or interacting with a direct link. No inputs.
    * @returns Nothing.
    */
   function activate() {
      if (!visible || signal.aborted || context?.state === 'running') return;
      if (
         !context &&
         (navigator.userActivation?.hasBeenActive === false || volume().muted || !volume().master)
      )
         return;
      try {
         if (!context) {
            context = new AudioContext();
            mix = mixer(context);
            void background(mix.inputs.ambience, signal).catch(() => {
               if (!signal.aborted) warn('No se pudo cargar el sonido de ambiente.');
            });
         }
         void context.resume().catch(unavailable);
      } catch {
         unavailable();
      }
   }

   /** Pause all sources while hidden, including when using the layer guide.
    * @param next Whether the live viewport is visible.
    * @returns Nothing.
    */
   function visibility(next: boolean) {
      if (visible === next) return;
      visible = next;
      if (visible && context) void context.resume().catch(unavailable);
      else if (visible) activate();
      else void context?.suspend().catch(unavailable);
   }

   const unsubscribe = subscribeVolume(() => {
      mix?.apply();
      activate();
   });
   window.addEventListener('pointerdown', activate, { signal });
   window.addEventListener('keydown', activate, { signal });
   window.addEventListener('click', activate, { signal });

   /** Release the graph, outstanding requests and gesture listeners. No inputs.
    * @returns Nothing.
    */
   function dispose() {
      events.abort();
      unsubscribe();
      void context?.close().catch(unavailable);
   }

   return { visibility, dispose };
}
