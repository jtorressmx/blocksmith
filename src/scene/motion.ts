import { MathUtils, type PerspectiveCamera, Vector3 } from 'three';

import type { Action } from '../bindings.ts';
import { walker } from './walk.ts';
import type { World } from './world.ts';

export type Mode = 'orbit' | 'walk' | 'fly';

/**
 * Simulate keyboard navigation independently of input events and render rate.
 * @param camera Viewpoint moved in place.
 * @param world Loaded project geometry.
 * @param states Palette identifiers for passable block classification.
 * @returns Entry, motion, pitch and clipping controls.
 */
export function motion(camera: PerspectiveCamera, world: World, states: string[]) {
   const walk = walker(camera.position, world.space, world.shapes, states);
   const direction = new Vector3();
   const keys = new Set<Action>();
   let jump = false;
   let mode: Mode = 'orbit';

   /**
    * Clear input after a focus or control change. Takes no inputs.
    * @returns Nothing.
    */
   function clear() {
      keys.clear();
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
    * Place a first-person camera at the south entrance or cede control to orbit.
    * @param value Requested camera mode.
    * @returns Nothing.
    */
   function enter(value: Mode) {
      clear();
      const previous = mode;
      mode = value;
      if (mode === 'orbit') return;
      camera.fov = 72;
      camera.updateProjectionMatrix();
      camera.rotation.reorder('YXZ');
      if (previous === 'orbit') {
         walk.place(mode === 'walk');
         camera.rotation.set(0, 0, 0, 'YXZ');
         if (mode === 'fly') {
            const bounds = world.space.bounds;
            camera.position.y += Math.max(1, (bounds.max.y - bounds.min.y) * 0.4);
            camera.rotation.x = -0.24;
         }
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
    * Use only the jump and crouch keys for vertical flight and walking posture changes.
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
      } else direction.applyAxisAngle(camera.up, camera.rotation.y);
      direction.normalize().multiplyScalar(speed * seconds);
      let falling = false;
      if (flying) camera.position.add(direction);
      else falling = walk.move(direction, seconds, jump, crouch);
      jump = false;
      return falling || direction.lengthSq() > 0;
   }

   return { enter, clear, key, look, step, layer: walk.layer };
}
