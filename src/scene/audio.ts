import type { PerspectiveCamera } from 'three';

import { effects, type SoundEvent } from '../../shared/sounds.ts';
import type { Build } from '../../shared/types.ts';
import clearing from '../art/clearing.ogg';
import { type Channel, channels, subscribeVolume, volume } from '../volume.ts';
import { blockSounds } from './blockSounds.ts';
import { type Climate, dayMinutes } from './climate.ts';
import { type Footstep, stepEvent } from './footsteps.ts';
import { sampler, smooth } from './samples.ts';
import type { Space } from './space.ts';

/** Connect a quiet, continuous outdoor recording to the background bus.
 * @param output Scene's background volume control.
 * @param wind Weather channel for the slower snowfall layer.
 * @param signal Aborted when this viewer closes.
 * @returns Completion after the loop starts or the request is cancelled.
 */
async function background(output: AudioNode, wind: AudioNode, signal: AbortSignal) {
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
   const breeze = context.createBufferSource();
   breeze.buffer = buffer;
   breeze.playbackRate.value = 0.54;
   breeze.loop = true;
   breeze.connect(wind);
   breeze.start();
}

/** Route independent category gains through one master and a soft peak limiter.
 * @param context Activated playback context owned by this view.
 * @param build Java version and block palette for the loaded project.
 * @param space Occupancy grid of the active build.
 * @param signal Aborted when the view closes.
 * @param warn Receives localized file availability messages.
 * @returns Controls for the current mix and weather.
 */
function mixer(
   context: AudioContext,
   build: Build,
   space: Space,
   signal: AbortSignal,
   warn: (message: string) => void
) {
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
   const samples = sampler(context, build.version, signal, warn);
   const blocks = blockSounds(space, build.palette, samples, inputs.blocks);
   const outdoors = context.createBiquadFilter();
   const cutoff = smooth(context, outdoors.frequency, 10000, 0.5);
   outdoors.connect(inputs.ambience);
   const gusts = context.createGain();
   gusts.connect(inputs.weather);
   const snow = smooth(context, gusts.gain, 0, 0.4);
   void background(outdoors, gusts, signal).catch(() => {
      if (!signal.aborted) warn('No se pudo cargar el sonido de ambiente.');
   });
   const rain = samples.repeat(effects.rain, inputs.weather, 8, (seconds) => seconds * 0.82);
   const thunder = samples.repeat(
      effects.thunder,
      inputs.weather,
      3,
      () => 12 + Math.random() * 24
   );

   /** Follow the sky and soften outdoor sounds beneath the visible roof.
    * @param climate Current time and precipitation settings.
    * @param sheltered Whether the camera is below a roof.
    * @returns Nothing.
    */
   function update(climate: Climate, sheltered: boolean) {
      const { minute, weather, intensity } = climate;
      const daylight = 0.5 - 0.5 * Math.cos((minute * 2 * Math.PI) / dayMinutes);
      cutoff(sheltered ? 1200 : 2600 + 7400 * daylight);
      const mix = volume();
      const amount =
         mix.muted || !mix.master || !mix.weather ? 0 : intensity * (sheltered ? 0.32 : 1);
      rain(weather === 'rain' ? amount : weather === 'thunder' ? amount * 1.25 : 0);
      thunder(weather === 'thunder' ? amount * 0.85 : 0);
      snow(weather === 'snow' ? amount : 0);
   }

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

   /** Drop delayed footfalls instead of replaying them after navigation has stopped.
    * @param event Material step or shallow water effect.
    * @param level Relative force of the stride or landing.
    * @returns Nothing.
    */
   function step(event: SoundEvent, level: number) {
      const deadline = performance.now() + 200;
      void samples.play(event, inputs.steps, level, 4, () => performance.now() < deadline);
   }

   apply();
   return { update, apply, step, blocks };
}

/** Start audio on user activation and follow the lifetime of the live viewport.
 * @param build Project snapshot with the version and palette for local effects.
 * @param space Indexed block positions in the viewer.
 * @param redraw Requests one frame without arguments to refresh active sources.
 * @param warn Receives a localized issue if the device or recording is unavailable.
 * @returns Visibility and cleanup controls independent of the WebGL frame loop.
 */
export function createAudio(
   build: Build,
   space: Space,
   redraw: () => void,
   warn: (message: string) => void
) {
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
            mix = mixer(context, build, space, signal, warn);
            redraw();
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
      redraw();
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

   /** Follow the listener and sky once the browser has granted playback.
    * @param climate Current scene clock and weather.
    * @param sheltered Whether precipitation is blocked at the camera.
    * @param camera Active viewpoint, including its world orientation.
    * @param maxY Top visible block layer or Infinity.
    * @returns Nothing.
    */
   function update(climate: Climate, sheltered: boolean, camera: PerspectiveCamera, maxY: number) {
      if (!mix) return;
      const settings = volume();
      mix.update(climate, sheltered);
      mix.blocks(camera, maxY, !settings.muted && settings.master > 0 && settings.blocks > 0);
   }

   /** Select footsteps from the actual ground contact, using soft grass beyond the model.
    * @param surface Palette index of the supporting block or -1 on the virtual floor.
    * @param level Stride or landing force.
    * @param water Whether the feet touch water.
    * @returns Nothing.
    */
   const step: Footstep = (surface, level, water) => {
      const settings = volume();
      if (!visible || !mix || settings.muted || !settings.master || !settings.steps) return;
      const event = water ? effects.wade : stepEvent(build.palette[surface] ?? 'grass_block');
      mix.step(event, level);
   };

   return { visibility, update, step, dispose };
}
