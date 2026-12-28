import { Scene, Vector3, WebGLRenderer } from 'three';

import type { Build, Point, Zone } from '../../shared/types.ts';
import { loadAtlas } from './atlas.ts';
import { chunkGroup } from './chunks.ts';
import type { DisplayMode } from './display.ts';
import { action, pressure } from './interactions.ts';
import { loadModels } from './models.ts';
import { bakePalette, type Shape } from './palette.ts';
import { type Block, indexSpace } from './space.ts';

const palettes = new WeakMap<
   Build,
   { task: ReturnType<typeof preparePalette>; signal?: AbortSignal }
>();

/** Bake interaction variants and complete chest models for isolated inventory swatches.
 * @param build Immutable project snapshot.
 * @param signal Cancels pending model and texture reads for a superseded draft.
 * @returns Shared atlas, original project shapes and a separate preview lookup.
 */
async function preparePalette(build: Build, signal?: AbortSignal) {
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
      const { next } = pressure(state) ?? action(state);
      if (next && !indices.has(next)) indices.set(next, palette.push(next) - 1);
   }
   for (const entity of build.entities ?? []) {
      const key = 'entity:' + entity.id;
      if (!indices.has(key)) indices.set(key, palette.push(key) - 1);
   }
   const models = await loadModels({ version: build.version, palette }, signal);
   const atlas = await loadAtlas(build.version, models, signal);
   const previews = bakePalette(models, atlas, palette);
   const shapes =
      palette.length === build.palette.length ? previews : previews.slice(0, build.palette.length);
   return { atlas, shapes, previews, indices, states: palette };
}

/** Share one pending palette load across consumers of the same snapshot.
 * @param build Project owning the palette.
 * @param signal Cancels pending asset requests when their owning draft is superseded.
 * @returns Prepared assets, allowing retries after failed loads.
 */
export function loadPalette(build: Build, signal?: AbortSignal) {
   const cached = palettes.get(build);
   if (cached && !cached.signal?.aborted) return cached.task;
   const entry = { task: preparePalette(build, signal), signal };
   palettes.set(build, entry);
   void entry.task.then(
      () => {
         entry.signal = undefined;
      },
      () => {
         if (palettes.get(build) === entry) palettes.delete(build);
      }
   );
   return entry.task;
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

/** Rotate a decorative model around its feet without changing its shared swatch.
 * @param shape South-facing species model.
 * @param yaw Clockwise placement angle in degrees.
 * @returns A pose with local corners ready for the chunk and inspection buffers.
 */
export function pose(shape: Shape, yaw: number): Shape {
   const radians = (yaw * Math.PI) / 180;
   const c = Math.cos(radians),
      s = Math.sin(radians);
   return {
      ...shape,
      faces: shape.faces.map((face) => ({
         ...face,
         corners: face.corners.map(([x, y, z]): Point => [x * c - z * s, y, z * c + x * s]),
      })),
   };
}

/**
 * Load local assets and prepare project geometry for a viewer or gallery preview.
 * @param build Complete project snapshot.
 * @param display Initial lighting preference shared by previews and the interactive scene.
 * @param zone Optional selection defining the empty entrance, defaulting to the first planned zone.
 * @param signal Cancels superseded views before allocating geometry.
 * @returns The scene, occupancy and terrain index, chunk and lighting controls and a disposer.
 */
export async function loadWorld(
   build: Build,
   display: DisplayMode,
   zone?: Zone,
   signal?: AbortSignal
) {
   const assets = loadPalette(build, signal);
   const { atlas, previews, indices, states: palette } = await assets;
   signal?.throwIfAborted();
   let space = indexSpace(build.blocks, previews.length, build.layers, zone ?? build.map?.zones[0]);
   const bounds = space.bounds.clone();
   const shapes = previews.slice();
   const states = palette.slice();
   const figures: Block[] = [];
   const point = new Vector3();
   for (const {
      id,
      position: [x, y, z],
      yaw,
   } of build.entities ?? []) {
      const key = 'entity:' + id;
      const model = indices.get(key);
      if (model === undefined) continue;
      const shape = pose(previews[model], yaw);
      figures.push([x, y, z, shapes.push(shape) - 1]);
      states.push(key);
      for (const face of shape.faces)
         for (const [a, b, c] of face.corners) bounds.expandByPoint(point.set(x + a, y + b, z + c));
   }
   const scene = new Scene();
   const chunks = chunkGroup(space, shapes, atlas, display, figures);
   scene.add(chunks.root);
   return {
      atlas,
      bounds,
      figures,
      scene,
      chunks,
      /** Read current occupancy after any compatible replacement. No inputs.
       * @returns The active grid in project coordinates.
       */
      get space() {
         return space;
      },
      replace,
      shapes,
      indices,
      states,
      layer: chunks.layer,
      appearance: chunks.appearance,
      dispose,
   };

   /** Apply a block-only refinement to a compatible world without fetching its assets again.
    * @param next Proposed geometry containing canonical states.
    * @param selection Optional zone retained through the update.
    * @param maxY Active layer cutoff, or Infinity for a complete project.
    * @returns Whether the update fit this palette and could reuse the existing meshes.
    */
   function replace(next: Build, selection: Zone | undefined, maxY: number) {
      if (
         figures.length ||
         next.entities?.length ||
         next.version !== build.version ||
         build.palette.length !== next.palette.length ||
         next.palette.some((state, index) => state !== build.palette[index])
      )
         return false;
      const indexed = indexSpace(
         next.blocks,
         previews.length,
         next.layers,
         selection ?? next.map?.zones[0]
      );
      chunks.replace(indexed, maxY);
      bounds.copy(indexed.bounds);
      space = indexed;
      build = next;
      palettes.set(build, { task: assets });
      return true;
   }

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
