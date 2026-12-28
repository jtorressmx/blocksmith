import { MathUtils, type PerspectiveCamera, Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import type { Point } from '../../shared/types.ts';
import { actionsFor, keyCode } from '../bindings.ts';
import { frameOrbit } from './framing.ts';
import { type Mode, motion } from './motion.ts';
import type { World } from './world.ts';

const unlockCooldownMs = 1400;

/**
 * Combine drag, touch and wheel orbiting with pointer-locked first-person navigation.
 * @param canvas Interactive viewport.
 * @param camera Main perspective camera.
 * @param world Project geometry and occupancy.
 * @param redraw Callback receiving no inputs when the camera changes.
 * @param onPause Called without arguments when first-person navigation pauses.
 * @returns Camera controls, including a resumable pause, and an event cleanup function.
 */
export function controls(
   canvas: HTMLCanvasElement,
   camera: PerspectiveCamera,
   world: World,
   redraw: () => void,
   onPause: () => void
) {
   const orbit = new OrbitControls(camera, canvas);
   const travel = motion(camera, world);
   const events = new AbortController();
   const { signal } = events;
   const bookmark = new Vector3();
   let active: Mode = 'orbit';
   let paused = false;
   let locked = false;
   let retryAfter = 0;
   let retryTimer: number | undefined;
   let needsGesture = false;
   let fitted = true;
   orbit.minDistance = 0.1;
   orbit.addEventListener('change', redraw);

   /**
    * Allow custom orbit positions to survive viewport changes. Takes no inputs.
    * @returns Nothing.
    */
   function interact() {
      fitted = false;
   }

   /** Cancel recovery when input leaves the scene or capture succeeds. No inputs.
    * @returns Nothing.
    */
   function cancelRetry() {
      window.clearTimeout(retryTimer);
      retryTimer = undefined;
      needsGesture = false;
   }

   /** Cancel pending recovery and release only this viewport's pointer lock. No inputs.
    * @returns Nothing.
    */
   function release() {
      cancelRetry();
      locked = false;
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
    * Request mouse rotation and retry a temporary denial once after native Escape. No inputs.
    * @returns Completion after capture, fallback to drag or scheduling a retry.
    */
   async function capture() {
      cancelRetry();
      if (!canCapture() || document.pointerLockElement === canvas) return;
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
         } else canvas.style.cursor = 'grab';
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
         if (active === 'orbit') bookmark.copy(camera.position);
         active = value;
         orbit.enabled = value === 'orbit';
         travel.enter(value);
      }
      if (orbit.enabled) {
         release();
         canvas.style.cursor = 'grab';
         camera.position.copy(bookmark);
         camera.fov = 38;
         camera.updateProjectionMatrix();
         orbit.update();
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
    * @returns Whether the camera needs another animation frame.
    */
   function step(seconds: number) {
      return !paused && travel.step(seconds);
   }

   /**
    * Track the recovery window only after the browser releases a previously held lock. No inputs.
    * @returns Nothing.
    */
   function pointerLock() {
      const previous = locked;
      locked = document.pointerLockElement === canvas;
      if (locked) cancelRetry();
      else if (previous) {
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
      if (active === 'orbit' || paused || !locked) return;
      travel.look(event.movementX, event.movementY);
      redraw();
   }

   /**
    * Track gestures outside the viewport when mouse lock is unavailable.
    * @param event Starting pointer sample.
    * @returns Nothing.
    */
   function start(event: PointerEvent) {
      if (active !== 'orbit' && !paused && !locked) canvas.setPointerCapture(event.pointerId);
   }

   /** Retry an unavailable capture on a direct click outside the native cooldown.
    * @param event Click on the scene after pointer release.
    * @returns Nothing.
    */
   function retryCapture(event: PointerEvent) {
      if (event.pointerType === 'mouse' && !locked && retryTimer === undefined) void capture();
   }

   /**
    * Provide drag-to-look when pointer lock is unavailable.
    * @param event Captured pointer motion.
    * @returns Nothing.
    */
   function drag(event: PointerEvent) {
      if (active === 'orbit' || paused || locked || !canvas.hasPointerCapture(event.pointerId))
         return;
      travel.look(event.movementX, event.movementY);
      redraw();
   }

   /**
    * Let open dialogs and popovers handle Escape before pausing navigation.
    * @param event Keyboard press or release with current modifier state.
    * @returns Nothing.
    */
   function keyboard(event: KeyboardEvent) {
      if (active === 'orbit' || event.defaultPrevented) return;
      const code = keyCode(event.code, event.key);
      const down = event.type === 'keydown';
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
      for (const action of actions) travel.key(action, down);
      redraw();
   }

   /**
    * Restore a full-project view. Takes no inputs.
    * @returns Nothing.
    */
   function reset() {
      mode('orbit');
      orbit.target.copy(frameOrbit(camera, world.space.bounds));
      orbit.maxDistance = camera.far * 0.65;
      orbit.update();
      fitted = true;
      redraw();
   }

   /**
    * Refit the initial view after layout changes. Takes no inputs.
    * @returns Nothing.
    */
   function resize() {
      if (fitted && active === 'orbit') reset();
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
         fitted = false;
         orbit.update();
      } else {
         camera.fov = MathUtils.clamp(camera.fov / factor, 20, 100);
         camera.updateProjectionMatrix();
      }
      redraw();
   }

   /**
    * Orbit a selected voxel without changing camera orientation.
    * @param point Block coordinates.
    * @returns Nothing.
    */
   function focus(point: Point) {
      if (active !== 'orbit') return;
      fitted = false;
      camera.position.sub(orbit.target).clampLength(1, 9);
      orbit.target.fromArray(point).addScalar(0.5);
      camera.position.add(orbit.target);
      orbit.update();
      redraw();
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
   canvas.addEventListener('pointerdown', start, { signal });
   canvas.addEventListener('pointermove', drag, { signal });
   canvas.addEventListener('click', retryCapture, { signal });
   canvas.addEventListener('blur', travel.clear, { signal });
   canvas.addEventListener('blur', cancelRetry, { signal });
   window.addEventListener('blur', travel.clear, { signal });
   window.addEventListener('blur', cancelRetry, { signal });
   window.addEventListener('keydown', keyboard, { signal });
   window.addEventListener('keyup', keyboard, { signal });
   canvas.style.cursor = 'grab';
   reset();

   return {
      reset,
      mode,
      pause,
      resize,
      zoom,
      focus,
      dispose,
      orbit,
      step,
      layer: travel.layer,
   };
}
