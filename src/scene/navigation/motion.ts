import { MathUtils, type PerspectiveCamera, Vector3 } from 'three';

import type { Point } from '../../../shared/types.ts';
import { type Action, getAutoJump } from '../../preferences/bindings.ts';
import type { Footstep } from '../environment/footsteps.ts';
import { walker } from './walk.ts';
import type { World } from '../world.ts';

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
   let entry:
      | {
           from: PerspectiveCamera;
           to: PerspectiveCamera;
           elapsed: number;
           orbit?: { target: Vector3; from: Vector3; to: Vector3 };
        }
      | undefined;

   /** Ease from a captured viewpoint to the camera pose already set by navigation.
    * @param from Starting camera, independent of the live renderer.
    * @param pivot Orbit center and its previous position for a map journey.
    * @param pivot.target Mutable center owned by the orbit controls.
    * @param pivot.from Previous center in project coordinates.
    * @returns Nothing. Reduced motion keeps the destination immediately.
    */
   function approach(from: PerspectiveCamera, pivot?: { target: Vector3; from: Vector3 }) {
      entry = undefined;
      if (
         reduced.matches ||
         (pivot &&
            pivot.from.equals(pivot.target) &&
            camera.position.equals(from.position) &&
            camera.quaternion.equals(from.quaternion))
      )
         return;
      const orbit = pivot && { ...pivot, to: pivot.target.clone() };
      entry = { from, to: camera.clone(), elapsed: 0, orbit };
      camera.position.copy(from.position);
      camera.quaternion.copy(from.quaternion);
      camera.fov = from.fov;
      camera.updateProjectionMatrix();
      orbit?.target.copy(orbit.from);
   }

   /** Yield an unfinished orbit journey to manual camera input. No inputs.
    * @returns Nothing. First-person entry keeps its movement controls.
    */
   function interrupt() {
      if (mode === 'orbit') entry = undefined;
   }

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
         if (from) approach(from);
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
    * @param physics Whether the walking camera follows currents.
    * @returns Whether another frame is needed.
    */
   function step(seconds: number, physics: boolean) {
      if (entry) {
         const { from, to } = entry;
         entry.elapsed += seconds;
         const t = progress();
         const orbit = entry.orbit;
         orbit?.target.lerpVectors(orbit.from, orbit.to, t);
         camera.position.lerpVectors(from.position, to.position, t);
         camera.quaternion.slerpQuaternions(from.quaternion, to.quaternion, t);
         camera.fov = MathUtils.lerp(from.fov, to.fov, t * t);
         camera.updateProjectionMatrix();
         if (t < 1) return true;
         entry = undefined;
      }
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
      const moving = walk.move(
         direction,
         seconds,
         jump,
         crouch,
         reduced.matches,
         getAutoJump(),
         physics,
         keys.has('jump')
      );
      jump = false;
      return moving || direction.lengthSq() > 0;
   }

   /** Expose ground contact only after the walking camera has arrived. No inputs.
    * @returns Active walker or undefined in orbit and flight.
    */
   function walking() {
      return mode === 'walk' && !entry ? walk : undefined;
   }

   /** Retarget collisions and flight limits without interrupting input or a camera transition.
    * @param next Prepared world in the same project coordinate system.
    * @returns Nothing.
    */
   function replace(next: World) {
      world = next;
      walk.replace(next.space, next.shapes);
   }

   /** Sample the shared walk, flight and orbit transition curve. No inputs.
    * @returns Fraction of the camera journey completed.
    */
   function progress() {
      return !entry || reduced.matches ? 1 : MathUtils.smoothstep(entry.elapsed, 0, entrySeconds);
   }

   /** Ease the camera and horizon together during the approach. No inputs.
    * @returns One during orbit travel and zero on arrival in first person.
    */
   function orbitWeight() {
      if (mode === 'orbit') return entry?.orbit ? 1 : progress();
      return 1 - progress();
   }

   /** Remember the intended orbit when walking starts mid-transition. No inputs.
    * @returns The destination camera position, or undefined when there is no orbit trip.
    */
   function orbitDestination() {
      if (!entry?.orbit) return;
      entry.orbit.target.copy(entry.orbit.to);
      return entry.to.position;
   }

   return {
      approach,
      interrupt,
      enter,
      reset,
      clear,
      key,
      look,
      step,
      replace,
      layer: walk.layer,
      walking,
      orbitWeight,
      orbitDestination,
      progress,
   };
}
