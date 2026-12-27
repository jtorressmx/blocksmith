import { Box3, Vector3 } from 'three';

import type { Shape } from './palette.ts';
import type { Space } from './space.ts';

const standing = { eye: 1.62, height: 1.8 };
const crouched = { eye: 1.27, height: 1.5 };
const radius = 0.28;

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
 * Move a first-person camera on foot with posture-dependent collisions and a virtual floor.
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
   let posture = standing;

   /**
    * Test the body against nearby visible cells and the reference floor.
    * @param x Body center on X.
    * @param y Feet height.
    * @param z Body center on Z.
    * @param headroom Required clearance, defaulting to the current posture.
    * @returns Whether the body overlaps a solid.
    */
   function blocked(x: number, y: number, z: number, headroom = posture.height) {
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
    * Start standing on a clear southern terrace or outside the facade when none exists.
    * @param grounded Whether to search for a walkable entrance.
    * @returns Nothing.
    */
   function place(grounded = true) {
      velocity = 0;
      posture = standing;
      const { min, max } = space.bounds;
      position.set((min.x + max.x) / 2, ground + posture.eye, max.z + 3);
      if (!grounded) return;
      const x = Math.floor(position.x);
      for (let z = max.z - 1; z >= Math.max(min.z, max.z - 4); z--) {
         for (let y = ground + 1; y <= Math.min(ground + 3, ceiling); y++) {
            const support = boxes[space.at(x, y, z)];
            if (!support || !boxes[space.at(x, y, z - 1)]) continue;
            const feet = y + support.max.y;
            if (blocked(x + 0.5, feet, z + 0.5)) continue;
            position.set(x + 0.5, feet + posture.eye, z + 0.5);
            return;
         }
      }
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
    * Change stance without moving the feet, then advance and resolve collisions.
    * @param delta Horizontal displacement in blocks.
    * @param seconds Elapsed time bounded by the frame scheduler.
    * @param jump Whether a jump was requested from rest.
    * @param crouch Whether to stay low even with room to stand.
    * @returns Whether gravity requires another frame.
    */
   function move(delta: Vector3, seconds: number, jump: boolean, crouch: boolean) {
      let feet = position.y - posture.eye;
      if (crouch) posture = crouched;
      else if (posture === crouched && !blocked(position.x, feet, position.z, standing.height))
         posture = standing;
      if (blocked(position.x, feet, position.z)) {
         place();
         feet = position.y - posture.eye;
      }
      const grounded = blocked(position.x, feet - 0.005, position.z);
      if (jump && grounded) velocity = 7.2;
      const stepLimit = feet + 1.0625;
      for (const axis of ['x', 'z'] as const) {
         if (!delta[axis]) continue;
         const before = position[axis];
         position[axis] += delta[axis];
         if (blocked(position.x, feet, position.z)) {
            if (grounded && !jump && !blocked(position.x, stepLimit, position.z)) {
               let lower = feet;
               let upper = stepLimit;
               for (let i = 0; i < 12; i++) {
                  const test = (lower + upper) / 2;
                  if (blocked(position.x, test, position.z)) lower = test;
                  else upper = test;
               }
               feet = upper;
            } else position[axis] = before;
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
      position.y = Math.max(ground, feet) + posture.eye;
      return velocity !== 0;
   }

   return { place, layer, move };
}
