import { Scene, WebGLRenderer } from 'three';

import type { Build } from '../../shared/types.ts';
import { loadAtlas } from './atlas.ts';
import { chunkGroup } from './chunks.ts';
import { daylight } from './daylight.ts';
import type { DisplayMode } from './display.ts';
import { loadModels } from './models.ts';
import { bakePalette } from './palette.ts';
import { indexSpace } from './space.ts';

const palettes = new WeakMap<Build, ReturnType<typeof preparePalette>>();

/** Bake project textures and complete chest models for isolated inventory swatches.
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
   const models = await loadModels({ version: build.version, palette });
   const atlas = await loadAtlas(build.version, models);
   const previews = bakePalette(models, atlas, palette);
   const shapes =
      palette.length === build.palette.length ? previews : previews.slice(0, build.palette.length);
   return { atlas, shapes, previews, indices };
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
 * @param preview Whether to use lower-resolution gallery lighting.
 * @param display Whether to apply daylight and ambient shading or preserve unlit textures.
 * @returns The scene, occupancy index, chunk and lighting controls and a disposer.
 */
export async function loadWorld(build: Build, preview: boolean, display: DisplayMode) {
   const { atlas, shapes } = await loadPalette(build);
   const space = indexSpace(build.blocks);
   const scene = new Scene();
   const world = {
      atlas,
      scene,
      chunks: chunkGroup(space, shapes, atlas, display),
      space,
      shapes,
      layer,
      appearance,
      dispose,
   };
   scene.add(world.chunks.root);
   let light = display === 'lit' ? daylight(scene, space.bounds, preview) : undefined;
   let cutoff = Infinity;

   /** Rebuild the visible material passes while retaining the camera and floor grid.
    * @param mode Requested lighting mode.
    * @returns Nothing when the mode is already active or after switching.
    */
   function appearance(mode: DisplayMode) {
      if (mode === display) return;
      scene.remove(world.chunks.root);
      world.chunks.dispose();
      light?.dispose();
      world.chunks = chunkGroup(space, shapes, atlas, mode, cutoff);
      scene.add(world.chunks.root);
      light = mode === 'lit' ? daylight(scene, space.bounds, preview) : undefined;
      display = mode;
   }

   /**
    * Update visible geometry and invalidate any cached shadow.
    * @param maxY Highest visible block coordinate.
    * @returns Nothing.
    */
   function layer(maxY: number) {
      cutoff = maxY;
      world.chunks.layer(maxY);
      if (light) light.shadow.needsUpdate = true;
   }

   /**
    * Release all project-owned graphics resources. Takes no inputs.
    * @returns Nothing.
    */
   function dispose() {
      world.chunks.dispose();
      atlas.texture.dispose();
      light?.dispose();
      scene.clear();
   }

   return world;
}

export type World = Awaited<ReturnType<typeof loadWorld>>;
