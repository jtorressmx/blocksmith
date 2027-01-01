import { ChevronLeft, ChevronRight, Pause, Play, Rotate3d } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Box3, OrthographicCamera, Vector3 } from 'three';

import { voxelFrame } from '../shared/voxels.ts';
import { rasterize } from '../src/scene/rendering/raster.ts';
import { voxelMeshes, whitePixel } from '../src/scene/workshop/voxelMesh.ts';
import sketch from '../src/viewer/build-island.svg';
import { island, scenes, type Scene } from './islands.ts';

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

/** Fit the full revolution of the model so its center and scale stay fixed while dragging.
 * @param positions Vertex coordinates in XYZ order for the unpartitioned island.
 * @param aspect Canvas width divided by its height.
 * @returns A camera that orbits the central vertical axis at the requested azimuth in radians.
 */
function orbitCamera(positions: Float32Array, aspect: number) {
   const center = new Box3().setFromArray(positions).getCenter(new Vector3());
   const slope = 0.54;
   const cosine = 1 / Math.hypot(1, slope);
   let radius = 0;
   let low = Infinity;
   let high = -Infinity;
   for (let i = 0; i < positions.length; i += 3) {
      const distance = Math.hypot(positions[i] - center.x, positions[i + 2] - center.z);
      radius = Math.max(radius, distance);
      low = Math.min(low, positions[i + 1] - distance * slope);
      high = Math.max(high, positions[i + 1] + distance * slope);
   }
   center.y = (low + high) / 2;
   const height = Math.max(((high - low) * cosine) / 2, radius / aspect) / 0.95;
   const width = height * aspect;
   const camera = new OrthographicCamera(-width, width, height, -height, 0.1, 500);
   return (angle: number) => {
      camera.position.set(Math.sin(angle), slope, Math.cos(angle)).multiplyScalar(150).add(center);
      camera.lookAt(center);
      camera.updateMatrixWorld();
      return camera;
   };
}

/** Attach a horizontal orbit to a single model, drawing only after input.
 * @param canvas Focusable illustration with a constant aspect ratio.
 * @param scene Selected diorama.
 * @param context Drawing target for the software renderer.
 * @returns Cleanup for listeners, pending work and geometry.
 */
function orbit(canvas: HTMLCanvasElement, scene: Scene, context: CanvasRenderingContext2D) {
   const meshes = voxelMeshes(voxelFrame(island(scene)));
   const cameraAt = orbitCamera(meshes[0].positions, canvas.width / canvas.height);
   const full = context.createImageData(canvas.width, canvas.height);
   const preview = context.createImageData(canvas.width / 2, canvas.height / 2);
   let dragging = false;
   const initial = 0.61;
   let angle = initial;
   let frame = 0;
   let start = 0;
   const events = new AbortController();
   const { signal } = events;

   /** Render the current azimuth. No inputs.
    * @returns Nothing.
    */
   function draw() {
      frame = 0;
      const image = dragging ? preview : full;
      if (canvas.width !== image.width) {
         canvas.width = image.width;
         canvas.height = image.height;
      }
      const camera = cameraAt(angle);
      image.data.fill(0);
      rasterize(meshes, camera, whitePixel, image);
      context.putImageData(image, 0, 0);
   }

   /** Schedule a single paint for consecutive input events. No inputs.
    * @returns Nothing.
    */
   function refresh() {
      if (!frame) frame = requestAnimationFrame(draw);
   }

   canvas.addEventListener(
      'pointerdown',
      (event) => {
         if (!event.isPrimary || event.button !== 0) return;
         canvas.setPointerCapture(event.pointerId);
         start = angle + (event.clientX * 6) / canvas.clientWidth;
      },
      { signal }
   );
   canvas.addEventListener(
      'pointermove',
      (event) => {
         if (!event.isPrimary || !canvas.hasPointerCapture(event.pointerId)) return;
         dragging = true;
         angle = start - (event.clientX * 6) / canvas.clientWidth;
         refresh();
      },
      { signal }
   );
   canvas.addEventListener(
      'lostpointercapture',
      () => {
         dragging = false;
         refresh();
      },
      { signal }
   );
   canvas.addEventListener(
      'keydown',
      (event) => {
         if (event.key === 'Home') angle = initial;
         else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
            angle += event.key === 'ArrowLeft' ? 0.25 : -0.25;
         else return;
         event.preventDefault();
         refresh();
      },
      { signal }
   );
   draw();
   return () => {
      events.abort();
      cancelAnimationFrame(frame);
      if (canvas.width !== full.width) {
         canvas.width = full.width;
         canvas.height = full.height;
      }
      for (const mesh of meshes) mesh.geometry.dispose();
   };
}

/** Show one rotatable creation with controls and a static fallback. No inputs.
 * @returns The labeled gallery, including keyboard navigation.
 */
export function Showcase() {
   const [index, select] = useState(0);
   const canvas = useRef<HTMLCanvasElement>(null);
   const [fallback, showSketch] = useState(false);
   const scene = scenes[index];
   const [playing, setPlaying] = useState(!reducedMotion.matches);
   const [visible, setVisible] = useState(false);

   useEffect(() => {
      const target = canvas.current;
      if (!target || fallback) return;
      const observer = new IntersectionObserver(
         ([entry]) => setVisible(entry.intersectionRatio >= 0.3),
         {
            threshold: 0.3,
         }
      );
      observer.observe(target);
      const events = new AbortController();
      reducedMotion.addEventListener('change', () => setPlaying(!reducedMotion.matches), {
         signal: events.signal,
      });
      return () => {
         observer.disconnect();
         events.abort();
      };
   }, [fallback]);

   useEffect(() => {
      if (!playing || !visible) return;
      const timer = window.setTimeout(() => select((index + 1) % scenes.length), 7000);
      return () => window.clearTimeout(timer);
   }, [playing, visible, index]);

   /** Navigate manually and keep the chosen model on screen.
    * @param direction Relative slide offset.
    * @returns Nothing.
    */
   function step(direction: number) {
      setPlaying(false);
      select((index + direction + scenes.length) % scenes.length);
   }

   useEffect(() => {
      const target = canvas.current;
      const context = target?.getContext('2d');
      if (!target || !context) {
         showSketch(true);
         return;
      }
      const dispose = orbit(target, scene, context);
      const fade = reducedMotion.matches
         ? undefined
         : target.animate([{ opacity: 0.35 }, { opacity: 1 }], {
              duration: 320,
              easing: 'ease-out',
           });
      return () => {
         fade?.cancel();
         dispose();
      };
   }, [scene]);

   if (fallback)
      return (
         <figure>
            <img src={sketch} alt="Isla flotante con un roble y una cascada" />
         </figure>
      );
   return (
      <figure className="showcase" aria-label="Construcciones 3D interactivas">
         <div className="stage">
            <svg className="details" viewBox="0 0 600 500" aria-hidden="true">
               <use href={sketch + '#grass'} transform="translate(59 144) scale(.68)" />
               <use href={sketch + '#plan'} transform="translate(524 54) scale(.9)" />
               <use href={sketch + '#plan'} transform="translate(553 68) scale(.9)" />
               <use href={sketch + '#plan'} transform="translate(524 25) scale(.9)" />
               <use href={sketch + '#stone'} transform="translate(556 397) scale(.51)" />
               <use href={sketch + '#plan'} transform="translate(56 403) scale(.55)" />
               <use href={sketch + '#glint'} x="108" y="86" />
               <use href={sketch + '#glint'} x="564" y="222" />
               <use href={sketch + '#glint'} x="85" y="466" />
               <use href={sketch + '#glint'} x="356" y="25" />
            </svg>
            <canvas
               ref={canvas}
               width="1080"
               height="900"
               tabIndex={0}
               onFocus={() => setPlaying(false)}
               onPointerDown={() => setPlaying(false)}
               aria-label={
                  scene +
                  '. Arrastra o usa las flechas izquierda y derecha para girar. Pulsa Inicio para volver a la vista inicial.'
               }
            />
         </div>
         <figcaption>
            <button aria-label="Construcción anterior" onClick={() => step(-1)}>
               <ChevronLeft />
            </button>
            <div className="caption" aria-live={playing ? 'off' : 'polite'} aria-atomic="true">
               <strong>{scene}</strong>
               <span className="hint">
                  <Rotate3d size={16} /> Arrastra para girar
               </span>
               <span className="position">
                  {index + 1} de {scenes.length}
               </span>
            </div>
            <button aria-label="Construcción siguiente" onClick={() => step(1)}>
               <ChevronRight />
            </button>
            <button
               aria-label={playing ? 'Pausar presentación' : 'Reanudar presentación'}
               title={playing ? 'Pausar presentación' : 'Reanudar presentación'}
               onClick={() => setPlaying(!playing)}
            >
               {playing ? <Pause size={16} /> : <Play size={16} />}
            </button>
         </figcaption>
      </figure>
   );
}
