import { antialiasing } from './rendering/antialias.ts';
import { solarShadows } from './rendering/shadows.ts';
import { PerspectiveCamera, Vector3, WebGLRenderTarget } from 'three';

import type { Build, Point, Zone } from '../../shared/types.ts';
import { createAudio } from './environment/audio.ts';
import { createClimate } from './environment/climate.ts';
import { ContextLostError } from './context.ts';
import { controls } from './navigation/controls.ts';
import { defaultBrightness, defaultGraphics, type Graphics, type DisplayMode } from './display.ts';
import { environment } from './environment/environment.ts';
import { frameScheduler } from './frames.ts';
import type { OrbitTarget } from './rendering/framing.ts';
import { hinges } from './hinges.ts';
import { type Inspect, inspection } from './inspection.ts';
import { interactions } from './interactions.ts';
import { type LightingWorker, lightingWorker } from './rendering/lighting.ts';
import { daylight } from './rendering/lightmap.ts';
import type { Mode } from './navigation/motion.ts';
import { ambientParticles } from './environment/particles.ts';
import { precipitation } from './environment/precipitation.ts';
import { assetSource, sameExterior } from './scope.ts';
import { uploadTerrain } from './rendering/upload.ts';
import { waterFlow } from './environment/water.ts';
import { createRenderer, loadWorld, type World } from './world.ts';

export { thumbnail } from './rendering/preview.ts';
export type Scene = Awaited<ReturnType<typeof mountScene>>;

type Model = { build: Build; surroundings?: Build; zone?: Zone; draft: boolean; segment: boolean };
type Background = { world: World; reference: WebGLRenderTarget; users: number };
type Source = { world: World; model: Model; background?: Background };

/** Retain the exterior and its light samples while only the isolated interior changes.
 * @param build Geometry outside the current selection.
 * @param display Initial lighting mode for a new exterior.
 * @param source Active view whose exterior may be shared.
 * @param signal Cancels loading when a newer batch arrives.
 * @param cut Initial layer cutoff for a newly allocated exterior.
 * @returns A leased background with an independent offscreen render target.
 */
async function backgroundFor(
   build: Build,
   display: DisplayMode,
   source: Source | undefined,
   signal: AbortSignal,
   cut: number
): Promise<Background> {
   if (
      source?.background &&
      source.model.surroundings &&
      sameExterior(source.model.surroundings, build)
   ) {
      source.background.users++;
      return source.background;
   }
   const worker = lightingWorker();
   const world = await loadWorld(build, display, {
      signal,
      worker,
      cut,
      source: source?.background?.world ?? source?.world,
   }).finally(worker.dispose);
   return { world, reference: new WebGLRenderTarget(1, 1), users: 1 };
}

/** Free a background after both the visible and retained views leave it.
 * @param background Leased exterior, absent for a full model.
 * @returns Nothing.
 */
function release(background?: Background) {
   if (!background || --background.users) return;
   background.reference.dispose();
   background.world.dispose();
}

/** Prepare both passes from the preceding view without replacing visible resources.
 * @param model Geometry to display.
 * @param model.build Main project or zone.
 * @param model.surroundings Noninteractive geometry outside the selection.
 * @param model.zone Optional selection in project coordinates.
 * @param model.draft Whether the geometry belongs exclusively to live flight.
 * @param model.segment Whether this is an accepted batch eligible for a reveal.
 * @param display Requested lighting mode.
 * @param signal Cancels a superseded or closed view.
 * @param worker Background light solver shared by successive models.
 * @param cut Initial inclusive layer cutoff or Infinity for the entire build.
 * @param source Previous view, when available.
 * @param source.world Interactive model to reuse, also covering the exterior on first entry.
 * @param source.model Previously displayed selection and geometry.
 * @param source.background Previously isolated background.
 * @returns Complete view resources including independent, disposable local simulations.
 */
async function prepare(
   model: Model,
   display: DisplayMode,
   signal: AbortSignal,
   worker: LightingWorker,
   cut = Infinity,
   source?: Source
) {
   const [main, context] = await Promise.allSettled([
      loadWorld(model.build, display, {
         zone: model.zone,
         signal,
         worker,
         cut,
         source: source?.world,
      }),
      model.surroundings && backgroundFor(model.surroundings, display, source, signal, cut),
   ]);
   if (main.status === 'rejected' || context.status === 'rejected' || signal.aborted) {
      if (main.status === 'fulfilled') main.value.dispose();
      if (context.status === 'fulfilled') release(context.value);
      if (main.status === 'rejected') throw main.reason;
      if (context.status === 'rejected') throw context.reason;
      signal.throwIfAborted();
   }
   const world = main.value;
   const background = context.value;
   const exterior = background?.world;
   const reference = background?.reference;
   const backdrop = environment(
      world.scene,
      world.space,
      world.chunks.shadows.uniforms,
      reference?.texture
   );
   const particles = precipitation(world.scene, world.space, world.chunks.table.texture);
   const effects = ambientParticles(world, model.build.release);
   const water = waterFlow(world.space, world.shapes, world.indices, model.zone);
   const emitters = world.shapes.some((shape) => shape.emission > 0);
   /** Release this view and its reference to any shared background. No inputs.
    * @returns Nothing.
    */
   function dispose() {
      effects.dispose();
      particles.dispose();
      backdrop.dispose();
      release(background);
      world.dispose();
   }

   return {
      model,
      world,
      background,
      exterior,
      reference,
      backdrop,
      particles,
      effects,
      water,
      emitters,
      dispose,
   };
}

/**
 * Keep the displayed cut interactive while staging a new project, proposal or selection.
 * @param host Element sized by the application layout.
 * @param model Initial scene inputs.
 * @param model.build Project snapshot including palette and occupied cells.
 * @param model.surroundings Optional exterior blocks drawn behind the selected zone.
 * @param model.zone Optional map selection to frame before its first block appears.
 * @param model.draft Whether the geometry belongs exclusively to live flight.
 * @param model.segment Whether the geometry arrived as a batch. Initial loads never animate.
 * @param display Selected lighting mode for this scene.
 * @param onInspect Receives a block state and coordinates or null when no block is selected.
 * @param onPause Called without arguments when first-person navigation pauses.
 * @param onSoundIssue Receives a localized audio availability warning.
 * @param onPosition Receives the occupied block at the feet or flight camera when it changes.
 * @param onSelect Receives the clicked cell and returns whether it was used for map placement.
 * @param clearFocus Release the active destination on an explicit orbit reset.
 * @param onFirstFrame Called once without arguments after drawing the initial model.
 * @param onRenderError Receives a drawing failure or an unrecovered graphics interruption.
 * @param signal Cancels the initial load when the host disappears or the requested model changes.
 * @returns First frame status, navigation, terrain and weather controls and a host disposer.
 */
export async function mountScene(
   host: HTMLElement,
   model: Model,
   display: DisplayMode,
   onInspect: Inspect,
   onPause: () => void,
   onSoundIssue: (message: string) => void,
   onPosition: (point: Point) => void,
   onSelect: (at: Point) => boolean,
   clearFocus: () => void,
   onFirstFrame: () => void,
   onRenderError: (error: Error) => void,
   signal: AbortSignal
) {
   let firstFrame = true;
   const worker = lightingWorker();
   let current = await prepare(model, display, signal, worker).catch((error: unknown) => {
      worker.dispose();
      throw error;
   });
   let { world, exterior, reference, backdrop, particles, emitters } = current;
   let saved: typeof current | undefined;
   let overview: typeof current | undefined;
   let destination: OrbitTarget | undefined;
   const camera = new PerspectiveCamera(38, 1, 0.025, 1000);
   let surface: ReturnType<typeof createRenderer> | undefined;
   try {
      signal.throwIfAborted();
      surface = createRenderer(false);
      const canvas = surface.domElement;
      const compiling = new AbortController();
      const interrupted = new Promise<never>((_, reject) => {
         const options = { signal: compiling.signal };
         canvas.addEventListener('webglcontextlost', () => reject(new ContextLostError()), options);
         signal.addEventListener('abort', () => reject(signal.reason), options);
      });
      try {
         await Promise.race([surface.compileAsync(world.scene, camera), interrupted]);
      } finally {
         compiling.abort();
      }
      await uploadTerrain(surface, exterior ? [world, exterior] : [world], signal);
      signal.throwIfAborted();
   } catch (error) {
      const lost = surface?.getContext().isContextLost();
      surface?.dispose();
      if (!lost) surface?.forceContextLoss();
      worker.dispose();
      current.dispose();
      if (lost) throw new ContextLostError();
      throw error;
   }
   const renderer = surface;
   const smoothing = antialiasing(renderer);
   const shadows = solarShadows(renderer);
   let graphics: Graphics = defaultGraphics;
   const canvas = renderer.domElement;
   const lens = document.createElement('div');
   lens.className = 'focus-lens';
   lens.hidden = true;
   const marker = document.createElement('div');
   marker.className = 'waypoint-marker';
   marker.hidden = true;
   const center = new Vector3();
   let leavingZone: Vector3 | undefined;
   let located = false;
   canvas.style.cssText = 'display:block;width:100%;height:100%;';
   canvas.tabIndex = 0;
   canvas.setAttribute('aria-label', 'Vista 3D de ' + model.build.name);
   const frames = frameScheduler(paint, () =>
      onRenderError(
         renderer.getContext().isContextLost()
            ? new ContextLostError()
            : new Error('No se pudo dibujar la vista 3D. Vuelve a intentarlo para reiniciarla.')
      )
   );
   let recoveryTimer: number | undefined;

   /** Give Three.js time to restore the context and preserve the current camera.
    * @param event Browser notification for this live canvas.
    * @returns Nothing. Only a persistent interruption requests a replacement renderer.
    */
   function contextLost(event: Event) {
      event.preventDefault();
      frames.pause();
      if (recoveryTimer !== undefined) return;
      recoveryTimer = window.setTimeout(() => {
         if (renderer.getContext().isContextLost()) onRenderError(new ContextLostError());
      }, 2500);
   }

   /** Redraw the active world once Three.js has rebuilt its WebGL state. No inputs.
    * @returns Nothing.
    */
   function contextRestored() {
      window.clearTimeout(recoveryTimer);
      recoveryTimer = undefined;
      shadows.clear();
      refresh();
   }
   const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
   let brightness = defaultBrightness;
   const climate = createClimate(frames.request, reduced.matches);
   let visible = false;
   let flying = false;
   let viewChanged = true;
   const audio = createAudio(model.build, world, frames.request, onSoundIssue);
   const navigation = controls(
      canvas,
      camera,
      world,
      refresh,
      pause,
      activate,
      audio.step,
      clearFocus
   );
   let motion = hinges(world);
   let actions = interactions(world, audio, refresh);
   const picker = inspection(
      canvas,
      camera,
      world,
      world.states,
      navigation,
      onInspect,
      frames.inspect,
      (block, slot) => {
         if (navigation.paused) return;
         actions.interact(block, navigation.walking()?.fits, slot);
         if (!reduced.matches) motion.start(block);
      },
      onSelect
   );
   let maxY = Infinity;
   let requestedLayer = maxY;
   let incomingLayer = maxY;
   let position: Point | undefined;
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
      const active = visible && !navigation.paused && (!current.model.draft || flying);
      audio.visibility(active);
      if (!active || !world.figures.length) {
         window.clearTimeout(ambient);
         ambient = undefined;
      } else if (ambient === undefined) {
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

   /** Apply any pending cut before placing the walker and restore audio for the visible scene.
    * @param value Requested movement mode.
    * @returns Nothing.
    */
   function mode(value: Mode) {
      if (value !== 'orbit' && requestedLayer !== maxY) navigation.layer(requestedLayer);
      flying = value === 'fly';
      if (current.model.draft && !flying) {
         canvas.style.opacity = '0';
         onInspect(null);
      }
      navigation.mode(value);
      syncAudio();
   }

   /** Capture the orbit and the center of an isolated zone before changing scenes. No inputs.
    * @returns The starting pose for the next journey.
    */
   function pose() {
      return { ...navigation.pose(), zone: exterior && world.bounds.getCenter(new Vector3()) };
   }

   /** Animate a waypoint visit or reframe the orbit when changing zones.
    * @param at Optional map destination or overhead preset.
    * @param from Orbit captured before replacing a zone or the complete scene.
    * @returns Nothing.
    */
   function locate(at?: OrbitTarget, from?: ReturnType<typeof pose>) {
      located = true;
      destination = at;
      leavingZone = !at && !exterior ? from?.zone : undefined;
      navigation.visit(at, from);
   }

   /** Prepare the destination and reframe the orbit when changing zones or terrain visibility.
    * @param next Complete incoming view.
    * @param next.build Project or selection in project coordinates.
    * @param next.zone Optional zone providing the frame for an empty selection.
    * @param next.surroundings Noninteractive exterior of the zone.
    * @param next.draft Whether to retain the saved world for an immediate return.
    * @param next.segment Whether the next view is a fresh batch eligible for a reveal.
    * @param target Optional explicit map destination or overhead preset.
    * @param signal Cancels work superseded by a newer update or disposal.
    * @returns Completion after activation, or cancellation if the view changed during loading.
    */
   async function update(next: Model, target: OrbitTarget | undefined, signal: AbortSignal) {
      signal.throwIfAborted();
      const previous = current.model;
      const travel =
         previous.zone?.id !== next.zone?.id || !!previous.build.world !== !!next.build.world;
      if (previous !== next) {
         const before = world.space;
         const states = world.states;
         const base = assetSource(next.build);
         const restore = next.draft
            ? undefined
            : [saved, overview].find(
                 (entry) =>
                    entry &&
                    assetSource(entry.model.build) === base &&
                    entry.model.zone?.id === next.zone?.id
              );
         const source = travel && overview?.model.build === base ? overview : current;
         const ready =
            restore ?? (await prepare(next, display, signal, worker, incomingLayer, source));
         try {
            if (!restore) {
               if (next.draft && next.segment && flying && !reduced.matches && !travel)
                  ready.world.chunks.reveal(before, states, ready.world.states);
               const pending = [ready.world];
               if (ready.exterior && ready.exterior !== exterior) pending.push(ready.exterior);
               await uploadTerrain(renderer, pending, signal);
            }
            signal.throwIfAborted();
         } catch (error) {
            if (!restore) ready.dispose();
            if (renderer.getContext().isContextLost()) throw new ContextLostError();
            throw error;
         }
         const from = travel && pose();
         const old = current;
         const keepFull =
            !previous.zone &&
            !previous.draft &&
            next.zone &&
            !next.draft &&
            previous.build === base &&
            maxY === Infinity &&
            old.world.chunks.pristine;
         const gridVisible = backdrop.plane.visible;
         current = ready;
         current.model = next;
         ({ world, exterior, reference, backdrop, particles, emitters } = current);
         reference?.setSize(canvas.width, canvas.height);
         backdrop.plane.visible = gridVisible;
         canvas.setAttribute('aria-label', 'Vista 3D de ' + next.build.name);
         world.appearance(display);
         exterior?.appearance(display);
         requestedLayer = incomingLayer;
         maxY = requestedLayer;
         world.layer(maxY);
         exterior?.layer(maxY);
         backdrop.layer(maxY);
         actions.dispose();
         motion = hinges(world);
         actions = interactions(world, audio, refresh);
         navigation.replace(world, maxY);
         audio.replace(world);
         picker.replace(world);
         syncAudio();
         if (!next.draft) {
            if (saved !== current) saved?.dispose();
            saved = undefined;
            if (overview === current || overview?.model.build !== base) {
               if (overview !== current) overview?.dispose();
               overview = undefined;
            }
         }
         if (!previous.draft && next.draft) saved = old;
         else if (keepFull) overview = old;
         else old.dispose();
         if (from) locate(target, from);
         refresh();
      }
      if (!located || destination !== target) locate(target);
   }

   /** Project the current destination and fade the zone surroundings during travel. No inputs.
    * @returns Nothing. Hides offscreen markers and clears completed transitions.
    */
   function updateFocus() {
      const progress = navigation.progress();
      marker.hidden = true;
      if (
         destination &&
         destination !== 'top' &&
         navigation.orbit.enabled &&
         destination[1] <= maxY &&
         progress === 1
      ) {
         center.fromArray(destination).addScalar(0.5).project(camera);
         if (Math.max(Math.abs(center.x), Math.abs(center.y), Math.abs(center.z)) <= 1) {
            marker.style.left = (1 + center.x) * 50 + '%';
            marker.style.top = (1 - center.y) * 50 + '%';
            marker.hidden = false;
         }
      }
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
         ([x, y, z, index]) =>
            world.states[index] !== 'entity:armor_stand' &&
            world.states[index] !== 'entity:minecart' &&
            !/^entity:(?:glow_)?item_frame(?:\[|$)/.test(world.states[index]) &&
            !world.states[index].startsWith('entity:workshop:') &&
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
    * Resize the drawing buffer only in a frame that will render its replacement pixels.
    * Synchronize the terrain cut, navigation, lighting and local physics while skipping unchanged hover frames.
    * @param seconds Bounded interval since the preceding frame.
    * @param elapsed Active viewing seconds since the preceding frame.
    * @param dirty Whether scene changes or animations require a redraw.
    * @param inspect Whether a new pointer position requires picking.
    * @returns Whether navigation or the environment needs another frame.
    */
   function paint(seconds: number, elapsed: number, dirty: boolean, inspect: boolean) {
      if (!visible || !located || (current.model.draft && !flying)) return false;
      if (recoveryTimer !== undefined || renderer.getContext().isContextLost()) return false;
      const conditions = climate.read();
      const full = requestedLayer >= world.space.bounds.max.y - 1;
      const delta = navigation.paused ? 0 : elapsed;
      const flow = current.water(delta, conditions.physics && full);
      world.chunks.water(flow.changed);
      if (flow.changed.length && navigation.walking()) viewChanged = true;
      const cameraChanged = viewChanged || requestedLayer !== maxY;
      if (requestedLayer !== maxY) {
         maxY = requestedLayer;
         world.layer(maxY);
         exterior?.layer(maxY);
         backdrop.layer(maxY);
         navigation.layer(maxY);
      }
      const moving = motion.animate();
      const revealing = world.chunks.animate(reduced.matches || !flying);
      const checkSelection = viewChanged || inspect || flow.changed.length > 0;
      if (viewChanged) {
         viewChanged = navigation.step(seconds, conditions.physics && full);
         if (!navigation.paused) {
            const footing = navigation.walking()?.footing;
            actions.walk(footing, maxY);
            if (!navigation.orbit.enabled) {
               const x = footing?.x ?? Math.floor(camera.position.x);
               const y = Math.floor(footing ? footing.y + 0.0001 : camera.position.y);
               const z = footing?.z ?? Math.floor(camera.position.z);
               if (!position || x !== position[0] || y !== position[1] || z !== position[2]) {
                  position = [x, y, z];
                  onPosition(position);
               }
            }
         }
         camera.updateMatrixWorld();
      }
      const selectionChanged = checkSelection && picker.update();
      if (!dirty && !selectionChanged && !pendingRatio && !flow.changed.length) return false;
      if (pendingRatio) {
         renderer.setDrawingBufferSize(lastWidth, lastHeight, pendingRatio);
         reference?.setSize(canvas.width, canvas.height);
         pendingRatio = 0;
      }
      const minute = climate.advance(elapsed);
      const sun = daylight(minute, conditions.weather, conditions.intensity);
      world.chunks.table.update(
         sun,
         brightness,
         conditions.playing && emitters && !reduced.matches && world.chunks.blockLight.value
            ? elapsed
            : 0
      );
      backdrop.update(camera, navigation.orbitWeight(), minute, conditions);
      const falling = particles.update(camera, conditions, seconds, maxY);
      const drifting = current.effects.update(
         camera.position,
         delta,
         full ? Infinity : maxY,
         conditions.physics
      );
      audio.update(conditions, particles.sheltered(camera.position, maxY), camera, maxY);
      const feedback = picker.animate(seconds);
      if (cameraChanged) updateFocus();
      const exteriorChanged =
         exterior &&
         display !== 'unlit' &&
         exterior.chunks.table.update(Math.round(sun * 255) / 255, brightness);
      if (reference && exterior && (cameraChanged || exteriorChanged)) {
         renderer.setRenderTarget(reference);
         renderer.render(exterior.scene, camera);
         renderer.setRenderTarget(null);
      }
      if (moving) world.chunks.shadows.dirty = true;
      shadows.update(world, graphics, { ...conditions, minute });
      smoothing.render(world.scene, camera, graphics.antialias);
      if (firstFrame) {
         if (renderer.getContext().isContextLost()) return false;
         firstFrame = false;
         onFirstFrame();
      }
      if (canvas.style.opacity) canvas.style.opacity = '';
      return (
         moving ||
         revealing ||
         feedback ||
         viewChanged ||
         conditions.playing ||
         falling ||
         (!navigation.paused && (drifting || flow.playing))
      );
   }

   let lastWidth = 0,
      lastHeight = 0,
      pendingRatio = 0;

   /**
    * Stage the latest viewport size and resume playback even at an unchanged size. Takes no inputs.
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
      const ratio =
         Math.min(window.devicePixelRatio, 2, Math.sqrt(4_000_000 / (width * height))) *
         graphics.scale;
      if (
         width === lastWidth &&
         height === lastHeight &&
         ratio === (pendingRatio || renderer.getPixelRatio())
      ) {
         if (!wasVisible) refresh();
         return;
      }
      lastWidth = width;
      lastHeight = height;
      pendingRatio = ratio;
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

   /** Apply lighting preferences while preserving navigation, the current layer and the clock.
    * @param mode Requested lighting mode.
    * @param gamma Global shadow brightness from zero to one.
    * @returns Nothing.
    */
   function appearance(mode: DisplayMode, gamma: number) {
      brightness = gamma;
      display = mode;
      world.appearance(mode);
      exterior?.appearance(mode);
      refresh();
   }

   /** Apply the local resolution, smoothing and solar shadow settings.
    * @param next Updated graphics preferences.
    * @returns Nothing.
    */
   function quality(next: Graphics) {
      graphics = next;
      resize();
      refresh();
   }

   /**
    * Stage a cutoff for the incoming build, applying it directly only to the matching view.
    * @param height Highest visible Y coordinate, inclusive, or Infinity to show every layer.
    * @param build Destination build, defaulting to the currently displayed model.
    * @returns Nothing.
    */
   function layer(height: number, build = current.model.build) {
      incomingLayer = Math.floor(height);
      requestedLayer = build === current.model.build ? incomingLayer : maxY;
      if (requestedLayer !== maxY) refresh();
   }

   /**
    * Stop input, lighting and redraws and release current and retained views. No inputs.
    * @returns Nothing.
    */
   function dispose() {
      worker.dispose();
      frames.dispose();
      observer.disconnect();
      document.removeEventListener('visibilitychange', resize);
      window.clearTimeout(recoveryTimer);
      canvas.removeEventListener('webglcontextlost', contextLost);
      canvas.removeEventListener('webglcontextrestored', contextRestored);
      window.clearTimeout(ambient);
      actions.dispose();
      audio.dispose();
      picker.dispose();
      navigation.dispose();
      current.dispose();
      saved?.dispose();
      overview?.dispose();
      smoothing.dispose();
      shadows.dispose();
      renderer.dispose();
      if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
      canvas.remove();
      lens.remove();
      marker.remove();
   }

   const observer = new ResizeObserver(resize);
   host.append(canvas, lens, marker);
   document.addEventListener('visibilitychange', resize);
   canvas.addEventListener('webglcontextlost', contextLost);
   canvas.addEventListener('webglcontextrestored', contextRestored);
   observer.observe(host);
   resize();

   return {
      /** Check whether a previous frame can stay visible after an update fails. No inputs.
       * @returns True once the scene has drawn its first frame.
       */
      get rendered() {
         return !firstFrame;
      },
      update,
      appearance,
      quality,
      supportsMSAA: smoothing.supportsMSAA,
      climate,
      grid,
      layer,
      dispose,
      reset: navigation.reset,
      mode,
      pause: navigation.pause,
      zoom: navigation.zoom,
   };
}
