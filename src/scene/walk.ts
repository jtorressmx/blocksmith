import { Box3, Vector3 } from 'three';

import type { Shape } from './palette.ts';
import type { Space } from './space.ts';

const eye = 1.62;
const radius = 0.28;
const headroom = 1.8;

/**
 * Approximate solid model extents, excluding fluids and passable foliage.
 * @param shapes Palette geometry.
 * @param states Matching namespaced state strings.
 * @returns Local collision boxes indexed by palette ID.
 */
function collisionBoxes(shapes: Shape[], states: string[]) {
   const boxes: (Box3 | null)[] = [];
   const vertex = new Vector3();
   for (const [id, shape] of shapes.entries()) {
      const state = states[id].split('[')[0];
      if (
         /(?:[:_])(?:water|lava|grass|torch|flower|vine|fern|sapling|fire|bush|carpet)$/.test(
            state
         ) ||
         !shape.faces.length
      ) {
         boxes.push(null);
         continue;
      }
      const bounds = new Box3();
      for (const face of shape.faces) {
         for (const point of face.corners) bounds.expandByPoint(vertex.fromArray(point));
      }
      bounds.min.clampScalar(0, 1);
      bounds.max.clampScalar(0, 1);
      boxes.push(bounds);
   }
   return boxes;
}

/**
 * Move a first-person camera on foot, with axis sliding, steps, jumps and a virtual ground plane.
 * @param position Camera eye position updated in place.
 * @param space Indexed project volume.
 * @param shapes Local model geometry.
 * @param states Corresponding block states.
 * @returns Walk placement and time-based movement controls.
 */
export function walker(position: Vector3, space: Space, shapes: Shape[], states: string[]) {
   const boxes = collisionBoxes(shapes, states);
   const ground = space.bounds.min.y;
   let velocity = 0;
   let ceiling = Infinity;

   /**
    * Test a standing body against nearby visible cells and the reference floor.
    * @param x Body center on X.
    * @param y Feet height.
    * @param z Body center on Z.
    * @returns Whether the body overlaps a solid.
    */
   function blocked(x: number, y: number, z: number) {
      if (y < ground - 0.0001) return true;
      for (let cy = Math.floor(y); cy <= Math.min(ceiling, y + headroom); cy++) {
         for (let cx = Math.floor(x - radius); cx <= x + radius; cx++) {
            for (let cz = Math.floor(z - radius); cz <= z + radius; cz++) {
               const box = boxes[space.at(cx, cy, cz)];
               if (
                  box &&
                  x + radius > cx + box.min.x &&
                  x - radius < cx + box.max.x &&
                  z + radius > cz + box.min.z &&
                  z - radius < cz + box.max.z &&
                  y + headroom > cy + box.min.y &&
                  y < cy + box.max.y - 0.0001
               )
                  return true;
            }
         }
      }
      return false;
   }

   /**
    * Start just outside the south facade with a clear approach. Takes no inputs.
    * @returns Nothing.
    */
   function place() {
      velocity = 0;
      const { min, max } = space.bounds;
      position.set((min.x + max.x) / 2, ground + eye, max.z + 3);
   }

   /**
    * Keep collisions aligned with the active model slice.
    * @param maxY Top visible layer.
    * @returns Nothing.
    */
   function layer(maxY: number) {
      ceiling = maxY;
   }

   /**
    * Advance over a short time step and land at the nearest unoccupied height.
    * @param delta Horizontal displacement in blocks.
    * @param seconds Elapsed time bounded by the frame scheduler.
    * @param jump Whether a jump was requested from rest.
    * @returns Whether gravity requires another frame.
    */
   function move(delta: Vector3, seconds: number, jump: boolean) {
      let feet = position.y - eye;
      if (blocked(position.x, feet, position.z)) {
         place();
         feet = ground;
      }
      const grounded = blocked(position.x, feet - 0.005, position.z);
      if (jump && grounded) velocity = 7.2;
      for (const axis of ['x', 'z'] as const) {
         if (!delta[axis]) continue;
         const before = position[axis];
         position[axis] += delta[axis];
         if (blocked(position.x, feet, position.z)) {
            if (grounded && !blocked(position.x, feet + 1, position.z)) feet += 1;
            else position[axis] = before;
         }
      }
      velocity = Math.max(-15, velocity - 18 * seconds);
      let step = velocity * seconds;
      if (blocked(position.x, feet + step, position.z)) {
         for (let i = 0; i < 12; i++) {
            step /= 2;
            if (!blocked(position.x, feet + step, position.z)) feet += step;
         }
         velocity = 0;
      } else {
         feet += step;
      }
      position.y = Math.max(ground, feet) + eye;
      return velocity !== 0;
   }

   return { place, layer, move };
}
