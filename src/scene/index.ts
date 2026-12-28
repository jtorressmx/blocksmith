import { PerspectiveCamera } from 'three';

import type { Build } from '../../shared/types.ts';
import { controls } from './controls.ts';
import type { DisplayMode } from './display.ts';
import { environment } from './environment.ts';
import { frameScheduler } from './frames.ts';
import { type Inspect, inspection } from './inspection.ts';
import { createRenderer, loadWorld } from './world.ts';

export { thumbnail } from './preview.ts';
export type Scene = Awaited<ReturnType<typeof mountScene>>;

/**
 * Mount a read-only, on-demand WebGL viewer in a dedicated host.
 * @param host Element sized by the application layout.
 * @param build Project snapshot including palette and occupied cells.
 * @param display Selected lighting mode for this scene.
 * @param onInspect Receives a block state and coordinates or null when no block is selected.
 * @param onExit Called without arguments when the user escapes an immersive view.
 * @returns Camera, lighting and visibility controls plus a disposer for the host lifecycle.
 */
export async function mountScene(
   host: HTMLElement,
   build: Build,
   display: DisplayMode,
   onInspect: Inspect,
   onExit: () => void
) {
   const world = await loadWorld(build, false, display);
   const renderer = createRenderer();
   renderer.shadowMap.enabled = display === 'lit';
   const canvas = renderer.domElement;
   canvas.style.cssText = 'display:block;width:100%;height:100%;';
   canvas.tabIndex = 0;
   canvas.setAttribute('aria-label', 'Vista 3D de ' + build.name);
   const camera = new PerspectiveCamera(38, 1, 0.025, 1000);
   const backdrop = environment(world.scene, world.space.bounds);
   const frames = frameScheduler(paint);
   const navigation = controls(canvas, camera, world, frames.request, onExit);
   const picker = inspection(
      canvas,
      camera,
      world,
      build.palette,
      navigation,
      onInspect,
      frames.inspect
   );
   let maxY = Infinity;
   let requestedLayer = maxY;

   /**
    * Apply camera and slice changes, skipping unchanged hover-only frames.
    * @param seconds Bounded interval since the preceding frame.
    * @param dirty Whether scene or navigation changes require a redraw.
    * @returns Whether navigation is still in motion.
    */
   function paint(seconds: number, dirty: boolean) {
      if (requestedLayer !== maxY) {
         maxY = requestedLayer;
         world.layer(maxY);
         navigation.layer(maxY);
      }
      const moving = dirty && navigation.step(seconds);
      if (dirty) camera.updateMatrixWorld();
      const selectionChanged = picker.update();
      if (dirty || selectionChanged) renderer.render(world.scene, camera);
      return moving;
   }

   let lastWidth = 0,
      lastHeight = 0;

   /**
    * Fit the drawing buffer to a visible container and skip work behind the guide. Takes no inputs.
    * @returns Nothing.
    */
   function resize() {
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!width || !height) return;
      const ratio = Math.min(window.devicePixelRatio, 2, Math.sqrt(4_000_000 / (width * height)));
      if (width === lastWidth && height === lastHeight && ratio === renderer.getPixelRatio())
         return;
      lastWidth = width;
      lastHeight = height;
      renderer.setDrawingBufferSize(width, height, ratio);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      navigation.resize();
      frames.request();
   }

   /**
    * Rebuild cached shadows after a WebGL context recovery. Takes no inputs.
    * @returns Nothing.
    */
   function restore() {
      world.layer(maxY);
      frames.request();
   }

   /**
    * Toggle the unit grid below the model.
    * @param visible Desired grid visibility.
    * @returns Nothing.
    */
   function grid(visible: boolean) {
      backdrop.plane.visible = visible;
      frames.request();
   }

   /** Switch shading without replacing the canvas or resetting navigation.
    * @param mode Requested lighting mode.
    * @returns Nothing.
    */
   function appearance(mode: DisplayMode) {
      world.appearance(mode);
      renderer.shadowMap.enabled = mode === 'lit';
      frames.request();
   }

   /**
    * Slice the model horizontally.
    * @param height Highest visible Y coordinate, inclusive.
    * @returns Nothing.
    */
   function layer(height: number) {
      requestedLayer = Math.floor(height);
      frames.request();
   }

   /**
    * Stop input and redraws, release GPU resources and detach the canvas. Takes no inputs.
    * @returns Nothing.
    */
   function dispose() {
      frames.dispose();
      observer.disconnect();
      canvas.removeEventListener('webglcontextrestored', restore);
      picker.dispose();
      navigation.dispose();
      backdrop.dispose();
      world.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
   }

   const observer = new ResizeObserver(resize);
   host.append(canvas);
   canvas.addEventListener('webglcontextrestored', restore);
   observer.observe(host);
   resize();

   return {
      appearance,
      grid,
      layer,
      dispose,
      reset: navigation.reset,
      mode: navigation.mode,
      zoom: navigation.zoom,
   };
}
