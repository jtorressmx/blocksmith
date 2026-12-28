import { Scene, WebGLRenderer } from 'three';

import type { Build } from '../../shared/types.ts';
import { loadAtlas } from './atlas.ts';
import { chunkGroup } from './chunks.ts';
import type { DisplayMode } from './display.ts';
import { action } from './interactions.ts';
import { loadModels } from './models.ts';
import { bakePalette } from './palette.ts';
import { indexSpace } from './space.ts';

const palettes = new WeakMap<Build, ReturnType<typeof preparePalette>>();

/** Bake interaction variants and complete chest models for isolated inventory swatches.
 * @param build Immutable project snapshot.
 * @returns Shared atlas, original project shapes and a separate preview lookup.
 */
async function preparePalette(build: Build) {
   const palette = build.palette.slice();
   const indices = new Map<string, number>();
   for (const [index, state] of build.palette.entries()) {
      const id = state.split('[')[0];
      let preview = index;
      if (/(?:^|:|_)chest$/.test(id)) {
         const single = state
            .replace(/type=(left|right)/, 'type=single')
            .replace(/facing=\w+/, 'facing=south')
            .replace('waterlogged=true', 'waterlogged=false');
         preview = indices.get(id) ?? palette.indexOf(single);
         if (preview < 0) preview = palette.push(single) - 1;
      }
      if (!indices.has(id)) indices.set(id, preview);
      indices.set(state, preview);
   }
   for (const state of palette) {
      const { next } = action(state);
      if (next && !indices.has(next)) indices.set(next, palette.push(next) - 1);
   }
   const models = await loadModels({ version: build.version, palette });
   const atlas = await loadAtlas(build.version, models);
   const previews = bakePalette(models, atlas, palette);
   const shapes =
      palette.length === build.palette.length ? previews : previews.slice(0, build.palette.length);
   return { atlas, shapes, previews, indices, states: palette };
}

/** Share one pending palette load across consumers of the same snapshot.
 * @param build Project owning the palette.
 * @returns Prepared assets, allowing retries after failed loads.
 */
export function loadPalette(build: Build) {
   const cached = palettes.get(build);
   if (cached) return cached;
   const pending = preparePalette(build).catch((error: unknown) => {
      palettes.delete(build);
      throw error;
   });
   palettes.set(build, pending);
   return pending;
}

/**
 * Configure a transparent antialiased drawing surface. Takes no inputs.
 * @returns A WebGL renderer that can be shared between display modes.
 */
export function createRenderer() {
   try {
      return new WebGLRenderer({ alpha: true, antialias: true });
   } catch {
      throw new Error('WebGL 2 no está disponible. Activa la aceleración gráfica del navegador.');
   }
}

/**
 * Load local assets and prepare project geometry for a viewer or gallery preview.
 * @param build Complete project snapshot.
 * @param display Initial lighting preference shared by previews and the interactive scene.
 * @returns The scene, occupancy index, chunk and lighting controls and a disposer.
 */
export async function loadWorld(build: Build, display: DisplayMode) {
   const { atlas, previews: shapes, indices, states } = await loadPalette(build);
   const space = indexSpace(build.blocks, shapes.length);
   const scene = new Scene();
   const chunks = chunkGroup(space, shapes, atlas, display);
   scene.add(chunks.root);
   return {
      atlas,
      scene,
      chunks,
      space,
      shapes,
      indices,
      states,
      layer: chunks.layer,
      appearance: chunks.appearance,
      dispose,
   };

   /**
    * Release geometry, light textures and the project atlas. Takes no inputs.
    * @returns Nothing.
    */
   function dispose() {
      chunks.dispose();
      atlas.texture.dispose();
      scene.clear();
   }
}

export type World = Awaited<ReturnType<typeof loadWorld>>;
