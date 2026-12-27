import { MathUtils, type PerspectiveCamera, Vector3 } from 'three';

import type { World } from './world.ts';
import { walker } from './walk.ts';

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
   const keys = new Set<string>();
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
    * Update a movement key and latch jump presses between frames.
    * @param code Physical key code.
    * @param down Whether pressed.
    * @returns Nothing.
    */
   function key(code: string, down: boolean) {
      if (down) {
         if (mode === 'walk' && code === 'Space' && !keys.has(code)) jump = true;
         keys.add(code);
      } else keys.delete(code);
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
    * Integrate diagonal-normalized travel with a separate free-flight path.
    * @param seconds Time elapsed since the previous frame.
    * @returns Whether another frame is needed.
    */
   function step(seconds: number) {
      if (mode === 'orbit') return false;
      const shift = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const flying = mode === 'fly';
      const speed = flying ? 7 : shift ? 7.4 : 4.3;
      direction.set(
         Number(keys.has('KeyD')) - Number(keys.has('KeyA')),
         0,
         Number(keys.has('KeyS')) - Number(keys.has('KeyW'))
      );
      if (flying) {
         direction.applyQuaternion(camera.quaternion);
         direction.y +=
            Number(keys.has('Space') || keys.has('KeyE')) - Number(shift || keys.has('KeyQ'));
      } else direction.applyAxisAngle(camera.up, camera.rotation.y);
      direction.normalize().multiplyScalar(speed * seconds);
      let falling = false;
      if (flying) camera.position.add(direction);
      else falling = walk.move(direction, seconds, jump);
      jump = false;
      return falling || direction.lengthSq() > 0;
   }

   return { enter, clear, key, look, step, layer: walk.layer };
}
