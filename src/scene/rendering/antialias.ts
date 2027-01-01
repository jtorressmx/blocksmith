import {
   type Camera,
   type Scene,
   ShaderMaterial,
   Vector2,
   type WebGLRenderer,
   WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { CopyShader } from 'three/addons/shaders/CopyShader.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

import type { Graphics } from '../display.ts';

/** Switch edge smoothing without replacing the canvas or its input handlers.
 * @param renderer Viewer renderer with native canvas multisampling disabled.
 * @returns MSAA support, a display-space draw pass and cleanup for its optional framebuffer.
 */
export function antialiasing(renderer: WebGLRenderer) {
   const supportsMSAA = renderer.capabilities.maxSamples >= 4;
   const resolution = new Vector2();
   const target = new WebGLRenderTarget(1, 1, { resolveDepthBuffer: false });
   const uniforms = {
      tDiffuse: { value: target.texture },
      resolution: { value: resolution },
      opacity: { value: 1 },
   };
   const copy = new ShaderMaterial({
      ...CopyShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
   });
   const fxaa = new ShaderMaterial({
      ...FXAAShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
   });
   const screen = new FullScreenQuad(copy);
   let active = false;

   /** Draw directly or resolve the selected filter at the current buffer size.
    * @param scene Visible world including the backdrop and overlays.
    * @param camera Current viewpoint.
    * @param mode Filter to use, with FXAA as fallback when multisampling is unavailable.
    * @returns Nothing. Restores the default framebuffer after offscreen rendering.
    */
   function render(scene: Scene, camera: Camera, mode: Graphics['antialias']) {
      const samples = mode === 'msaa' && supportsMSAA ? 4 : 0;
      if (active && (mode === 'off' || samples !== target.samples)) {
         target.dispose();
         active = false;
      }
      if (mode === 'off') {
         renderer.render(scene, camera);
         return;
      }
      const { width, height } = renderer.domElement;
      target.samples = samples;
      target.setSize(width, height);
      active = true;
      try {
         renderer.setRenderTarget(target);
         renderer.render(scene, camera);
      } finally {
         renderer.setRenderTarget(null);
      }
      resolution.set(1 / width, 1 / height);
      screen.material = samples ? copy : fxaa;
      screen.render(renderer);
   }

   /** Release the optional framebuffer and both shader programs. No inputs.
    * @returns Nothing.
    */
   function dispose() {
      target.dispose();
      screen.dispose();
      copy.dispose();
      fxaa.dispose();
   }

   return { supportsMSAA, render, dispose };
}
