import { PerspectiveCamera, Vector3, WebGLRenderTarget } from 'three';

import type { Build, Point, Zone } from '../../shared/types.ts';
import { createAudio } from './audio.ts';
import { createClimate } from './climate.ts';
import { controls } from './controls.ts';
import type { DisplayMode } from './display.ts';
import { environment } from './environment.ts';
import { frameScheduler } from './frames.ts';
import { hinges } from './hinges.ts';
import { type Inspect, inspection } from './inspection.ts';
import { interactions } from './interactions.ts';
import { daylight } from './lightmap.ts';
import type { Mode } from './motion.ts';
import { precipitation } from './precipitation.ts';
import { createRenderer, loadWorld } from './world.ts';

export { thumbnail } from './preview.ts';
export type Scene = Awaited<ReturnType<typeof mountScene>>;

/**
 * Mount a read-only, on-demand WebGL viewer in a dedicated host.
 * @param host Element sized by the application layout.
 * @param build Project snapshot including palette and occupied cells.
 * @param display Selected lighting mode for this scene.
 * @param onInspect Receives a block state and coordinates or null when no block is selected.
 * @param onPause Called without arguments when first-person navigation pauses.
 * @param onSoundIssue Receives a localized audio availability warning.
 * @param onElevation Receives the feet layer on foot or camera layer in flight when it changes.
 * @param surroundings Optional exterior blocks drawn behind the selected zone.
 * @param onSelect Receives the clicked cell and returns whether it was used for map placement.
 * @param zone Optional map selection to frame before its first block appears.
 * @returns Pausable navigation, synchronized terrain and weather controls and a host disposer.
 */
export async function mountScene(
   host: HTMLElement,
   build: Build,
   display: DisplayMode,
   onInspect: Inspect,
   onPause: () => void,
   onSoundIssue: (message: string) => void,
   onElevation: (y: number) => void,
   onSelect: (at: Point) => boolean,
   surroundings?: Build,
   zone?: Zone
) {
   const [world, exterior] = await Promise.all([
      loadWorld(build, display, zone),
      surroundings && loadWorld(surroundings, 'unlit'),
   ]);
   const reference = exterior && new WebGLRenderTarget(1, 1);
   const renderer = createRenderer();
   const canvas = renderer.domElement;
   const lens = document.createElement('div');
   lens.className = 'focus-lens';
   lens.hidden = true;
   const center = new Vector3();
   let leavingZone: Vector3 | undefined;
   let located = false;
   canvas.style.cssText = 'display:block;width:100%;height:100%;';
   canvas.tabIndex = 0;
   canvas.setAttribute('aria-label', 'Vista 3D de ' + build.name);
   const camera = new PerspectiveCamera(38, 1, 0.025, 1000);
   const backdrop = environment(world.scene, world.space, reference?.texture);
   const particles = precipitation(world.scene, world.space, world.chunks.table.texture);
   const frames = frameScheduler(paint);
   const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
   const climate = createClimate(frames.request, reduced.matches);
   const emitters = world.shapes.some((shape) => shape.emission > 0);
   let visible = false;
   let viewChanged = true;
   const audio = createAudio(build, world, frames.request, onSoundIssue);
   const navigation = controls(canvas, camera, world, refresh, pause, activate, audio.step);
   const motion = hinges(world);
   const actions = interactions(world, audio, refresh);
   const picker = inspection(
      canvas,
      camera,
      world,
      world.states,
      navigation,
      onInspect,
      frames.inspect,
      (block) => {
         if (navigation.paused) return;
         actions.interact(block, navigation.walking()?.fits);
         if (!reduced.matches) motion.start(block);
      },
      onSelect
   );
   let maxY = Infinity;
   let requestedLayer = maxY;
   let elevation: number | undefined;
   let ambient: number | undefined;

   /** Interact once per keypress while the reticle is active. No inputs.
    * @returns Nothing.
    */
   function activate() {
      picker.activate();
   }

   /** Keep figure calls and playback active only while the scene can be heard. No inputs.
    * @returns Nothing.
    */
   function syncAudio() {
      const active = visible && !navigation.paused;
      audio.visibility(active);
      if (!active) {
         window.clearTimeout(ambient);
         ambient = undefined;
      } else if (ambient === undefined && world.figures.length) {
         ambient = window.setTimeout(call, 3500 + Math.random() * 5000);
      }
   }

   /** Silence first-person effects before handing focus to the pause menu. No inputs.
    * @returns Nothing.
    */
   function pause() {
      syncAudio();
      onPause();
   }

   /** Enter or resume the chosen camera mode and restore audio for the visible scene.
    * @param value Requested movement mode.
    * @returns Nothing.
    */
   function mode(value: Mode) {
      navigation.mode(value);
      syncAudio();
   }

   /** Capture the orbit and the center of an isolated zone before changing scenes. No inputs.
    * @returns The starting pose for the next journey.
    */
   function pose() {
      return { ...navigation.pose(), zone: exterior && world.bounds.getCenter(new Vector3()) };
   }

   /** Jump to a waypoint or reframe the orbit when changing zones.
    * @param at Optional map destination in project coordinates.
    * @param from Orbit captured before replacing a zone or the complete scene.
    * @returns Nothing.
    */
   function locate(at?: Point, from?: ReturnType<typeof pose>) {
      located = true;
      leavingZone = !at && !exterior ? from?.zone : undefined;
      navigation.visit(at, from);
   }

   /** Fade the zone surroundings during entry and exit without filtering the controls.
    * @returns Nothing. Removes the effect when the subject leaves the frame.
    */
   function updateFocus() {
      const progress = navigation.progress();
      if (exterior) backdrop.isolate(progress, renderer.getPixelRatio());
      if (progress === 1) leavingZone = undefined;
      lens.hidden = true;
      if (!leavingZone) return;
      center.copy(leavingZone);
      center.applyMatrix4(camera.matrixWorldInverse);
      if (center.z >= -camera.near) return;
      const radius = lastHeight * 0.36;
      center.applyMatrix4(camera.projectionMatrix);
      if (Math.abs(center.x) > 1 || Math.abs(center.y) > 1) return;
      lens.style.maskImage = `radial-gradient(circle at ${(1 + center.x) * 50}% ${(1 - center.y) * 50}%, transparent ${radius}px, black ${radius + lastHeight * 0.23}px)`;
      lens.style.opacity = String(1 - progress);
      lens.hidden = false;
   }

   /** Let one nearby, exposed figure call out between irregular pauses. No inputs.
    * @returns Nothing. Leaves the render scheduler asleep.
    */
   function call() {
      const nearby = world.figures.filter(
         ([x, y, z]) =>
            (maxY >= world.space.bounds.max.y - 1 || Math.floor(y) <= maxY) &&
            Math.hypot(x - camera.position.x, y - camera.position.y, z - camera.position.z) < 24
      );
      const figure = nearby[Math.floor(Math.random() * nearby.length)];
      if (figure) {
         const [x, y, z, index] = figure;
         const distance = Math.hypot(
            x - camera.position.x,
            y - camera.position.y,
            z - camera.position.z
         );
         audio.play(
            `entity.${world.states[index].slice(7)}.ambient`,
            0.36 * (1 - distance / 24),
            0.96 + Math.random() * 0.08
         );
      }
      ambient = window.setTimeout(call, 5500 + Math.random() * 10500);
   }

   /** Schedule navigation and picking for a changed view. Takes no inputs.
    * @returns Nothing.
    */
   function refresh() {
      viewChanged = true;
      frames.request();
   }

   /**
    * Synchronize the terrain cut, navigation, lighting and weather while skipping unchanged hover frames.
    * @param seconds Bounded interval since the preceding frame.
    * @param elapsed Active viewing seconds since the preceding frame.
    * @param dirty Whether scene changes or animations require a redraw.
    * @param inspect Whether a new pointer position requires picking.
    * @returns Whether navigation or the environment needs another frame.
    */
   function paint(seconds: number, elapsed: number, dirty: boolean, inspect: boolean) {
      if (!visible || !located) return false;
      const cameraChanged = viewChanged || requestedLayer !== maxY;
      if (requestedLayer !== maxY) {
         maxY = requestedLayer;
         world.layer(maxY);
         exterior?.layer(maxY);
         backdrop.layer(maxY);
         navigation.layer(maxY);
      }
      const moving = motion.animate();
      const checkSelection = viewChanged || inspect;
      if (viewChanged) {
         viewChanged = navigation.step(seconds);
         if (!navigation.paused) {
            const footing = navigation.walking()?.footing;
            actions.walk(footing, maxY);
            if (!navigation.orbit.enabled) {
               const y = Math.floor(footing ? footing.y + 0.0001 : camera.position.y);
               if (y !== elevation) {
                  elevation = y;
                  onElevation(y);
               }
            }
         }
         camera.updateMatrixWorld();
      }
      const selectionChanged = checkSelection && picker.update();
      if (!dirty && !selectionChanged) return false;
      const minute = climate.advance(elapsed);
      const conditions = climate.read();
      world.chunks.table.update(
         daylight(minute, conditions.weather, conditions.intensity),
         conditions.brightness,
         conditions.playing && emitters && !reduced.matches && !world.chunks.unlit.value
            ? elapsed
            : 0
      );
      backdrop.update(camera, navigation.orbitWeight(), minute, conditions);
      const falling = particles.update(camera, conditions, seconds, maxY);
      audio.update(conditions, particles.sheltered(camera.position, maxY), camera, maxY);
      const feedback = picker.animate(seconds);
      if (cameraChanged) updateFocus();
      if (reference && exterior && cameraChanged) {
         renderer.setRenderTarget(reference);
         renderer.render(exterior.scene, camera);
         renderer.setRenderTarget(null);
      }
      renderer.render(world.scene, camera);
      return moving || feedback || viewChanged || conditions.playing || falling;
   }

   let lastWidth = 0,
      lastHeight = 0;

   /**
    * Resize only when needed and resume playback even at an unchanged size. Takes no inputs.
    * @returns Nothing.
    */
   function resize() {
      const width = host.clientWidth;
      const height = host.clientHeight;
      const wasVisible = visible;
      visible = !document.hidden && width > 0 && height > 0;
      syncAudio();
      if (!visible) {
         frames.pause();
         return;
      }
      const ratio = Math.min(window.devicePixelRatio, 2, Math.sqrt(4_000_000 / (width * height)));
      if (width === lastWidth && height === lastHeight && ratio === renderer.getPixelRatio()) {
         if (!wasVisible) refresh();
         return;
      }
      lastWidth = width;
      lastHeight = height;
      renderer.setDrawingBufferSize(width, height, ratio);
      reference?.setSize(canvas.width, canvas.height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      navigation.resize();
      refresh();
   }

   /**
    * Toggle the unit grid below the model.
    * @param visible Desired grid visibility.
    * @returns Nothing.
    */
   function grid(visible: boolean) {
      backdrop.plane.visible = visible;
      frames.request();
   }

   /** Switch shading while preserving navigation, the current layer and the clock.
    * @param mode Requested lighting mode.
    * @returns Nothing.
    */
   function appearance(mode: DisplayMode) {
      world.appearance(mode);
      refresh();
   }

   /**
    * Slice the model horizontally, restoring the uncut terrain at the last layer.
    * @param height Highest visible Y coordinate, inclusive.
    * @returns Nothing.
    */
   function layer(height: number) {
      requestedLayer = height >= world.space.bounds.max.y - 1 ? Infinity : Math.floor(height);
      refresh();
   }

   /**
    * Stop input and redraws, release GPU resources and detach the canvas. Takes no inputs.
    * @returns Nothing.
    */
   function dispose() {
      frames.dispose();
      observer.disconnect();
      document.removeEventListener('visibilitychange', resize);
      canvas.removeEventListener('webglcontextrestored', refresh);
      window.clearTimeout(ambient);
      actions.dispose();
      audio.dispose();
      picker.dispose();
      navigation.dispose();
      particles.dispose();
      backdrop.dispose();
      reference?.dispose();
      exterior?.dispose();
      world.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      lens.remove();
   }

   const observer = new ResizeObserver(resize);
   host.append(canvas, lens);
   document.addEventListener('visibilitychange', resize);
   canvas.addEventListener('webglcontextrestored', refresh);
   observer.observe(host);
   resize();

   return {
      build,
      pose,
      appearance,
      climate,
      grid,
      layer,
      locate,
      dispose,
      reset: navigation.reset,
      mode,
      pause: navigation.pause,
      zoom: navigation.zoom,
   };
}
