import { MathUtils, MOUSE, type PerspectiveCamera, TOUCH, Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import { actionsFor, getBindings, keyCode } from '../../preferences/bindings.ts';
import { getSensitivity } from '../../preferences/mouse.ts';
import type { Footstep } from '../environment/footsteps.ts';
import { frameOrbit, frameWaypoint, type OrbitTarget } from '../rendering/framing.ts';
import { type Mode, motion } from './motion.ts';
import type { World } from '../world.ts';

const unlockCooldownMs = 1400;
type PointerMode = 'drag' | 'look' | 'locked';

/**
 * Combine drag, touch and wheel orbiting with pointer-locked first-person navigation.
 * @param canvas Interactive viewport.
 * @param camera Main perspective camera.
 * @param world Project geometry and occupancy.
 * @param redraw Callback receiving no inputs when the camera changes.
 * @param onPause Called without arguments when first-person navigation pauses.
 * @param activate Uses the current reticle target without arguments.
 * @param onStep Receives the supporting block index, stride force and water contact.
 * @param clearFocus Clear a saved destination so the project or zone can be reframed.
 * @returns Camera controls with layer-aware framing, a resumable pause and event cleanup.
 */
export function controls(
   canvas: HTMLCanvasElement,
   camera: PerspectiveCamera,
   world: World,
   redraw: () => void,
   onPause: () => void,
   activate: () => void,
   onStep: Footstep,
   clearFocus: () => void
) {
   const orbit = new OrbitControls(camera, canvas);
   const travel = motion(camera, world, onStep);
   const events = new AbortController();
   const { signal } = events;
   const bookmark = new Vector3();
   let active: Mode = 'orbit';
   let paused = false;
   let pointer: PointerMode = 'drag';
   let retryAfter = 0;
   let retryTimer: number | undefined;
   let needsGesture = false;
   let fitted = true;
   let focus: OrbitTarget | undefined;
   let frame = world.bounds;
   orbit.minDistance = 0.1;
   orbit.addEventListener('change', redraw);

   /**
    * Allow custom orbit positions to survive viewport changes. Takes no inputs.
    * @returns Nothing.
    */
   function interact() {
      travel.interrupt();
      fitted = false;
   }

   /** Keep the scene cursor and viewport controls aligned with mouse handling.
    * @param value Drag fallback, immediate viewport look or unrestricted pointer lock.
    * @returns Nothing.
    */
   function setPointer(value: PointerMode) {
      pointer = value;
      canvas.dataset.pointer = value;
      canvas.style.cursor = value === 'drag' ? 'grab' : 'none';
   }

   /** Cancel recovery when input leaves the scene or capture succeeds. No inputs.
    * @returns Nothing.
    */
   function cancelRetry() {
      window.clearTimeout(retryTimer);
      retryTimer = undefined;
      needsGesture = false;
   }

   /** Stop tracking an uncaptured mouse when the viewport loses focus. No inputs.
    * @returns Nothing.
    */
   function blur() {
      travel.clear();
      cancelRetry();
      if (pointer === 'look') setPointer('drag');
   }

   /** Cancel pending recovery and release only this viewport's pointer lock. No inputs.
    * @returns Nothing.
    */
   function release() {
      cancelRetry();
      setPointer('drag');
      if (document.pointerLockElement === canvas) document.exitPointerLock();
   }

   /** Check whether this viewport still owns first-person input. No inputs.
    * @returns True while its canvas is focused and navigation is active.
    */
   function canCapture() {
      return (
         !signal.aborted &&
         !paused &&
         !orbit.enabled &&
         document.hasFocus() &&
         document.activeElement === canvas
      );
   }

   /**
    * Allow immediate mouse look while restoring unrestricted rotation after Escape. No inputs.
    * @returns Completion after capture, fallback to drag or scheduling a retry.
    */
   async function capture() {
      cancelRetry();
      if (!canCapture() || document.pointerLockElement === canvas) return;
      setPointer('look');
      try {
         await canvas.requestPointerLock();
         if (!canCapture()) release();
      } catch (error) {
         if (!canCapture()) return;
         const remaining = retryAfter - performance.now();
         if (error instanceof DOMException && error.name === 'SecurityError' && remaining > 0) {
            retryTimer = window.setTimeout(capture, Math.ceil(remaining));
         } else if (
            error instanceof DOMException &&
            error.name === 'NotAllowedError' &&
            !navigator.userActivation.isActive
         ) {
            needsGesture = true;
         } else setPointer('drag');
      }
   }

   /**
    * Switch controls or resume an interrupted view without resetting its pose.
    * @param value Requested mode, including the current one to resume navigation.
    * @returns Nothing.
    */
   function mode(value: Mode) {
      if (active === value && !paused) return;
      paused = false;
      if (active !== value) {
         if (active === 'orbit') bookmark.copy(travel.orbitDestination() ?? camera.position);
         active = value;
         orbit.enabled = value === 'orbit';
         travel.enter(value, focus === 'top' ? undefined : focus);
      }
      if (orbit.enabled) {
         const from = camera.clone();
         release();
         camera.position.copy(bookmark);
         camera.fov = 38;
         camera.updateProjectionMatrix();
         orbit.update();
         travel.approach(from);
      } else {
         canvas.focus({ preventScroll: true });
         void capture();
      }
      redraw();
   }

   /**
    * Freeze navigation and hand the pointer to the pause menu. Takes no inputs.
    * @returns Nothing.
    */
   function pause() {
      if (active === 'orbit' || paused) return;
      paused = true;
      travel.clear();
      release();
      onPause();
   }

   /** Advance navigation only while the menu is closed.
    * @param seconds Simulation time since the previous frame.
    * @param physics Whether walking responds to water currents.
    * @returns Whether the camera needs another animation frame.
    */
   function step(seconds: number, physics: boolean) {
      return !paused && travel.step(seconds, physics);
   }

   /**
    * Track the recovery window only after the browser releases a previously held lock. No inputs.
    * @returns Nothing.
    */
   function pointerLock() {
      if (document.pointerLockElement === canvas) {
         cancelRetry();
         setPointer('locked');
      } else if (pointer === 'locked') {
         retryAfter = performance.now() + unlockCooldownMs;
         pause();
      }
   }

   /**
    * Look with raw mouse motion while locked.
    * @param event Mouse movement relative to the previous sample.
    * @returns Nothing.
    */
   function mouse(event: MouseEvent) {
      if (active === 'orbit' || paused || pointer !== 'locked') return;
      const speed = getSensitivity().look / 100;
      travel.look(event.movementX * speed, event.movementY * speed);
      redraw();
   }

   /**
    * Track gestures outside the viewport when mouse lock is unavailable.
    * @param event Starting pointer sample.
    * @returns Nothing.
    */
   function start(event: PointerEvent) {
      if (active === 'orbit') {
         orbit.rotateSpeed = event.pointerType === 'mouse' ? getSensitivity().orbit / 100 : 1;
         return;
      }
      if (!paused && pointer !== 'locked') canvas.setPointerCapture(event.pointerId);
   }

   /** Retry an unavailable capture on a direct click outside the native cooldown.
    * @param event Click on the scene after pointer release.
    * @returns Nothing.
    */
   function retryCapture(event: PointerEvent) {
      if (event.pointerType === 'mouse' && pointer !== 'locked' && retryTimer === undefined)
         void capture();
   }

   /**
    * Follow the mouse during lock recovery and retain drag controls for touch and denials.
    * @param event Pointer movement over the scene or captured by a drag.
    * @returns Nothing.
    */
   function movePointer(event: PointerEvent) {
      if (active === 'orbit' || paused || pointer === 'locked') return;
      const look = pointer === 'look' && event.pointerType === 'mouse';
      if (!look && !canvas.hasPointerCapture(event.pointerId)) return;
      const speed = event.pointerType === 'mouse' ? getSensitivity().look / 100 : 1;
      travel.look(event.movementX * speed, event.movementY * speed);
      redraw();
   }

   /**
    * Handle reset, interaction and movement keys, leaving menus their own input.
    * @param event Keyboard press or release with current modifier state.
    * @returns Nothing.
    */
   function keyboard(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return;
      const code = keyCode(event.code, event.key);
      const down = event.type === 'keydown';
      if (code === getBindings().reset) {
         if (
            !down ||
            paused ||
            (event.altKey && code !== 'Alt') ||
            (event.ctrlKey && code !== 'Control') ||
            (event.shiftKey && code !== 'Shift') ||
            event.metaKey ||
            !canvas.getClientRects().length ||
            document.querySelector('dialog[open], :popover-open') ||
            (event.target instanceof HTMLElement &&
               (event.target.closest('input, textarea, select, [contenteditable]') ||
                  (['Enter', 'NumpadEnter', 'Space'].includes(code) &&
                     event.target.closest('button, a, summary'))))
         )
            return;
         event.preventDefault();
         if (!event.repeat) restore();
         return;
      }
      if (active === 'orbit') return;
      if (code === 'Escape') {
         if (!down) return;
         if (event.repeat) return event.preventDefault();
         if (paused || document.querySelector('dialog[open], :popover-open')) return;
         event.preventDefault();
         pause();
         return;
      }
      if (paused) return;
      const actions = actionsFor(active, code);
      if (!actions.length) return;
      if (
         down &&
         ((event.altKey && !actionsFor(active, 'Alt').length) ||
            event.metaKey ||
            (event.ctrlKey && !actionsFor(active, 'Control').length) ||
            (event.target instanceof HTMLElement &&
               event.target !== canvas &&
               event.target !== document.body))
      )
         return;
      if (
         !down &&
         ((event.altKey && code === 'Alt') ||
            (event.shiftKey && code === 'Shift') ||
            (event.ctrlKey && code === 'Control'))
      )
         return;
      event.preventDefault();
      if (needsGesture && down && !event.repeat) void capture();
      for (const action of actions) {
         if (action === 'interact') {
            if (down && !event.repeat) activate();
         } else travel.key(action, down);
      }
      redraw();
   }

   /**
    * Refit the visible orbit or return to the current first-person waypoint. Takes no inputs.
    * @returns Nothing.
    */
   function reset() {
      if (active === 'orbit') {
         travel.interrupt();
         orbit.target.copy(frameOrbit(camera, frame, canvas.clientHeight, focus === 'top'));
         if (world.space.buried && frame === world.bounds && focus !== 'top') {
            camera.position.lerp(orbit.target, 0.21);
         }
         orbit.maxDistance = camera.far * 0.65;
         orbit.update();
         fitted = true;
      } else {
         travel.reset(focus === 'top' ? undefined : focus);
         if (!paused) canvas.focus({ preventScroll: true });
      }
      redraw();
   }

   /**
    * Refit after layout changes unless the header is returning during a first-person exit. Takes no inputs.
    * @returns Nothing.
    */
   function resize() {
      if (fitted && active === 'orbit' && travel.orbitWeight() === 1) reset();
   }

   /** Follow visible floors while preserving a hand-positioned orbit.
    * @param ceiling Highest visible block or Infinity for the full scene with figures.
    * @returns Nothing.
    */
   function layer(ceiling: number) {
      travel.layer(ceiling);
      const next = ceiling === Infinity ? world.bounds : world.space.visibleBounds(ceiling);
      if (frame === next) return;
      frame = next;
      resize();
   }

   /** Keep camera, controls and pointer capture when a different model occupies the same view.
    * @param next Prepared project or isolated zone.
    * @param ceiling Highest visible block layer or Infinity for the full model.
    * @returns Nothing. Updated bounds apply to the next explicit reset.
    */
   function replace(next: World, ceiling: number) {
      world = next;
      travel.replace(next);
      travel.layer(ceiling);
      frame = ceiling === Infinity ? next.bounds : next.space.visibleBounds(ceiling);
      const far =
         2 * Math.max(camera.position.distanceTo(frame.min), camera.position.distanceTo(frame.max));
      if (far > camera.far) {
         camera.far = far;
         orbit.maxDistance = far * 0.65;
         camera.updateProjectionMatrix();
      }
   }

   /**
    * Move along the orbital radius, or adjust first-person field of view.
    * @param factor Positive magnification, above one to move closer.
    * @returns Nothing.
    */
   function zoom(factor: number) {
      if (paused || !(factor > 0)) return;
      if (active === 'orbit') {
         camera.position.sub(orbit.target).divideScalar(factor).add(orbit.target);
         interact();
         orbit.update();
      } else {
         camera.fov = MathUtils.clamp(camera.fov / factor, 20, 100);
         camera.updateProjectionMatrix();
      }
      redraw();
   }

   /** Capture the current orbit for a journey across scene replacements. No inputs.
    * @returns Independent copies of the camera and orbit center.
    */
   function pose() {
      return { camera: camera.clone(), target: orbit.target.clone() };
   }

   /** Animate the orbit to a waypoint or fit the current model from above or at an angle.
    * @param point Destination in project coordinates, overhead preset or default framing.
    * @param from Previous camera pose, including an interrupted journey.
    * @returns Nothing.
    */
   function visit(point?: OrbitTarget, from = pose()) {
      focus = point;
      const overhead = point === 'top';
      orbit.enableRotate = !overhead;
      orbit.mouseButtons.LEFT = overhead ? MOUSE.PAN : MOUSE.ROTATE;
      orbit.touches.ONE = overhead ? TOUCH.PAN : TOUCH.ROTATE;
      if (active !== 'orbit') return;
      if (point && !overhead) {
         interact();
         orbit.target.fromArray(point).addScalar(0.5);
         frameWaypoint(camera, orbit.target, world.space.at);
         orbit.update();
      } else reset();
      travel.approach(from.camera, { target: orbit.target, from: from.target });
      redraw();
   }

   /** Reframe the orbit smoothly or restore the current first-person entrance. No inputs.
    * @returns Nothing.
    */
   function restore() {
      if (active !== 'orbit') reset();
      else if (focus) clearFocus();
      else visit();
   }

   /**
    * Release pointer lock and every registered listener. Takes no inputs.
    * @returns Nothing.
    */
   function dispose() {
      events.abort();
      release();
      orbit.removeEventListener('change', redraw);
      orbit.removeEventListener('start', interact);
      orbit.dispose();
   }

   orbit.addEventListener('start', interact);
   document.addEventListener('pointerlockchange', pointerLock, { signal });
   document.addEventListener('mousemove', mouse, { signal });
   canvas.addEventListener('contextmenu', (event) => event.preventDefault(), { signal });
   canvas.addEventListener('pointerdown', start, { signal });
   canvas.addEventListener('pointermove', movePointer, { signal });
   canvas.addEventListener('click', retryCapture, { signal });
   canvas.addEventListener('blur', blur, { signal });
   window.addEventListener('blur', blur, { signal });
   window.addEventListener('keydown', keyboard, { signal });
   window.addEventListener('keyup', keyboard, { signal });
   setPointer('drag');
   reset();

   return {
      reset: restore,
      mode,
      replace,
      pause,
      resize,
      zoom,
      pose,
      visit,
      dispose,
      orbit,
      orbitWeight: travel.orbitWeight,
      progress: travel.progress,
      step,
      /** Report whether the menu has suspended first-person input. No inputs.
       * @returns True until navigation resumes or returns to orbit.
       */
      get paused() {
         return paused;
      },
      walking: travel.walking,
      layer,
   };
}
