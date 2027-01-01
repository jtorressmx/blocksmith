import { RotateCcw, SquareTerminal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Box3, Vector3 } from 'three';

import { voxelFrame } from '../shared/voxels.ts';
import { frameThumbnail } from '../src/scene/rendering/framing.ts';
import { rasterize } from '../src/scene/rendering/raster.ts';
import { voxelMeshes, whitePixel } from '../src/scene/workshop/voxelMesh.ts';
import sketch from '../src/viewer/build-island.svg';
import type { windmillDemo } from './windmill.ts';

declare const __WINDMILL__: ReturnType<typeof windmillDemo>;
const prompt = 'Crea un molino de viento con aspas blancas.';

/** Fit the complete template once, then draw only the blocks placed so far.
 * @param context Canvas receiving the demonstration.
 * @returns A renderer accepting the highest visible layer and the template's vertical limits.
 */
function prepare(context: CanvasRenderingContext2D) {
   const { design, ground } = __WINDMILL__;
   const grid = voxelFrame(design);
   const { width, height } = context.canvas;
   const image = context.createImageData(width, height);
   const bounds = new Box3(new Vector3(), new Vector3(...grid.size));
   const complete = voxelMeshes(grid);
   const camera = frameThumbnail(
      complete.map((mesh) => mesh.positions),
      bounds,
      width / height,
      new Vector3(0.56, 0.42, 1).normalize()
   );
   for (const mesh of complete) mesh.geometry.dispose();
   const top = grid.size[1] - 1;
   /** Show a horizontal cut of the model from a fixed angle.
    * @param layer Highest included layer, from meadow through blade tip.
    * @returns Nothing.
    */
   function draw(layer: number) {
      const meshes = voxelMeshes({
         ...grid,
         at: (x, y, z) => (y <= layer ? grid.at(x, y, z) : ''),
      });
      try {
         image.data.fill(0);
         rasterize(meshes, camera, whitePixel, image);
         context.putImageData(image, 0, 0);
      } finally {
         for (const mesh of meshes) mesh.geometry.dispose();
      }
   }
   return { ground, top, draw };
}

/** Type the example request and assemble the bundled template once in view. No inputs.
 * @returns A replayable demonstration or a static illustration when canvas is unavailable.
 */
export function BuildDemo() {
   const canvas = useRef<HTMLCanvasElement>(null);
   const [run, replay] = useState(0);
   const [typed, write] = useState(0);
   const [fallback, showSketch] = useState(false);

   useEffect(() => {
      const target = canvas.current;
      const context = target?.getContext('2d');
      if (!target || !context) {
         showSketch(true);
         return;
      }
      const { ground, top, draw } = prepare(context);
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
      let timer: number;
      let count = 0;
      let layer = ground;
      /** Advance one character or one block layer. No inputs.
       * @returns Nothing.
       */
      function advance() {
         if (count < prompt.length) {
            write(++count);
            timer = window.setTimeout(advance, count === prompt.length ? 240 : 38);
         } else if (layer < top) {
            draw(++layer);
            if (layer < top) timer = window.setTimeout(advance, 90);
         }
      }

      const observer = new IntersectionObserver(
         ([entry]) => {
            if (entry.intersectionRatio >= 0.45) {
               observer.disconnect();
               advance();
            }
         },
         { threshold: 0.45 }
      );
      /** Skip typing and construction when less motion is requested. No inputs.
       * @returns Nothing.
       */
      function finish() {
         observer.disconnect();
         window.clearTimeout(timer);
         write(prompt.length);
         draw(top);
      }
      reduced.addEventListener('change', finish);
      if (reduced.matches) finish();
      else {
         write(0);
         draw(ground);
         observer.observe(target);
      }
      return () => {
         observer.disconnect();
         window.clearTimeout(timer);
         reduced.removeEventListener('change', finish);
      };
   }, [run]);

   if (fallback) return <img src={sketch} alt="Isla flotante con un roble y una cascada" />;
   return (
      <figure className="demo">
         <figcaption>
            <SquareTerminal aria-hidden="true" size={20} />
            <span aria-hidden="true" className="prompt" data-prompt={prompt}>
               <span className={typed < prompt.length ? 'typing' : ''}>
                  {prompt.slice(0, typed)}
               </span>
            </span>
            <button
               title="Repetir demostración"
               aria-label="Repetir demostración"
               onClick={() => replay(run + 1)}
            >
               <RotateCcw size={17} />
            </button>
         </figcaption>
         <canvas
            ref={canvas}
            width="840"
            height="640"
            role="img"
            aria-label={prompt + ' Vista 3D del plano Molino de viento de Blocksmith.'}
         />
      </figure>
   );
}
