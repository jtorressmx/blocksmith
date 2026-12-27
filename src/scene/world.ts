import { Scene, WebGLRenderer } from 'three';

import type { Build } from '../../shared/types.ts';
import { loadAtlas } from './atlas.ts';
import { chunkGroup } from './chunks.ts';
import { daylight } from './daylight.ts';
import { loadModels } from './models.ts';
import { bakePalette } from './palette.ts';
import { indexSpace } from './space.ts';

/**
 * Configure a transparent antialiased drawing surface. Takes no inputs.
 * @returns A WebGL renderer ready for cached daylight shadows.
 */
export function createRenderer() {
   try {
      const renderer = new WebGLRenderer({ alpha: true, antialias: true });
      renderer.shadowMap.enabled = true;
      return renderer;
   } catch {
      throw new Error('WebGL 2 no está disponible. Activa la aceleración gráfica del navegador.');
   }
}

/**
 * Load local assets and prepare project geometry for a viewer or gallery preview.
 * @param build Complete project snapshot.
 * @param preview Whether to use lower-resolution gallery lighting.
 * @returns The lit scene, occupancy index, chunk controls and a disposer.
 */
export async function loadWorld(build: Build, preview: boolean) {
   const models = await loadModels(build);
   const atlas = await loadAtlas(build.version, models);
   const shapes = bakePalette(models, atlas);
   const space = indexSpace(build.blocks);
   const scene = new Scene();
   const chunks = chunkGroup(space, shapes, atlas);
   scene.add(chunks.root);
   const light = daylight(scene, space.bounds, preview);

   /**
    * Recompute the shadow once when visible geometry changes.
    * @param maxY Highest visible block coordinate.
    * @returns Nothing.
    */
   function layer(maxY: number) {
      chunks.layer(maxY);
      light.shadow.needsUpdate = true;
   }

   /**
    * Release all project-owned graphics resources. Takes no inputs.
    * @returns Nothing.
    */
   function dispose() {
      chunks.dispose();
      atlas.texture.dispose();
      light.dispose();
      scene.clear();
   }

   return { atlas, scene, chunks, space, shapes, layer, dispose };
}

export type World = Awaited<ReturnType<typeof loadWorld>>;
