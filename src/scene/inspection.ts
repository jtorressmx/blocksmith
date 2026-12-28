import {
   Box3,
   BoxGeometry,
   EdgesGeometry,
   LineBasicMaterial,
   LineSegments,
   type PerspectiveCamera,
   Raycaster,
   Vector2,
   Vector3,
} from 'three';

import type { Point } from '../../shared/types.ts';
import { ChunkMesh } from './chunks.ts';
import type { controls } from './controls.ts';
import { blockOffset } from './offset.ts';
import type { Block } from './space.ts';
import type { World } from './world.ts';

export type Inspection = { state: string; position: Point };
export type Inspect = (block: Inspection | null) => void;

/**
 * Resolve hovered triangles back to voxel owners and allow orbit focus by double click.
 * @param canvas Viewer event surface.
 * @param camera Active camera.
 * @param world Chunk meshes and scene.
 * @param states Palette string identifiers.
 * @param navigation Camera control state.
 * @param onInspect Receives the identified state and position, or null on leaving the model.
 * @param inspect Schedules a selection check without arguments.
 * @returns A per-frame picker and cleanup function.
 */
export function inspection(
   canvas: HTMLCanvasElement,
   camera: PerspectiveCamera,
   world: World,
   states: string[],
   navigation: ReturnType<typeof controls>,
   onInspect: Inspect,
   inspect: () => void
) {
   const ray = new Raycaster();
   const pointer = new Vector2();
   const center = new Vector2();
   const bounds = new Box3();
   const point = new Vector3();
   const cube = new BoxGeometry();
   const edges = new LineSegments(
      new EdgesGeometry(cube),
      new LineBasicMaterial({
         color: 0xffffff,
         transparent: true,
         opacity: 0.86,
         depthWrite: false,
      })
   );
   cube.dispose();
   edges.visible = false;
   edges.renderOrder = 1;
   world.scene.add(edges);
   let inside = false;
   let current: Block | undefined;

   /**
    * Track the cursor while hovering and clear the selection once when dragging.
    * @param event Viewport pointer sample.
    * @returns Nothing.
    */
   function track(event: MouseEvent) {
      if (!navigation.orbit.enabled) return;
      if (event.buttons) return leave();
      const bounds = canvas.getBoundingClientRect();
      pointer.set(
         ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
         1 - ((event.clientY - bounds.top) / bounds.height) * 2
      );
      inside = true;
      inspect();
   }

   /**
    * Stop inspecting when dragging or leaving the viewport. Takes no inputs.
    * @returns Nothing.
    */
   function leave() {
      if (!inside) return;
      inside = false;
      inspect();
   }

   /**
    * Pick the closest visible geometry under the cursor or first-person reticle. Takes no inputs.
    * @returns The surface owner of the first visible texel intersecting the ray.
    */
   function pick() {
      const orbit = navigation.orbit.enabled;
      if (orbit && !inside) return;
      ray.setFromCamera(orbit ? pointer : center, camera);
      ray.far = orbit ? camera.far : 12;
      const { texture, rgba } = world.atlas;
      const { width, height } = texture.image;
      for (const hit of ray.intersectObject(world.chunks.root, true)) {
         if (!(hit.object instanceof ChunkMesh) || hit.faceIndex == null || !hit.uv) continue;
         const column = Math.floor(hit.uv.x * width);
         const row = Math.floor(hit.uv.y * height);
         if (!rgba[(row * width + column) * 4 + 3]) continue;
         return hit.object.surfaces.owners[Math.floor(hit.faceIndex / 2)];
      }
   }

   /**
    * Fit the outline to the displaced model while reporting its owning cell. Takes no inputs.
    * @returns Whether the outline changed and needs to be redrawn.
    */
   function update() {
      const selected = pick();
      if (current === selected) return false;
      current = selected;
      edges.visible = !!current;
      if (!current) {
         onInspect(null);
         return true;
      }
      const [x, y, z, id] = current;
      const shape = world.shapes[id];
      const [dx, dy, dz] = blockOffset(shape.offset, x, z);
      bounds.makeEmpty();
      for (const face of shape.faces)
         for (const corner of face.corners) bounds.expandByPoint(point.fromArray(corner));
      bounds.getSize(edges.scale).addScalar(0.006);
      bounds.getCenter(edges.position).add(point.set(x + dx, y + dy, z + dz));
      onInspect({ position: [x, y, z], state: states[id] });
      return true;
   }

   /**
    * Recenter the orbit on a chosen block.
    * @param event Double click in the viewer.
    * @returns Nothing.
    */
   function focus(event: MouseEvent) {
      track(event);
      const target = pick();
      if (target) navigation.focus([target[0], target[1], target[2]]);
   }

   /**
    * Remove listeners, detach the outline and release its resources. Takes no inputs.
    * @returns Nothing.
    */
   function dispose() {
      canvas.removeEventListener('pointermove', track);
      canvas.removeEventListener('pointerleave', leave);
      canvas.removeEventListener('dblclick', focus);
      world.scene.remove(edges);
      edges.geometry.dispose();
      edges.material.dispose();
   }

   canvas.addEventListener('pointermove', track);
   canvas.addEventListener('pointerleave', leave);
   canvas.addEventListener('dblclick', focus);
   return { update, dispose };
}
