import { BufferAttribute } from 'three';

import type { Lighting, LightRequest } from './lighting.ts';
import { cornerSampler } from './occlusion.ts';
import { type Block, indexSpace, type Region } from '../space.ts';
import { visibleSurfaces } from './visibility.ts';

/** Solve both light channels for a complete view and transfer only the visible vertex bytes.
 * @param event Packed occupancy, palette, figure poses and the requested cutoff.
 * @returns Nothing. The final entry contains the separate figure pass.
 */
self.onmessage = (event: MessageEvent<LightRequest>) => {
   const { cells, shapes, figures, cut } = event.data;
   const blocks: Block[] = [];
   for (let i = 0; i < cells.length; i += 4)
      blocks.push([cells[i], cells[i + 1], cells[i + 2], cells[i + 3]]);
   const space = indexSpace(blocks, shapes.length, undefined, undefined, event.data.buried);
   const ceiling = space.lighting.layer(cut);
   const sample = cornerSampler(space, shapes, ceiling);
   const result: Lighting = [];
   const transfer: ArrayBuffer[] = [];

   /** Match the opaque and transparent draw order, omitting empty passes.
    * @param region One render region or the visible figure collection.
    * @param maxY Last visible layer for this pass.
    * @returns Nothing. Adds one entry even for a hidden region.
    */
   function illuminate(region: Region, maxY: number) {
      const passes: Uint8Array[] = [];
      result.push(passes);
      if (region.bottom > maxY) return;
      const { solid, blend } = visibleSurfaces(region, space, shapes, maxY);
      for (const surfaces of [solid, blend]) {
         if (!surfaces.faces.length) continue;
         const bytes = new Uint8Array(surfaces.faces.length * 12);
         sample(surfaces, new BufferAttribute(bytes, 3));
         passes.push(bytes);
         transfer.push(bytes.buffer);
      }
   }

   for (const region of space.regions) illuminate(region, ceiling);
   const visible =
      cut >= space.bounds.max.y - 1 ? figures : figures.filter(([, y]) => Math.floor(y) <= cut);
   illuminate({ cells: visible, bottom: -Infinity, top: Infinity }, Infinity);
   postMessage(result, { transfer });
};
