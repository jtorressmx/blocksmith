import { Scene, Vector3, WebGLRenderer } from 'three';

import type { Build, Point, Zone } from '../../shared/types.ts';
import { loadAtlas } from './atlas.ts';
import { chunkGroup } from './chunks.ts';
import type { DisplayMode } from './display.ts';
import { action, pressure } from './interactions.ts';
import type { LightingWorker } from './lighting.ts';
import { loadModels } from './models.ts';
import { bakePalette, type Shape } from './palette.ts';
import { assetSource } from './scope.ts';
import { type Block, indexSpace } from './space.ts';

const palettes = new WeakMap<
   Build['palette'],
   {
      version: string;
      entities: Build['entities'];
      task: ReturnType<typeof preparePalette>;
      signal?: AbortSignal;
   }
>();

/** Bake interaction variants and complete chest models for isolated inventory swatches.
 * @param build Immutable project snapshot.
 * @param signal Cancels pending model and texture reads for a superseded draft.
 * @returns Shared atlas with its active world count, project shapes and preview lookup.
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
   return { atlas, shapes, previews, indices, states: palette, users: 0 };
}

/** Share one load across selections and successive drafts with the same immutable palette.
 * @param build Project owning the palette.
 * @param signal Cancels pending asset requests when their owning draft is superseded.
 * @returns Prepared assets, allowing retries after failed loads.
 */
export function loadPalette(build: Build, signal?: AbortSignal) {
   const source = assetSource(build);
   const { palette, version, entities } = source;
   const cached = palettes.get(palette);
   if (
      cached &&
      !cached.signal?.aborted &&
      cached.version === version &&
      cached.entities === entities
   )
      return cached.task;
   const entry = { version, entities, task: preparePalette(source, signal), signal };
   palettes.set(palette, entry);
   void entry.task.then(
      () => {
         entry.signal = undefined;
      },
      () => {
         if (palettes.get(palette) === entry) palettes.delete(palette);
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
 * Prepare geometry and lease the shared atlas until the last world releases it.
 * @param build Complete project snapshot.
 * @param display Initial lighting preference shared by previews and the interactive scene.
 * @param zone Optional selection defining the entrance while its project cells are empty.
 * @param signal Cancels superseded views before allocating geometry.
 * @param worker Optional background light solver owned by the interactive viewer.
 * @param cut Initial inclusive layer cutoff or Infinity for the entire build.
 * @returns The scene, occupancy and terrain index, chunk and lighting controls and a disposer.
 */
export async function loadWorld(
   build: Build,
   display: DisplayMode,
   zone?: Zone,
   signal?: AbortSignal,
   worker?: LightingWorker,
   cut = Infinity
) {
   const assets = loadPalette(build, signal);
   const shared = await assets;
   const { atlas, previews, indices, states: palette } = shared;
   signal?.throwIfAborted();
   let space = indexSpace(build.blocks, previews.length, build.layers, zone);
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
   const lighting =
      signal && display === 'lit'
         ? await worker?.bake(space, shapes, figures, cut, signal)
         : undefined;
   signal?.throwIfAborted();
   const scene = new Scene();
   const chunks = chunkGroup(space, shapes, atlas, display, figures, cut, lighting);
   shared.users++;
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

   /** Apply a compatible block-only refinement while preserving shared palette ownership.
    * @param next Proposed geometry containing canonical states.
    * @param selection Optional zone retained through the update.
    * @param maxY Active layer cutoff, or Infinity for a complete project.
    * @param signal Cancels a superseded refinement before it can modify active buffers.
    * @returns Whether the update fit this palette and could reuse the existing meshes.
    */
   async function replace(
      next: Build,
      selection: Zone | undefined,
      maxY: number,
      signal: AbortSignal
   ) {
      if (
         figures.length ||
         next.entities?.length ||
         next.version !== build.version ||
         build.palette.length !== next.palette.length ||
         next.palette.some((state, index) => state !== build.palette[index])
      )
         return false;
      const indexed = indexSpace(next.blocks, previews.length, next.layers, selection);
      const lighting = chunks.unlit.value
         ? undefined
         : await worker?.bake(indexed, shapes, figures, maxY, signal);
      signal.throwIfAborted();
      chunks.replace(indexed, maxY, lighting);
      bounds.copy(indexed.bounds);
      space = indexed;
      build = next;
      const { entities } = assetSource(build);
      if (!entities?.length)
         palettes.set(build.palette, { version: build.version, entities, task: assets });
      return true;
   }

   /**
    * Release geometry, light textures and this world's atlas lease. Takes no inputs.
    * @returns Nothing.
    */
   function dispose() {
      chunks.dispose();
      if (--shared.users === 0) atlas.texture.dispose();
      scene.clear();
   }
}

export type World = Awaited<ReturnType<typeof loadWorld>>;
