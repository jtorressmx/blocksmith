import type { PerspectiveCamera } from 'three';

import { effects, type InteractionEvent } from '../../../shared/sounds.ts';
import type { Build } from '../../../shared/types.ts';
import { type Channel, channels, subscribeVolume, volume } from '../../preferences/volume.ts';
import { blockSounds } from './blockSounds.ts';
import type { Climate } from './climate.ts';
import { type Footstep, stepEvent } from './footsteps.ts';
import { sampler, smooth } from './samples.ts';
import { inWater } from '../rendering/visibility.ts';
import type { World } from '../world.ts';

/** Route independent category gains through one master and a soft peak limiter.
 * @param context Activated playback context owned by this view.
 * @param build Java version for the loaded project.
 * @param world Occupancy grid and rendered shapes of the active build.
 * @param signal Aborted when the view closes.
 * @param warn Receives localized file availability messages.
 * @returns Controls for the current mix and weather.
 */
function mixer(
   context: AudioContext,
   build: Build,
   world: World,
   signal: AbortSignal,
   warn: (message: string) => void
) {
   const limiter = context.createDynamicsCompressor();
   limiter.threshold.value = -8;
   limiter.knee.value = 6;
   const master = context.createGain();
   master.gain.value = 0;
   const filter = context.createBiquadFilter();
   const open = context.sampleRate / 2;
   const hearing = smooth(context, filter.frequency, open, 0.09);
   master.connect(filter).connect(limiter).connect(context.destination);
   const inputs = {
      weather: context.createGain(),
      blocks: context.createGain(),
      entities: context.createGain(),
      steps: context.createGain(),
   } satisfies Record<Channel, GainNode>;
   for (const node of Object.values(inputs)) node.connect(master);
   const samples = sampler(context, build.version, signal, warn);
   const blocks = blockSounds(world.space, world.states, samples, inputs.blocks);
   const bubbles = samples.repeat(
      effects.underwater,
      inputs.blocks,
      1,
      (duration) => duration * 0.98
   );
   let immersed = false;
   let lastSplash = -Infinity;
   const rain = samples.repeat(effects.rain, inputs.weather, 8, (seconds) => seconds * 0.82);
   const thunder = samples.repeat(
      effects.thunder,
      inputs.weather,
      3,
      () => 12 + Math.random() * 24
   );

   /** Blend in underwater ambience and play transitions only when crossing the surface.
    * @param underwater Whether the camera lies below the rendered water line.
    * @param enabled Whether the block channel is audible.
    * @returns Nothing.
    */
   function immersion(underwater: boolean, enabled: boolean) {
      bubbles(underwater && enabled ? 0.8 : 0);
      hearing(underwater ? 820 : open);
      if (immersed === underwater) return;
      immersed = underwater;
      if (!enabled || context.currentTime - lastSplash < 0.45) return;
      lastSplash = context.currentTime;
      const event = underwater ? effects.enterWater : effects.leaveWater;
      samples.trigger(
         event,
         inputs.blocks,
         0.85,
         0.96 + Math.random() * 0.08,
         () => immersed === underwater
      );
   }

   /** Follow the visible sky, water and nearby blocks.
    * @param climate Current time and precipitation settings.
    * @param sheltered Whether the camera is below a roof.
    * @param camera Active viewpoint, including its world orientation.
    * @param maxY Top visible block layer or Infinity.
    * @returns Nothing.
    */
   function update(climate: Climate, sheltered: boolean, camera: PerspectiveCamera, maxY: number) {
      const { weather, intensity } = climate;
      const mix = volume();
      const enabled = !mix.muted && mix.master > 0 && mix.blocks > 0;
      const { x, y, z } = camera.position;
      immersion(inWater(world.space, world.shapes, x, y, z, maxY), enabled);
      blocks.update(camera, maxY, enabled);
      const amount =
         mix.muted || !mix.master || !mix.weather ? 0 : intensity * (sheltered ? 0.32 : 1);
      rain(weather === 'rain' ? amount : weather === 'thunder' ? amount * 1.25 : 0);
      thunder(weather === 'thunder' ? amount * 0.85 : 0);
   }

   /** Apply perceptual volume curves and keep the saved mix intact while muted. No inputs.
    * @returns Nothing.
    */
   function apply() {
      const mix = volume();
      if (mix.muted || !mix.master) samples.stop();
      for (const [key] of channels) {
         const node = key === 'master' ? master : inputs[key];
         const level = key === 'master' && mix.muted ? 0 : mix[key] ** 1.5;
         node.gain.setTargetAtTime(level, context.currentTime, 0.012);
      }
   }

   /** Transfer the existing mix to the visible geometry.
    * @param next Prepared world providing water, sound sources and states.
    * @returns Nothing.
    */
   function replace(next: World) {
      world = next;
      blocks.replace(next.space, next.states);
   }

   apply();
   return { update, apply, inputs, replace, trigger: samples.trigger, stop: samples.stop };
}

/** Start audio on user activation and follow the lifetime of the live viewport.
 * @param build Project snapshot with the version and palette for local effects.
 * @param world Indexed block positions and rendered shapes in the viewer.
 * @param redraw Requests one frame without arguments to refresh active sources.
 * @param warn Receives a localized issue if output or a local effect is unavailable.
 * @returns Playback, visibility and cleanup controls for the viewer.
 */
export function createAudio(
   build: Build,
   world: World,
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
            mix = mixer(context, build, world, signal, warn);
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
      else {
         mix?.stop();
         void context?.suspend().catch(unavailable);
      }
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
      if (visible) mix?.update(climate, sheltered, camera, maxY);
   }

   /** Route explicit block interactions and calls from existing figures through the scene mix.
    * @param event Java effect selected by the active interaction or nearby figure.
    * @param level Relative force or distance attenuation.
    * @param rate Playback speed for mechanisms and tuned notes.
    * @returns Nothing.
    */
   function play(event: InteractionEvent, level = 0.6, rate = 1) {
      const channel = event.startsWith('entity.') ? 'entities' : 'blocks';
      const settings = volume();
      if (!visible || !mix || settings.muted || !settings.master || !settings[channel]) return;
      mix.trigger(event, mix.inputs[channel], level, rate);
   }

   /** Play only footsteps with a resolved surface or water at the feet.
    * @param surface Palette index of the supporting block or -1 for water alone.
    * @param level Stride or landing force.
    * @param water Whether the feet touch water.
    * @returns Nothing.
    */
   const step: Footstep = (surface, level, water) => {
      const settings = volume();
      if (!visible || !mix || settings.muted || !settings.master || !settings.steps) return;
      const state = world.states[surface];
      if (!water && !state) return;
      mix.trigger(
         water ? effects.wade : stepEvent(state),
         mix.inputs.steps,
         level,
         0.96 + Math.random() * 0.08
      );
   };

   /** Retain audio permissions and decoded samples across same-version scene updates.
    * @param next Active project geometry.
    * @returns Nothing.
    */
   function replace(next: World) {
      world = next;
      mix?.replace(next);
   }

   return { visibility, update, step, play, replace, dispose };
}
