import { type Box3, Scene, Vector3, WebGLRenderer } from 'three';

import { composeTerrain, terrainChunks, terrainMask } from '../../shared/overworld.ts';
import type { Build, Figure, Frame, Model, Point, Zone } from '../../shared/types.ts';
import type { InteractionEvent } from '../../shared/sounds.ts';
import { complete, schedule } from '../../shared/work.ts';
import { placement } from '../../shared/frames.ts';
import { figureKey, workshopShape } from '../../shared/workshop-placement.ts';
import { type Atlas, loadAtlas } from './rendering/atlas.ts';
import { type chunkGroup, chunkSteps } from './rendering/chunks.ts';
import type { DisplayMode } from './display.ts';
import { action, pressure } from './interactions.ts';
import type { LightingWorker } from './rendering/lighting.ts';
import { loadModels } from './rendering/models.ts';
import { landscape } from './rendering/overworld.ts';
import { bakePalette, type Shape } from './rendering/palette.ts';
import { assetSource } from './scope.ts';
import { type Block, indexSteps } from './space.ts';

type Assets = {
   version: string;
   atlas: Atlas;
   models: Model[];
   states: string[];
   shapes: Shape[];
};

/** Frame the upper terrain and every authored layer without changing collision or lighting bounds.
 * @param bounds Full occupied volume of the scene.
 * @param blocks Authored blocks followed by any background cells.
 * @param modelCount Number of authored blocks, or undefined for a scene without terrain.
 * @returns Independent bounds for the interactive camera and the MCP overview.
 */
export function frameBounds(bounds: Box3, blocks: Build['blocks'], modelCount?: number) {
   const frame = bounds.clone();
   if (modelCount !== undefined) {
      frame.min.y = Math.max(frame.min.y, frame.max.y - 32);
      for (let i = 0; i < modelCount; i++) frame.min.y = Math.min(frame.min.y, blocks[i][1]);
   }
   return frame;
}

const palettes = new WeakMap<
   Build['palette'],
   {
      version: string;
      entities: Build['entities'];
      task: ReturnType<typeof preparePalette>;
      signal?: AbortSignal;
   }
>();

/** Set the six bookshelf properties from a bit mask, preserving the facing.
 * @param state Canonical chiseled bookshelf state.
 * @param mask Occupied slots in reading order, starting with the low bit.
 * @returns A state key suitable for the viewer palette.
 */
function books(state: string, mask: number) {
   return state.replace(
      /(slot_([0-5])_occupied=)\w+/g,
      (_, key: string, slot: string) => key + Boolean(mask & (1 << Number(slot)))
   );
}

/** Resolve new variants while retaining installed models for states already on screen.
 * @param build Immutable project snapshot.
 * @param signal Cancels pending model and texture reads for a superseded draft.
 * @param previous Assets from the same Java release, if available.
 * @returns Shared atlas with its active world count, project shapes and preview lookup.
 */
async function preparePalette(build: Build, signal?: AbortSignal, previous?: Assets) {
   const palette = build.palette.slice();
   const indices = new Map<string, number>();
   const shelves = new Set<string>();
   for (const [index, state] of build.palette.entries()) {
      const id = state.split('[')[0];
      if (id === 'minecraft:chiseled_bookshelf' && state.includes('slot_0_occupied='))
         shelves.add(books(state, 0));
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
   for (const shelf of shelves)
      for (const key of [shelf, books(shelf, 63)])
         if (!indices.has(key)) indices.set(key, palette.push(key) - 1);
   for (const entity of build.entities ?? []) {
      const key = figureKey(entity);
      if (!indices.has(key)) indices.set(key, palette.push(key) - 1);
      if ('facing' in entity && !entity.item) {
         const book = figureKey({ ...entity, item: 'book' });
         if (!indices.has(book)) indices.set(book, palette.push(book) - 1);
      }
   }
   if (
      palette.some((state) =>
         /^(?:minecraft:)?(?:water|bubble_column|kelp(?:_plant)?|(?:tall_)?seagrass)(?:\[|$)|waterlogged=true/.test(
            state
         )
      )
   ) {
      for (let level = 0; level <= 8; level++) {
         const state = 'minecraft:water[level=' + level + ']';
         if (!indices.has(state)) indices.set(state, palette.push(state) - 1);
      }
   }
   const { version } = build;
   const known = new Map(previous?.models.map((model, i) => [previous.states[i], model]));
   for (const state of palette) {
      const asset = build.workshop?.[state.split('[')[0]];
      if (asset && !known.has(state)) known.set(state, workshopShape(state, asset));
   }
   const missing = palette.filter((state) => !known.has(state));
   const added = await loadModels({ version, palette: missing }, signal);
   let index = 0;
   const models = palette.map((state) => known.get(state) ?? added[index++]);
   const atlas = await loadAtlas(version, models, signal, previous?.atlas, build.workshop);
   const previews = bakePalette(models, atlas, palette);
   for (const shelf of shelves) {
      const empty = previews[palette.indexOf(shelf)];
      const full = previews[palette.indexOf(books(shelf, 63))];
      const filled = new Map(full.faces.map((face) => [face.slot, face]));
      for (let mask = 1; mask < 63; mask++) {
         const key = books(shelf, mask);
         if (indices.has(key)) continue;
         const faces = empty.faces.map((face) =>
            face.slot !== undefined && mask & (1 << face.slot)
               ? (filled.get(face.slot) ?? face)
               : face
         );
         indices.set(key, palette.push(key) - 1);
         previews.push({ ...empty, faces });
      }
   }
   const shapes =
      palette.length === build.palette.length ? previews : previews.slice(0, build.palette.length);
   return { version, models, atlas, shapes, previews, indices, states: palette, users: 0 };
}

/** Share one load across selections, seeding palette changes from the displayed assets.
 * @param build Project owning the palette.
 * @param signal Cancels pending asset requests when their owning draft is superseded.
 * @param previous Previously displayed models and atlas, never reused across versions.
 * @returns Prepared assets, allowing retries after failed loads.
 */
export function loadPalette(build: Build, signal?: AbortSignal, previous?: Assets) {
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
   const prior = previous?.version === version ? previous : undefined;
   const entry = { version, entities, task: preparePalette(source, signal, prior), signal };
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
 * Configure a transparent drawing surface.
 * @param antialias Enable native multisampling for fixed renderers.
 * @returns A WebGL renderer that can be shared between display modes.
 */
export function createRenderer(antialias = true) {
   try {
      return new WebGLRenderer({ alpha: true, antialias });
   } catch {
      throw new Error('WebGL 2 no está disponible. Activa la aceleración gráfica del navegador.');
   }
}

/** Rotate a resident figure around its feet or the center of its mounted frame.
 * @param shape South-facing decorative geometry.
 * @param figure Project position and rotation, including the mounted item turn.
 * @returns The rendered anchor and transformed local geometry.
 */
export function pose(shape: Shape, figure: Figure) {
   const { position, yaw, pitch } = placement(figure);
   const turn = 'facing' in figure ? ((figure.rotation ?? 0) * Math.PI) / 4 : 0;
   const cos = Math.cos(turn),
      sin = Math.sin(turn);
   const radians = (yaw * Math.PI) / 180;
   const c = Math.cos(radians),
      s = Math.sin(radians);
   const posed: Shape = {
      ...shape,
      faces: shape.faces.map((face) => ({
         ...face,
         corners: face.corners.map(([x, y, z]): Point => {
            if (turn && face.moving) [x, y] = [x * cos + y * sin, y * cos - x * sin];
            if (pitch) return [x, -Math.sign(pitch) * z, Math.sign(pitch) * y];
            return [x * c - z * s, y, z * c + x * s];
         }),
      })),
   };
   return { position, posed };
}

/** Check state meanings and texture coordinates before borrowing visible surface buffers.
 * @param before Assets used by the old chunks.
 * @param after Assets for the incoming geometry.
 * @returns Whether all shared terrain indices and texture rectangles remain compatible.
 */
function compatible(before: Assets, after: Assets) {
   if (before === after) return true;
   if (before.version !== after.version || before.atlas.side !== after.atlas.side) return false;
   const length = Math.min(before.shapes.length, after.shapes.length);
   for (let i = 0; i < length; i++) if (before.states[i] !== after.states[i]) return false;
   for (const [key, tile] of before.atlas.tiles) {
      const next = after.atlas.tiles.get(key);
      if (next && (tile.x !== next.x || tile.y !== next.y || tile.size !== next.size)) return false;
   }
   return true;
}

type WorldOptions = {
   workspace?: string;
   zone?: Zone;
   signal?: AbortSignal;
   worker?: LightingWorker;
   cut?: number;
   source?: {
      assets: Assets;
      chunks: ReturnType<typeof chunkGroup>;
   };
};

/** Build the viewer index and geometry while the worker computes lighting from the same cells.
 * @param build Complete project or scoped snapshot.
 * @param display Initial lighting preference shared by previews and the interactive scene.
 * @param options Optional viewer context.
 * @param options.workspace Project ID for a directory thumbnail.
 * @param options.zone Selection defining the empty entrance, defaulting to the first planned zone.
 * @param options.signal Cancels superseded views before allocating geometry.
 * @param options.worker Background light solver owned by the interactive viewer.
 * @param options.cut Initial inclusive layer cutoff or Infinity for the entire build.
 * @param options.source Previously displayed terrain available for reuse.
 * @param options.source.assets Installed models and atlas for the previous view.
 * @param options.source.chunks Source passes for unchanged regions.
 * @returns The scene, occupancy and terrain index, chunk and lighting controls and a disposer.
 */
export async function loadWorld(
   build: Build,
   display: DisplayMode,
   { zone, signal, worker, cut = Infinity, source, workspace }: WorldOptions = {}
) {
   const terrain =
      build.world && !zone && assetSource(build) === build
         ? await landscape(build.id, terrainChunks(build.world), signal, workspace)
         : undefined;
   const materials = terrain ? { ...build, palette: build.palette.concat(terrain.palette) } : build;
   const shared = await loadPalette(materials, signal, source?.assets);
   const { atlas, previews, indices, states: palette } = shared;
   signal?.throwIfAborted();
   const shapes = previews.slice();
   const states = palette.slice();
   const figures: Block[] = [];
   const displays = new Map<number, Frame>();
   for (const figure of build.entities ?? []) {
      const key = figureKey(figure);
      const model = indices.get(key);
      if (model === undefined) continue;
      const { position, posed } = pose(previews[model], figure);
      const index = shapes.push(posed) - 1;
      figures.push([...position, index]);
      if ('facing' in figure) displays.set(index, figure);
      states.push(key);
   }
   const mask =
      terrain &&
      terrainMask(
         shapes.slice(build.palette.length, build.palette.length + terrain.palette.length)
      );
   const combined = terrain ? composeTerrain(build, terrain, mask) : undefined;
   const lighting =
      signal && display !== 'unlit'
         ? worker?.bake(combined ?? build, shapes, figures, cut, signal, combined?.buried)
         : undefined;
   const indexing = indexSteps(
      combined?.blocks ?? build.blocks,
      previews.length,
      build.layers,
      zone ?? build.map?.zones[0],
      combined?.buried
   );
   const space = signal ? await schedule(indexing, signal) : complete(indexing);
   signal?.throwIfAborted();
   const bounds = frameBounds(space.bounds, build.blocks, combined?.modelCount);
   const point = new Vector3();
   for (const [x, y, z, index] of figures)
      for (const face of shapes[index].faces)
         for (const [a, b, c] of face.corners) bounds.expandByPoint(point.set(x + a, y + b, z + c));
   const scene = new Scene();
   const inherited =
      source && source.chunks.pristine && compatible(source.assets, shared)
         ? source.chunks.share(space, cut)
         : undefined;
   const meshing = chunkSteps(space, shapes, atlas, display, figures, cut, inherited, !!lighting);
   const chunks = signal ? await schedule(meshing, signal) : complete(meshing);
   if (lighting && signal) {
      try {
         await schedule(chunks.illuminate(await lighting), signal);
      } catch (error) {
         chunks.dispose();
         throw error;
      }
   }
   shared.users++;
   scene.add(chunks.root);
   return {
      assets: shared,
      atlas,
      bounds,
      figures,
      useFrame,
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

   /** Rotate authored items or toggle a sample book in a previously empty frame.
    * @param index Unique figure index from the picked geometry.
    * @returns The matching local effect, or undefined for a non-frame.
    */
   function useFrame(index: number): InteractionEvent | undefined {
      const frame = displays.get(index);
      if (!frame) return;
      const sample = !frame.item;
      const remove = sample && states[index] !== figureKey(frame);
      const next = sample
         ? { ...frame, item: remove ? undefined : 'book', rotation: 0 }
         : { ...frame, rotation: ((frame.rotation ?? 0) + 1) % 8 };
      const key = figureKey(next);
      const base = indices.get(key);
      if (base === undefined) return;
      shapes[index] = pose(previews[base], next).posed;
      states[index] = key;
      if (!sample) displays.set(index, next);
      chunks.updateFigures();
      return `entity.${frame.id}.${sample ? (remove ? 'remove_item' : 'add_item') : 'rotate_item'}`;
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
