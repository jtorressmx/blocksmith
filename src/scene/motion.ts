import { MathUtils, type PerspectiveCamera, Vector3 } from 'three';

import type { Point } from '../../shared/types.ts';
import { type Action, getAutoJump } from '../bindings.ts';
import type { Footstep } from './footsteps.ts';
import { walker } from './walk.ts';
import type { World } from './world.ts';

export type Mode = 'orbit' | 'walk' | 'fly';

const entrySeconds = 0.5;

/**
 * Simulate keyboard navigation independently of input events and render rate.
 * @param camera Viewpoint moved in place.
 * @param world Loaded project geometry.
 * @param onStep Receives supporting material index, force and water flag after ground travel.
 * @returns Entry, motion, pitch and clipping controls.
 */
export function motion(camera: PerspectiveCamera, world: World, onStep: Footstep) {
   const walk = walker(camera.position, world.space, world.shapes, onStep);
   const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
   const direction = new Vector3();
   const flight = new Vector3();
   const keys = new Set<Action>();
   let jump = false;
   let mode: Mode = 'orbit';
   let entry: { from: PerspectiveCamera; to: PerspectiveCamera; elapsed: number } | undefined;

   /**
    * Clear input after a focus or control change. Takes no inputs.
    * @returns Nothing.
    */
   function clear() {
      keys.clear();
      flight.setScalar(0);
      jump = false;
   }

   /**
    * Track logical movement actions and latch jump presses between frames.
    * @param action Movement bound to the input in the current mode.
    * @param down Whether pressed.
    * @returns Nothing.
    */
   function key(action: Action, down: boolean) {
      if (down) {
         if (mode === 'walk' && action === 'jump' && !keys.has(action)) jump = true;
         keys.add(action);
      } else keys.delete(action);
   }

   /**
    * Place a first-person camera at the current destination or cede control to orbit.
    * @param value Requested camera mode.
    * @param at Optional destination voxel.
    * @returns Nothing.
    */
   function enter(value: Mode, at?: Point) {
      const previous = mode;
      entry = undefined;
      mode = value;
      if (previous === 'orbit' && mode !== 'orbit') {
         const from = reduced.matches ? undefined : camera.clone();
         reset(at);
         if (from) entry = { from, to: camera.clone(), elapsed: 0 };
         return;
      }
      clear();
      if (mode === 'orbit') return;
      camera.fov = 72;
      camera.updateProjectionMatrix();
      camera.rotation.reorder('YXZ');
      if (mode === 'walk') walk.stand();
   }

   /** Place the walker or flight camera and clear momentum.
    * @param at Optional destination, defaulting to the southern approach.
    * @returns Nothing.
    */
   function reset(at?: Point) {
      entry = undefined;
      clear();
      camera.fov = 72;
      camera.updateProjectionMatrix();
      walk.place(mode === 'walk', at);
      camera.rotation.set(mode === 'fly' && !at ? -0.24 : 0, 0, 0, 'YXZ');
   }

   /**
    * Turn the destination during entry or the live view after arrival, without rolling.
    * @param dx Horizontal pointer displacement in pixels.
    * @param dy Vertical pointer displacement in pixels.
    * @returns Nothing.
    */
   function look(dx: number, dy: number) {
      const rotation = (entry?.to ?? camera).rotation;
      rotation.y -= dx * 0.0025;
      rotation.x = MathUtils.clamp(rotation.x - dy * 0.0025, -1.55, 1.55);
   }

   /**
    * Finish the camera approach before walking or flying above the world floor.
    * @param seconds Time elapsed since the previous frame.
    * @returns Whether another frame is needed.
    */
   function step(seconds: number) {
      if (mode === 'orbit') return false;
      if (entry) {
         const { from, to } = entry;
         entry.elapsed += seconds;
         const t = 1 - orbitWeight();
         camera.position.lerpVectors(from.position, to.position, t);
         camera.quaternion.slerpQuaternions(from.quaternion, to.quaternion, t);
         camera.fov = MathUtils.lerp(from.fov, to.fov, t * t);
         camera.updateProjectionMatrix();
         if (t < 1) return true;
         entry = undefined;
      }
      const flying = mode === 'fly';
      const crouch = keys.has('crouch');
      const speed = flying ? 7 : crouch ? 1.3 : keys.has('run') ? 7.4 : 4.3;
      direction.set(
         Number(keys.has('right')) - Number(keys.has('left')),
         0,
         Number(keys.has('back')) - Number(keys.has('forward'))
      );
      if (flying) {
         direction.applyQuaternion(camera.quaternion);
         direction.y += Number(keys.has('jump')) - Number(crouch);
         direction.normalize().multiplyScalar(speed);
         flight.lerp(direction, reduced.matches ? 1 : 1 - Math.exp(-20 * seconds));
         if (flight.lengthSq() < 0.0001) flight.setScalar(0);
         camera.position.addScaledVector(flight, seconds);
         const layers = world.space.layers;
         if (layers && camera.position.y < layers.minY) {
            camera.position.y = layers.minY;
            flight.y = 0;
         }
         return flight.lengthSq() > 0 || direction.lengthSq() > 0;
      }
      direction
         .applyAxisAngle(camera.up, camera.rotation.y)
         .normalize()
         .multiplyScalar(speed * seconds);
      const moving = walk.move(direction, seconds, jump, crouch, reduced.matches, getAutoJump());
      jump = false;
      return moving || direction.lengthSq() > 0;
   }

   /** Expose ground contact only after the walking camera has arrived. No inputs.
    * @returns Active walker or undefined in orbit and flight.
    */
   function walking() {
      return mode === 'walk' && !entry ? walk : undefined;
   }

   /** Ease the camera and horizon together during the approach. No inputs.
    * @returns One in orbit, decreasing to zero at the entrance.
    */
   function orbitWeight() {
      if (mode === 'orbit') return 1;
      if (!entry || reduced.matches) return 0;
      return 1 - MathUtils.smoothstep(entry.elapsed, 0, entrySeconds);
   }

   return { enter, reset, clear, key, look, step, layer: walk.layer, walking, orbitWeight };
}
