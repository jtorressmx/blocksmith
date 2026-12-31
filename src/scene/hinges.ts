import { Vector3 } from 'three';

import { ChunkMesh } from './rendering/chunks.ts';
import type { Block } from './space.ts';
import type { World } from './world.ts';

const facing = new Map([
   ['north', [0, -1]],
   ['south', [0, 1]],
   ['east', [1, 0]],
   ['west', [-1, 0]],
]);

/** Move only the lid, latch or bell quads in their existing chunk buffers.
 * @param world Live scene with region meshes and state names.
 * @returns Gesture and frame handlers for short, reversible motions.
 */
export function hinges(world: World) {
   const active = new Map<
      string,
      { block: Block; axis: Vector3; pivot: Vector3; start: number; bell: boolean }
   >();
   const point = new Vector3();

   /** Start a bell swing or open a chest with its matching neighbor.
    * @param block Selected cell.
    * @returns Nothing.
    */
   function start(block: Block) {
      const [x, y, z, id] = block;
      const state = world.states[id];
      const bell = state.startsWith('minecraft:bell[');
      if (!bell && !state.includes('chest[')) return;
      const [dx, dz] = facing.get(/facing=(\w+)/.exec(state)?.[1] ?? '') ?? [0, -1];
      const axis = new Vector3(-dz, 0, dx);
      const back = bell ? 0 : 7 / 16;
      const pivot = new Vector3(x + 0.5 - dx * back, y + (bell ? 13 : 9) / 16, z + 0.5 - dz * back);
      const motion = { block, axis, pivot, start: performance.now(), bell };
      active.set([x, y, z].join(','), motion);
      const side = state.includes('type=left') ? 1 : state.includes('type=right') ? -1 : 0;
      if (!side) return;
      const a = x - dz * side,
         b = z + dx * side;
      const other = world.space.at(a, y, b);
      if (
         world.states[other] === state.replace(/type=\w+/, side === 1 ? 'type=right' : 'type=left')
      ) {
         active.set([a, y, b].join(','), { ...motion, block: [a, y, b, other] });
      }
   }

   /** Rotate from the original vertices so repeated gestures never accumulate drift. No inputs.
    * @returns Whether motion needs another rendered frame.
    */
   function animate() {
      if (!active.size) return false;
      const now = performance.now();
      for (const [key, { block, pivot, axis, start, bell }] of active) {
         const [x, y, z] = block;
         const t = Math.min(1, (now - start) / 1000);
         const lift = Math.min(1, t * 5, (1 - t) * 5);
         const angle = bell ? Math.sin(t * 27) * 0.48 * (1 - t) ** 2 : 1.25 * (1 - (1 - lift) ** 3);
         if (t === 1) active.delete(key);
         for (const mesh of world.chunks.root.children) {
            if (!(mesh instanceof ChunkMesh)) continue;
            point.set(x + 0.5, y + 0.5, z + 0.5);
            if (!mesh.geometry.boundingBox?.containsPoint(point)) continue;
            const { faces, owners } = mesh.surfaces;
            for (let i = 0; i < owners.length; i++) {
               if (!faces[i].moving) continue;
               const owner = owners[i];
               if (owner[0] !== x || owner[1] !== y || owner[2] !== z) continue;
               for (const [j, corner] of faces[i].corners.entries()) {
                  point.set(x + corner[0], y + corner[1], z + corner[2]);
                  if (angle) point.sub(pivot).applyAxisAngle(axis, angle).add(pivot);
                  mesh.moveVertex(i * 4 + j, point);
               }
            }
         }
      }
      return active.size > 0;
   }

   return { start, animate };
}
