import { MathUtils, type PerspectiveCamera, Vector3 } from 'three';

import type { Point } from '../../shared/types.ts';
import { type Action, getAutoJump } from '../bindings.ts';
import type { Footstep } from './footsteps.ts';
import { walker } from './walk.ts';
import type { World } from './world.ts';

export type Mode = 'orbit' | 'walk' | 'fly';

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
      mode = value;
      if (previous === 'orbit' && mode !== 'orbit') {
         reset(at);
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
      clear();
      camera.fov = 72;
      camera.updateProjectionMatrix();
      walk.place(mode === 'walk', at);
      camera.rotation.set(0, 0, 0, 'YXZ');
      if (mode === 'fly' && !at) {
         const { min, max } = world.space.bounds;
         camera.position.y += Math.max(1, (max.y - min.y) * 0.4);
         camera.rotation.x = -0.24;
      }
   }

   /**
    * Rotate without rolling or turning upside down.
    * @param dx Horizontal pointer displacement in pixels.
    * @param dy Vertical pointer displacement in pixels.
    * @returns Nothing.
    */
   function look(dx: number, dy: number) {
      camera.rotation.y -= dx * 0.0025;
      camera.rotation.x = MathUtils.clamp(camera.rotation.x - dy * 0.0025, -1.55, 1.55);
   }

   /**
    * Ease flight velocity or resolve grounded movement and secondary camera motion.
    * @param seconds Time elapsed since the previous frame.
    * @returns Whether another frame is needed.
    */
   function step(seconds: number) {
      if (mode === 'orbit') return false;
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

   /** Expose ground contact only during walking. No inputs.
    * @returns Active walker or undefined in orbit and flight.
    */
   function walking() {
      return mode === 'walk' ? walk : undefined;
   }

   return { enter, reset, clear, key, look, step, layer: walk.layer, walking };
}
