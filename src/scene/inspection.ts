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
import { ChunkMesh } from './rendering/chunks.ts';
import type { controls } from './navigation/controls.ts';
import { action } from './interactions.ts';
import { blockOffset } from './rendering/offset.ts';
import type { Block } from './space.ts';
import type { World } from './world.ts';

export type Inspection = { state: string; position: Point };
export type Inspect = (block: Inspection | null) => void;

/**
 * Resolve hovered triangles to voxel owners for inspection and interaction.
 * @param canvas Viewer event surface.
 * @param camera Active camera.
 * @param world Chunk meshes and scene.
 * @param states Palette string identifiers.
 * @param navigation Camera control state.
 * @param onInspect Receives the identified state and position, or null on leaving the model.
 * @param inspect Schedules a selection check without arguments.
 * @param interact Receives the selected block and optional bookshelf slot.
 * @param select Receives an orbit click's voxel and returns whether it was used for map placement.
 * @returns A per-frame picker and cleanup function.
 */
export function inspection(
   canvas: HTMLCanvasElement,
   camera: PerspectiveCamera,
   world: World,
   states: string[],
   navigation: ReturnType<typeof controls>,
   onInspect: Inspect,
   inspect: () => void,
   interact: (block: Block, slot?: number) => void,
   select: (at: Point) => boolean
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
   let press: PointerEvent | undefined;
   let pulse = 0;
   let slot: number | undefined;
   let current: Block | undefined;

   /** Check for a drag even if the pointer later returns to its starting position.
    * @param down Initial pointer sample.
    * @param event Subsequent motion or click.
    * @returns Whether the pointer left the click tolerance in CSS pixels.
    */
   function dragged(down: PointerEvent, event: PointerEvent) {
      return Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > 4;
   }

   /**
    * Track the cursor while hovering and clear the selection once when dragging.
    * @param event Viewport pointer sample.
    * @returns Nothing.
    */
   function track(event: PointerEvent) {
      if (press && dragged(press, event)) cancel();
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
    * Pick within interaction range, skipping the camera approach. Takes no inputs.
    * @returns The surface owner of the first visible texel intersecting the ray.
    */
   function pick() {
      slot = undefined;
      const orbit = navigation.orbit.enabled;
      if (orbit ? !inside : navigation.orbitWeight() > 0) return;
      ray.setFromCamera(orbit ? pointer : center, camera);
      ray.far = orbit ? camera.far : 12;
      const { texture, rgba } = world.atlas;
      const { width, height } = texture.image;
      for (const hit of ray.intersectObject(world.chunks.root, true)) {
         if (!(hit.object instanceof ChunkMesh) || hit.faceIndex == null || !hit.uv) continue;
         const column = Math.floor(hit.uv.x * width);
         const row = Math.floor(hit.uv.y * height);
         const face = Math.floor(hit.faceIndex / 2);
         const owner = hit.object.surfaces.owners[face];
         if (!world.shapes[owner[3]].glass && !rgba[(row * width + column) * 4 + 3]) continue;
         slot = hit.object.surfaces.faces[face].slot;
         return owner;
      }
   }

   /** Use the locked reticle immediately, otherwise wait for a click without dragging.
    * @param event Initial pointer sample.
    * @returns Nothing.
    */
   function start(event: PointerEvent) {
      if (!event.isPrimary || (event.button !== 0 && event.button !== 2)) return cancel();
      if (canvas.ownerDocument.pointerLockElement === canvas) {
         cancel();
         activate();
         return;
      }
      press = event;
   }

   /** Discard a canceled gesture. Takes no inputs.
    * @returns Nothing.
    */
   function cancel() {
      press = undefined;
   }

   /** Interact with the nearest visible surface and briefly highlight the outline.
    * @param target Already picked surface, or use the current reticle when omitted.
    * @returns The original hit, even if the interaction moved it out of view.
    */
   function activate(target = pick()) {
      if (!target) return;
      pulse = 0.2;
      interact(target, slot);
      return target;
   }

   /** Give map selection priority over block interaction.
    * @param event Completed click or tap with the native click count.
    * @returns Nothing.
    */
   function click(event: PointerEvent) {
      const down = press;
      cancel();
      if (
         !down ||
         down.pointerId !== event.pointerId ||
         down.button !== event.button ||
         dragged(down, event)
      )
         return;
      track(event);
      const primary = navigation.orbit.enabled && event.button === 0;
      const hit = pick();
      if (primary && hit && select([Math.floor(hit[0]), Math.floor(hit[1]), Math.floor(hit[2])]))
         return;
      if (hit) activate(hit);
   }

   /** Fade the use highlight back to the normal outline.
    * @param seconds Elapsed frame time.
    * @returns Whether more frames are needed.
    */
   function animate(seconds: number) {
      if (!pulse) return false;
      pulse = Math.max(0, pulse - seconds);
      edges.material.opacity = 0.86 - 0.55 * (pulse / 0.2);
      return pulse > 0;
   }

   /**
    * Outline the picked model and signal usable targets with the orbit cursor. Takes no inputs.
    * @returns Whether the outline changed and needs to be redrawn.
    */
   function update() {
      const selected = pick();
      if (navigation.orbit.enabled)
         canvas.style.cursor =
            selected && !action(states[selected[3]], slot).passive ? 'pointer' : 'grab';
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

   /** Keep the pointer and outline while forcing the next pick to verify its owner.
    * @param next Prepared model receiving the outline.
    * @returns Nothing.
    */
   function replace(next: World) {
      cancel();
      world = next;
      states = next.states;
      next.scene.add(edges);
      if (current) {
         current = undefined;
         edges.visible = false;
         if (!update()) onInspect(null);
      }
   }

   /**
    * Remove listeners, detach the outline and release its resources. Takes no inputs.
    * @returns Nothing.
    */
   function dispose() {
      canvas.removeEventListener('pointerdown', start);
      canvas.removeEventListener('pointercancel', cancel);
      canvas.removeEventListener('pointermove', track);
      canvas.removeEventListener('pointerleave', leave);
      canvas.removeEventListener('click', click);
      canvas.removeEventListener('auxclick', click);
      world.scene.remove(edges);
      edges.geometry.dispose();
      edges.material.dispose();
   }

   canvas.addEventListener('pointerdown', start);
   canvas.addEventListener('pointercancel', cancel);
   canvas.addEventListener('pointermove', track);
   canvas.addEventListener('pointerleave', leave);
   canvas.addEventListener('click', click);
   canvas.addEventListener('auxclick', click);
   return { update, animate, activate, replace, dispose };
}
