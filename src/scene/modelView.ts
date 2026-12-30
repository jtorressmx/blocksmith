import {
   LinearSRGBColorSpace,
   Mesh,
   MeshBasicMaterial,
   OrthographicCamera,
   Scene,
   type WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import type { Pose } from '../../shared/model-parts.ts';
import { type VoxelDesign, voxelFrame } from '../../shared/voxels.ts';
import { rasterize } from './raster.ts';
import { voxelMesh, whitePixel } from './voxelMesh.ts';
import { createRenderer } from './world.ts';

export type DisplayPose = { pose: Pose; selected?: string; isolate: boolean; markers: boolean };

/** Mount one orbiting camera for the entire replay, including software-only devices.
 * @param host Focusable surface receiving drag, touch and keyboard input.
 * @param design Public design whose steps share a fixed coordinate frame.
 * @param fail Called without arguments when the image cannot be drawn.
 * @returns Step selection, camera controls and cleanup for this viewport.
 */
export function modelView(host: HTMLElement, design: VoxelDesign, fail: () => void) {
   const scene = new Scene();
   const camera = new OrthographicCamera();
   const complete = voxelFrame(design);
   const { min, max } = complete;
   const span = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
   camera.far = span * 4;
   camera.position.set(span, span * 0.65, span * 1.6);
   const controls = new OrbitControls(camera, host);
   controls.target.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
   camera.position.add(controls.target);
   controls.enablePan = false;
   controls.minZoom = 0.5;
   controls.maxZoom = 6;
   controls.update();
   controls.saveState();
   let renderer: WebGLRenderer | undefined;
   let context: CanvasRenderingContext2D | null = null;
   let frame: ReturnType<typeof voxelMesh> | undefined;
   let pending = 0;
   const material = new MeshBasicMaterial({ vertexColors: true });

   /** Switch to the shared rasterizer if WebGL is unavailable or lost. No inputs.
    * @returns Nothing.
    */
   function switchToSoftware() {
      renderer?.domElement.removeEventListener('webglcontextlost', switchToSoftware);
      renderer?.dispose();
      renderer = undefined;
      const canvas = document.createElement('canvas');
      host.replaceChildren(canvas);
      context = canvas.getContext('2d');
      if (context) redraw();
      else fail();
   }

   /** Fit the canvas and draw a single frame in display-space sRGB. No inputs.
    * @returns Nothing.
    */
   function draw() {
      pending = 0;
      if (!frame || !host.clientWidth || !host.clientHeight) return;
      const scale = Math.min(
         window.devicePixelRatio,
         renderer ? 2 : Math.min(1, 1280 / Math.max(host.clientWidth, host.clientHeight))
      );
      const width = Math.round(host.clientWidth * scale);
      const height = Math.round(host.clientHeight * scale);
      const unit = (span * 0.54) / Math.min(width, height);
      camera.right = width * unit;
      camera.left = -camera.right;
      camera.top = height * unit;
      camera.bottom = -camera.top;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      if (renderer) {
         const canvas = renderer.domElement;
         if (canvas.width !== width || canvas.height !== height)
            renderer.setSize(width, height, false);
         renderer.render(scene, camera);
      } else if (context) {
         if (context.canvas.width !== width) context.canvas.width = width;
         if (context.canvas.height !== height) context.canvas.height = height;
         const image = context.createImageData(width, height);
         rasterize([frame], camera, whitePixel, image);
         context.putImageData(image, 0, 0);
      }
   }

   /** Coalesce input and resize events while leaving idle views at rest. No inputs.
    * @returns Nothing.
    */
   function redraw() {
      pending ||= requestAnimationFrame(draw);
   }

   /** Replace only the mesh, preserving the observer's angle and zoom.
    * @param step One-based public frame number.
    * @returns Nothing.
    */
   function show(step: number) {
      const next = voxelMesh(step === design.steps.length ? complete : voxelFrame(design, step));
      scene.clear();
      frame?.geometry.dispose();
      frame = next;
      scene.add(new Mesh(frame.geometry, material));
      redraw();
   }

   /** Rotate by a quarter turn from the toolbar or a smaller keyboard increment.
    * @param angle Signed azimuth in radians.
    * @returns Nothing.
    */
   function turn(angle: number) {
      controls.rotateLeft(angle);
   }

   /** Restore the initial angle and zoom. No inputs.
    * @returns Nothing.
    */
   function reset() {
      controls.reset();
   }

   /** Offer keyboard equivalents to orbit gestures.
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
            controls.rotateUp(angle);
            break;
         case 'ArrowDown':
            controls.rotateUp(-angle);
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
      host.replaceChildren(renderer.domElement);
   } catch {
      switchToSoftware();
   }
   const observer = new ResizeObserver(redraw);
   observer.observe(host);
   host.addEventListener('keydown', navigate);
   controls.addEventListener('change', redraw);

   /** Release the canvas, events and all GPU buffers on exit. No inputs.
    * @returns Nothing.
    */
   function dispose() {
      observer.disconnect();
      host.removeEventListener('keydown', navigate);
      controls.removeEventListener('change', redraw);
      controls.dispose();
      cancelAnimationFrame(pending);
      frame?.geometry.dispose();
      material.dispose();
      renderer?.domElement.removeEventListener('webglcontextlost', switchToSoftware);
      renderer?.dispose();
      host.replaceChildren();
   }
   return { show, turn, reset, dispose };
}
