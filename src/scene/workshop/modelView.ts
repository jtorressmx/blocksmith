import { apiUrl } from '../../api/space.ts';
import {
   Box3,
   LinearSRGBColorSpace,
   MathUtils,
   Matrix4,
   Mesh,
   MeshBasicMaterial,
   OrthographicCamera,
   Raycaster,
   Scene,
   Spherical,
   Vector2,
   Vector3,
   type WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import type { StaticDesign } from '../../../shared/model-family.ts';
import { partition, type Pose, type Structure } from '../../../shared/model-parts.ts';
import { bindRig, modelPose } from '../../../shared/model-pose.ts';
import type { VisualFrame, VisualOptions, VisualSegment } from '../../../shared/visual-engine.ts';
import type { Sprite, Visuals } from '../../../shared/visual-schema.ts';
import { rasterize } from '../rendering/raster.ts';
import { rasterEffects, visualScene } from './visual-scene.ts';
import { faceTints, voxelMeshes, whitePixel } from './voxelMesh.ts';
import { createRenderer } from '../world.ts';

type CameraPose = { theta: number; phi: number; zoom: number };

/** Rebuild occupancy from a final cell grid when geometry or part ownership changes.
 * @param design Static geometry and colors resolved for this appearance.
 * @param structure Selected hierarchy, absent for a static model.
 * @returns Rest grids partitioned into rigid meshes in original pixel units.
 */
function fittedMesh(design: StaticDesign, structure?: Structure) {
   const { size, palette, cells } = design;
   const [w, h, d] = size;
   /** Read one final symbol, treating neighbors outside the grid as air.
    * @param x Column from the left.
    * @param y Height from the bottom.
    * @param z Depth from the back.
    * @returns A palette key or the empty string.
    */
   function at(x: number, y: number, z: number) {
      if (x < 0 || y < 0 || z < 0 || x >= w || y >= h || z >= d) return '';
      const symbol = cells[x + w * (z + d * y)];
      return symbol === '.' ? '' : symbol;
   }

   const grid = { at, size, palette, cuboids: design.cuboids };
   const meshes = voxelMeshes(grid, structure ? partition(grid, structure) : undefined);
   return meshes;
}

export type DisplayPose = {
   pose: Pose;
   selected?: string;
   isolate: boolean;
   markers: boolean;
   hitbox?: { width: number; height: number };
};

/** Overlay an upright entity collision box in both hardware and software views.
 * @param markers Existing screen-space marker layer, cleared with each pose.
 * @param bounds Collision volume in the same fitted coordinates as the model.
 * @returns A projection callback receiving the current orbit camera.
 */
function hitboxOverlay(markers: HTMLElement, bounds: Box3) {
   const ns = 'http://www.w3.org/2000/svg';
   const svg = document.createElementNS(ns, 'svg');
   svg.classList.add('entity-hitbox');
   svg.setAttribute('viewBox', '0 0 100 100');
   svg.setAttribute('preserveAspectRatio', 'none');
   const outline = document.createElementNS(ns, 'path');
   const wire = document.createElementNS(ns, 'path');
   svg.append(outline, wire);
   markers.append(svg);
   const vertices = Array.from(
      { length: 8 },
      (_, i) =>
         new Vector3(
            i & 1 ? bounds.max.x : bounds.min.x,
            i & 2 ? bounds.max.y : bounds.min.y,
            i & 4 ? bounds.max.z : bounds.min.z
         )
   );
   const point = new Vector3();

   /** Reproject all twelve edges after zoom, resize or rotation.
    * @param camera Orbit camera after its projection matrices have been updated.
    * @returns Nothing.
    */
   return function project(camera: OrthographicCamera) {
      const xy = vertices.map((vertex) => {
         point.copy(vertex).project(camera);
         return (1 + point.x) * 50 + ',' + (1 - point.y) * 50;
      });
      let path = '';
      for (const [index, start] of xy.entries()) {
         for (const axis of [1, 2, 4]) {
            if (!(index & axis)) path += 'M' + start + 'L' + xy[index | axis];
         }
      }
      outline.setAttribute('d', path);
      wire.setAttribute('d', path);
   };
}

/** Normalize only the viewer frame. Mesh coordinates remain in model pixels.
 * @param bounds Occupied rest bounds to frame.
 * @returns Pixel-to-viewport transform.
 */
function fit(bounds: Box3) {
   const center = bounds.getCenter(new Vector3());
   const scale = 1 / bounds.getSize(new Vector3()).length();
   return new Matrix4()
      .makeScale(scale, scale, scale)
      .multiply(new Matrix4().makeTranslation(-center.x, -center.y, -center.z));
}

/** Mount one orbiting camera for a model family, including software-only devices.
 * @param host Focusable surface receiving drag, touch and keyboard input.
 * @param fail Called without arguments when the image cannot be drawn.
 * @param pick Called with the ID of a clicked rigid part.
 * @param orbitChanged Called with the active state when cinematic rotation starts or stops.
 * @returns Appearance selection, camera controls and cleanup for this viewport.
 */
export function modelView(
   host: HTMLElement,
   fail: () => void,
   pick: (id: string) => void,
   orbitChanged: (active: boolean) => void
) {
   const scene = new Scene();
   const camera = new OrthographicCamera();
   camera.far = 200;
   camera.position.set(1, 0.65, 1.6).setLength(80);
   const controls = new OrbitControls(camera, host);
   controls.enablePan = false;
   controls.minZoom = 0.5;
   controls.maxZoom = 6;
   controls.update();
   const distance = controls.getDistance();
   let renderer: WebGLRenderer | undefined;
   let context: CanvasRenderingContext2D | null = null;
   let buffer: (ImageData & { depth: Float32Array }) | undefined;
   let design: StaticDesign | undefined;
   let structure: Structure | undefined;
   type Piece = ReturnType<typeof voxelMeshes>[number] & {
      mesh: Mesh;
      transform: Matrix4;
      highlighted: boolean;
   };
   let pieces: Piece[] = [];
   let tints = faceTints({});
   const markers = document.createElement('div');
   markers.className = 'joint-markers';
   markers.setAttribute('aria-hidden', 'true');
   let points: { element: HTMLElement; position: Vector3 }[] = [];
   let projectHitbox: ReturnType<typeof hitboxOverlay> | undefined;
   const ray = new Raycaster();
   const start = new Vector2();
   let pending = 0;
   let orbitFrame = 0;
   let orbiting = false;
   let lastOrbit = 0;
   let transitionFrame = 0;
   let destination: CameraPose | undefined;
   let heading: number | undefined;
   const home = cameraPose();
   let disposed = false;
   let fitMatrix = new Matrix4();
   let batch: ReturnType<typeof visualScene> | undefined, visual: VisualFrame | undefined;
   let library: Visuals | undefined;
   let appearanceKey = '';
   let generation = 0;
   const reduced = matchMedia('(prefers-reduced-motion: reduce)');
   const textures = new Map<string, Sprite>();
   let loading: AbortController | undefined;
   let missing = false;
   const material = new MeshBasicMaterial({ vertexColors: true });

   /** Switch to the shared rasterizer if WebGL is unavailable or lost. No inputs.
    * @returns Nothing.
    */
   function switchToSoftware() {
      renderer?.domElement.removeEventListener('webglcontextlost', switchToSoftware);
      renderer?.dispose();
      renderer = undefined;
      const canvas = document.createElement('canvas');
      host.replaceChildren(canvas, markers);
      context = canvas.getContext('2d');
      if (context) redraw();
      else fail();
   }

   /** Fit the canvas, align projected guides and draw one frame in display-space sRGB. No inputs.
    * @returns Nothing.
    */
   function draw() {
      pending = 0;
      if (!pieces.length || !host.clientWidth || !host.clientHeight) return;
      const scale = Math.min(
         window.devicePixelRatio,
         renderer ? 2 : Math.min(1, 1280 / Math.max(host.clientWidth, host.clientHeight))
      );
      const width = Math.round(host.clientWidth * scale);
      const height = Math.round(host.clientHeight * scale);
      const unit = 0.54 / Math.min(width, height);
      camera.right = width * unit;
      camera.left = -camera.right;
      camera.top = height * unit;
      camera.bottom = -camera.top;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      projectHitbox?.(camera);
      for (const point of points) {
         const p = point.position.clone().project(camera);
         point.element.style.left = (1 + p.x) * 50 + '%';
         point.element.style.top = (1 - p.y) * 50 + '%';
      }
      const count = batch && visual ? batch.draw(visual, camera, fitMatrix) : 0;
      if (renderer) {
         const canvas = renderer.domElement;
         if (canvas.width !== width || canvas.height !== height)
            renderer.setSize(width, height, false);
         renderer.render(scene, camera);
      } else if (context) {
         if (context.canvas.width !== width) context.canvas.width = width;
         if (context.canvas.height !== height) context.canvas.height = height;
         if (!buffer || buffer.width !== width || buffer.height !== height)
            buffer = Object.assign(context.createImageData(width, height), {
               depth: new Float32Array(width * height),
            });
         else buffer.data.fill(0);
         rasterize(
            pieces.filter((p) => p.mesh.visible),
            camera,
            whitePixel,
            buffer
         );
         if (batch && count) rasterEffects(batch, count, camera, buffer);
         context.putImageData(buffer, 0, 0);
      }
   }

   /** Coalesce input and resize events while leaving idle views at rest. No inputs.
    * @returns Nothing.
    */
   function redraw() {
      if (!disposed) pending ||= requestAnimationFrame(draw);
   }

   /** Bind the existing meshes to one stable framing volume for the whole performance.
    * @param poses Representative joint offsets including key instants and transition endpoints.
    * @returns A transform-only renderer and a visibility target for the playback clock.
    */
   function playback(poses: Iterable<Pose>) {
      if (!structure) throw new Error('No hay estructura para reproducir.');
      const sample = bindRig(structure);
      const bounds = new Box3();
      const projected = new Box3();
      const point = new Vector3();
      const orientation = camera.quaternion.clone().invert();
      for (const pose of poses) {
         const frames = sample(pose, false);
         for (const piece of pieces) {
            const frame = frames.get(piece.id);
            const box = piece.geometry.boundingBox;
            if (!box) continue;
            for (let i = 0; i < 8; i++) {
               point.set(
                  i & 1 ? box.max.x : box.min.x,
                  i & 2 ? box.max.y : box.min.y,
                  i & 4 ? box.max.z : box.min.z
               );
               if (frame) point.applyMatrix4(frame.matrix);
               bounds.expandByPoint(point);
               projected.expandByPoint(point.applyQuaternion(orientation));
            }
         }
      }
      const center = projected.getCenter(new Vector3()).applyQuaternion(camera.quaternion);
      const size = projected.getSize(point);
      const span = Math.max(size.x, size.y, bounds.getSize(new Vector3()).length() * 0.75);
      const view = new Matrix4()
         .makeScale(1 / span, 1 / span, 1 / span)
         .multiply(new Matrix4().makeTranslation(-center.x, -center.y, -center.z));
      let last = -Infinity;
      /** Update model matrices without replacing geometry, changing orbit or rebuilding overlays.
       * @param pose Absolute sample from the shared evaluator.
       * @param now Optional real-time clock for limiting software rendering during playback.
       * @returns Whether this sample should update both motion and effects.
       */
      function present(pose: Pose, now?: number) {
         if (now !== undefined && context && now - last < 50) return false;
         last = now ?? -Infinity;
         fitMatrix = view;
         const frames = sample(pose, false);
         for (const piece of pieces) {
            const frame = frames.get(piece.id);
            piece.transform.copy(view);
            if (frame) piece.transform.multiply(frame.matrix);
            piece.mesh.matrixWorldNeedsUpdate = true;
         }
         redraw();
         return true;
      }
      return { present, host };
   }

   /** Release all buffers owned by the current selection. No inputs.
    * @returns Nothing.
    */
   function clear() {
      clearEffects();
      scene.clear();
      for (const piece of pieces) piece.geometry.dispose();
      pieces = [];
   }

   /** Apply joint transforms and frame the active model with optional physical bounds.
    * @param next Effective static geometry.
    * @param rig Selected structure.
    * @param display Temporary observation state.
    * @param display.pose Joint offsets.
    * @param display.selected Selected owner.
    * @param display.isolate Hide the other parts.
    * @param display.markers Show pivot and anchor overlays.
    * @param display.hitbox Optional square collision footprint and upright height.
    * @param display.hitbox.width Horizontal dimension in Minecraft blocks.
    * @param display.hitbox.height Vertical dimension from the feet in Minecraft blocks.
    * @returns Nothing.
    */
   function show(next: StaticDesign, rig: Structure | undefined, display: DisplayPose) {
      if (disposed) return;
      clearEffects();
      const { pose, selected, isolate } = display;
      const sameOwners =
         structure === rig ||
         (structure &&
            rig &&
            structure.parts.length === rig.parts.length &&
            structure.parts.every(
               (p, i) => p.id === rig.parts[i].id && p.regions === rig.parts[i].regions
            ));
      const recolor = design?.palette !== next.palette;
      if (recolor) tints = faceTints(next.palette);
      if (
         next.cells !== design?.cells ||
         next.cuboids !== design.cuboids ||
         next.size !== design.size ||
         !sameOwners
      ) {
         const meshes = fittedMesh(next, rig);
         clear();
         pieces = meshes.map((piece) => {
            const mesh = new Mesh(piece.geometry, material);
            mesh.name = piece.id;
            mesh.matrixAutoUpdate = false;
            scene.add(mesh);
            return {
               ...piece,
               mesh,
               transform: mesh.matrix,
               highlighted: false,
            };
         });
      }
      design = next;
      structure = rig;
      const frames = modelPose(rig ?? { parts: [] }, pose);
      const solo = isolate && selected ? pieces.find((p) => p.id === selected) : undefined;
      const bounds = new Box3();
      for (const piece of solo ? [solo] : pieces) {
         const box = piece.geometry.boundingBox;
         if (!box) continue;
         const matrix = frames.get(piece.id)?.matrix;
         if (!solo || !matrix) bounds.union(box);
         if (matrix) bounds.union(box.clone().applyMatrix4(matrix));
      }
      let hitbox: Box3 | undefined;
      if (display.hitbox) {
         const centerX = next.size[0] / 2;
         const centerZ = next.size[2] / 2;
         const radius = display.hitbox.width * 8;
         hitbox = new Box3(
            new Vector3(centerX - radius, 0, centerZ - radius),
            new Vector3(centerX + radius, display.hitbox.height * 16, centerZ + radius)
         );
         bounds.union(hitbox);
      }
      const view = fit(bounds);
      fitMatrix = view;
      for (const piece of pieces) {
         const matrix = frames.get(piece.id)?.matrix;
         piece.mesh.visible = !solo || piece === solo;
         piece.transform.copy(view);
         if (matrix) piece.transform.multiply(matrix);
         piece.mesh.matrixWorldNeedsUpdate = true;
         const highlight = !solo && piece.id === selected;
         if (recolor || piece.highlighted !== highlight) {
            const color = piece.geometry.getAttribute('color');
            for (let i = 0; i < color.count; i++) {
               const tint = tints[piece.pigments[i >> 2]];
               const r = tint >> 16,
                  g = (tint >> 8) & 255,
                  b = tint & 255;
               const shade = (r + g + b) / 765;
               if (highlight)
                  color.setXYZ(i, 0.29 + shade * 0.32, 0.7 + shade * 0.3, 0.1 + shade * 0.22);
               else color.setXYZ(i, r / 255, g / 255, b / 255);
            }
            color.needsUpdate = true;
            piece.highlighted = highlight;
         }
      }
      markers.replaceChildren();
      projectHitbox = hitbox && hitboxOverlay(markers, hitbox.applyMatrix4(view));
      points = [];
      if (display.markers)
         for (const part of rig?.parts ?? []) {
            if (selected && selected !== part.id) continue;
            const frame = frames.get(part.id);
            if (!frame) continue;
            /** Add a screen-sized marker which follows the projected world position.
             * @param coords Posed pixel location.
             * @param title Localized label.
             * @param anchor Whether the point is an attachment.
             * @returns Nothing.
             */
            function mark(coords: number[], title: string, anchor: boolean) {
               const element = document.createElement('span');
               element.className = anchor ? 'joint-anchor' : 'joint-pivot';
               element.title = title;
               markers.append(element);
               points.push({
                  element,
                  position: new Vector3().fromArray(coords).applyMatrix4(view),
               });
            }
            if (part.pivot || part.motion) mark(frame.pivot, part.name, false);
            for (const anchor of frame.anchors) mark(anchor.position, anchor.name, true);
         }
      redraw();
   }

   /** Read the current orbit angles and magnification. No inputs.
    * @returns A snapshot independent of subsequent camera movement.
    */
   function cameraPose(): CameraPose {
      const offset = new Vector3().subVectors(camera.position, controls.target);
      const { theta, phi } = new Spherical().setFromVector3(offset);
      return { theta: heading ?? theta, phi, zoom: camera.zoom };
   }

   /** Set one frame of the orbit and keep the controls synced with it.
    * @param pose Orbit angles and magnification.
    * @returns Nothing.
    */
   function applyCamera({ theta, phi, zoom }: CameraPose) {
      camera.position.setFromSphericalCoords(distance, phi, theta).add(controls.target);
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
      controls.update();
      redraw();
   }

   /** Leave an in-progress transition at the displayed frame. No inputs.
    * @returns Nothing.
    */
   function stopTransition() {
      cancelAnimationFrame(transitionFrame);
      transitionFrame = 0;
      destination = undefined;
      heading = undefined;
   }

   /** Ease between views around the orbit center, preserving its distance.
    * @param to Destination angles and magnification.
    * @param duration Duration in milliseconds.
    * @param complete Optional callback taking no arguments after arrival.
    * @returns Nothing. Reduced motion applies the destination immediately.
    */
   function approach(to: CameraPose, duration: number, complete?: () => void) {
      const from = cameraPose();
      stopTransition();
      if (
         reduced.matches ||
         (Math.abs(from.theta - to.theta) < 1e-6 &&
            Math.abs(from.phi - to.phi) < 1e-6 &&
            from.zoom === to.zoom)
      ) {
         applyCamera(to);
         complete?.();
         return;
      }
      const started = performance.now();
      destination = to;
      heading = from.theta;

      /** Render the next interpolated frame and finish at the requested pose.
       * @param now Browser frame time in milliseconds.
       * @returns Nothing.
       */
      function step(now: number) {
         const t = reduced.matches ? 1 : MathUtils.smoothstep(now - started, 0, duration);
         heading = MathUtils.lerp(from.theta, to.theta, t);
         applyCamera({
            theta: heading,
            phi: MathUtils.lerp(from.phi, to.phi, t),
            zoom: MathUtils.lerp(from.zoom, to.zoom, t),
         });
         if (t < 1) {
            transitionFrame = requestAnimationFrame(step);
         } else {
            stopTransition();
            complete?.();
         }
      }

      transitionFrame = requestAnimationFrame(step);
   }

   /** Return the default view using the shortest azimuth from the camera.
    * @returns Default elevation and zoom with an equivalent heading near the live angle.
    */
   function homeView(): CameraPose {
      const { theta } = cameraPose();
      return {
         ...home,
         theta:
            theta + MathUtils.euclideanModulo(home.theta - theta + Math.PI, 2 * Math.PI) - Math.PI,
      };
   }

   /** Advance the azimuth at a constant speed without changing zoom, elevation or pose.
    * @param now Browser frame time in milliseconds.
    * @returns Nothing. Camera changes use the same redraw queue as clip playback.
    */
   function orbit(now: number) {
      const elapsed = now - lastOrbit;
      if (elapsed > 0 && (!context || elapsed >= 50)) {
         const period = reduced.matches ? 48000 : 24000;
         controls.rotateLeft((Math.PI * 2 * Math.min(elapsed, 100)) / period);
         lastOrbit = now;
      }
      orbitFrame = requestAnimationFrame(orbit);
   }

   /** Leave the camera at its current angle and return control to the viewer. No inputs.
    * @returns Nothing.
    */
   function pauseOrbit() {
      if (!orbiting) return;
      orbiting = false;
      cancelAnimationFrame(orbitFrame);
      orbitFrame = 0;
      stopTransition();
      orbitChanged(false);
   }

   /** Cancel any scripted camera motion before direct interaction or loss of visibility. No inputs.
    * @returns Nothing.
    */
   function interruptCamera() {
      pauseOrbit();
      stopTransition();
   }

   /** Ease into the default view and begin orbiting, or pause at the current frame. No inputs.
    * @returns Nothing.
    */
   function toggleOrbit() {
      if (disposed) return;
      if (orbiting) return pauseOrbit();
      orbiting = true;
      orbitChanged(true);
      approach(homeView(), 380, () => {
         lastOrbit = performance.now();
         orbitFrame = requestAnimationFrame(orbit);
      });
   }

   /** Pause cinematic rotation and track the beginning of a tap or drag.
    * @param event Pointer press over the model.
    * @returns Nothing.
    */
   function begin(event: PointerEvent) {
      interruptCamera();
      start.set(event.clientX, event.clientY);
   }
   /** Pick the frontmost visible rigid part on a click, ignoring drags.
    * @param event Pointer release over the canvas.
    * @returns Nothing.
    */
   function choose(event: PointerEvent) {
      if (
         !structure ||
         event.button !== 0 ||
         start.distanceTo(new Vector2(event.clientX, event.clientY)) > 5
      )
         return;
      const rect = host.getBoundingClientRect();
      ray.setFromCamera(
         new Vector2(
            (2 * (event.clientX - rect.left)) / rect.width - 1,
            1 - (2 * (event.clientY - rect.top)) / rect.height
         ),
         camera
      );
      scene.updateMatrixWorld();
      const hit = ray.intersectObjects(
         pieces.filter((p) => p.mesh.visible).map((p) => p.mesh),
         false
      )[0];
      if (hit?.object.name) pick(hit.object.name);
   }

   /** Ease through a toolbar or keyboard rotation. Repeated presses accumulate.
    * @param angle Signed angle in radians.
    * @param vertical Whether to change elevation instead of azimuth.
    * @returns Nothing.
    */
   function turn(angle: number, vertical = false) {
      pauseOrbit();
      const to = destination ?? cameraPose();
      approach(
         vertical
            ? { ...to, phi: MathUtils.clamp(to.phi - angle, 1e-6, Math.PI - 1e-6) }
            : { ...to, theta: to.theta - angle },
         240
      );
   }

   /** Change magnification using the same limits as wheel and pinch gestures.
    * @param factor Positive multiplier applied to the current zoom.
    * @returns Nothing.
    */
   function zoom(factor: number) {
      pauseOrbit();
      const to = destination ?? cameraPose();
      approach(
         { ...to, zoom: MathUtils.clamp(to.zoom * factor, controls.minZoom, controls.maxZoom) },
         180
      );
   }

   /** Smooth wheel and trackpad magnification through the same camera bounds.
    * @param event Wheel movement over the viewport.
    * @returns Nothing.
    */
   function wheel(event: WheelEvent) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
      const delta = event.deltaY * unit * (event.ctrlKey ? 10 : 1);
      if (delta) zoom(Math.pow(0.95, delta / 100));
   }

   /** Stop the orbit and ease back to the initial angle and zoom. No inputs.
    * @returns Nothing.
    */
   function reset() {
      pauseOrbit();
      approach(homeView(), 380);
   }

   /** Take manual control of the camera with the keyboard.
    * @param event Key pressed on the focused viewport.
    * @returns Nothing.
    */
   function navigate(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const angle = Math.PI / 12;
      switch (event.key) {
         case 'ArrowLeft':
            turn(angle);
            break;
         case 'ArrowRight':
            turn(-angle);
            break;
         case 'ArrowUp':
         case 'ArrowDown':
            turn(event.key === 'ArrowUp' ? angle : -angle, true);
            break;
         case 'Home':
            reset();
            break;
         default:
            return;
      }
      event.preventDefault();
   }

   try {
      renderer = createRenderer();
      renderer.outputColorSpace = LinearSRGBColorSpace;
      renderer.domElement.addEventListener('webglcontextlost', switchToSoftware);
      host.replaceChildren(renderer.domElement, markers);
   } catch {
      switchToSoftware();
   }
   const observer = new ResizeObserver(redraw);
   observer.observe(host);
   const visibility = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) interruptCamera();
   });
   visibility.observe(host);
   document.addEventListener('visibilitychange', interruptCamera);
   host.addEventListener('pointerdown', begin);
   host.addEventListener('pointerup', choose);
   host.addEventListener('keydown', navigate);
   host.addEventListener('wheel', wheel, { capture: true, passive: false });
   controls.addEventListener('change', redraw);

   /** Cancel camera motion and release the canvas, events and GPU buffers on exit. No inputs.
    * @returns Nothing.
    */
   function dispose() {
      disposed = true;
      cancelAnimationFrame(orbitFrame);
      stopTransition();
      visibility.disconnect();
      document.removeEventListener('visibilitychange', interruptCamera);
      observer.disconnect();
      host.removeEventListener('pointerdown', begin);
      host.removeEventListener('pointerup', choose);
      host.removeEventListener('keydown', navigate);
      host.removeEventListener('wheel', wheel, true);
      controls.removeEventListener('change', redraw);
      controls.dispose();
      clear();
      cancelAnimationFrame(pending);
      textures.clear();
      material.dispose();
      renderer?.domElement.removeEventListener('webglcontextlost', switchToSoftware);
      renderer?.dispose();
      renderer?.forceContextLoss();
      host.replaceChildren();
   }
   /** Report the listener direction independently of camera fit. No inputs.
    * @returns Normalized camera offset in model axes.
    */
   function direction() {
      return camera.position.clone().normalize().toArray();
   }
   /** Drop ephemeral overlays before changing the rest mesh. No inputs.
    * @returns Nothing.
    */
   function clearEffects() {
      generation++;
      loading?.abort();
      loading = undefined;
      batch?.dispose();
      batch = undefined;
      visual = undefined;
      library = undefined;
      redraw();
   }
   /** Draw a sample, resolving managed textures only when a visual view is requested.
    * @param lib Active visual resources.
    * @param variantId Selected variant.
    * @param stateId Optional condition.
    * @param elapsed Time in milliseconds.
    * @param segments Recent motion timeline.
    * @param options Observation overrides.
    * @returns A user-facing fallback warning if required.
    */
   function effects(
      lib: Visuals,
      variantId: string,
      stateId: string | undefined,
      elapsed: number,
      segments: VisualSegment[],
      options: VisualOptions = {}
   ) {
      if (!design) return;
      const key = variantId + '/' + stateId;
      if (options.disabled) {
         batch?.reset();
         visual = undefined;
         redraw();
         return;
      }
      if (library !== lib || key !== appearanceKey) {
         clearEffects();
         library = lib;
         appearanceKey = key;
         missing = false;
         const serial = generation;
         loading = new AbortController();
         const signal = loading.signal;
         const pending = (lib.textures ?? []).filter((t) => t.assetId && !textures.has(t.id));
         if (pending.length)
            void Promise.allSettled(
               pending.map(async (t) => {
                  const res = await fetch(apiUrl('workshop-texture?id=' + t.assetId), { signal });
                  if (!res.ok) throw new Error('Textura no disponible.');
                  const image = await createImageBitmap(await res.blob());
                  try {
                     if (signal.aborted) return;
                     const { width, height } = image;
                     const canvas = document.createElement('canvas');
                     canvas.width = width;
                     canvas.height = height;
                     const ctx = canvas.getContext('2d');
                     if (!ctx) throw new Error('Se necesita un lienzo 2D.');
                     ctx.drawImage(image, 0, 0);
                     textures.set(t.id, {
                        width,
                        height,
                        rgba: new Uint8Array(ctx.getImageData(0, 0, width, height).data),
                     });
                  } finally {
                     image.close();
                  }
               })
            ).then((results) => {
               if (serial !== generation || !design) return;
               missing = results.some((r) => r.status === 'rejected');
               batch?.dispose();
               batch = visualScene(
                  lib,
                  design.size,
                  structure,
                  variantId,
                  stateId,
                  pieces,
                  textures
               );
               scene.add(batch.mesh);
               redraw();
            });
      }
      if (!batch) {
         batch = visualScene(lib, design.size, structure, variantId, stateId, pieces, textures);
         scene.add(batch.mesh);
      }
      visual = batch.sample(elapsed, segments, {
         ...options,
         reduced: reduced.matches,
         limit: renderer ? 1024 : 384,
      });
      redraw();
      return missing
         ? 'Faltan texturas. Se muestran píxeles de sustitución.'
         : visual.stats.warnings[0];
   }
   return {
      show,
      effects,
      clearEffects,
      playback,
      toggleOrbit,
      turn,
      zoom,
      reset,
      dispose,
      direction,
   };
}
