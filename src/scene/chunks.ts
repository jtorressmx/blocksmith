import {
   Box3,
   BufferAttribute,
   Group,
   type Intersection,
   Matrix4,
   Mesh,
   Ray,
   type Raycaster,
   type ShaderMaterial,
   type Vector3,
} from 'three';

import type { Atlas } from './atlas.ts';
import type { DisplayMode } from './display.ts';
import { meshSurfaces } from './geometry.ts';
import type { Lighting } from './lighting.ts';
import { lightmap } from './lightmap.ts';
import { blockMaterial } from './material.ts';
import { cornerSampler } from './occlusion.ts';
import type { Shape } from './palette.ts';
import type { Block, Region, Space } from './space.ts';
import { type Surfaces, visibleSurfaces } from './visibility.ts';

const batchFaces = 64;
const revealMs = 240;
const inverse = new Matrix4();
const localRay = new Ray();

export class ChunkMesh extends Mesh {
   readonly surfaces: Surfaces;
   readonly positions: Float32Array;
   readonly lighting: BufferAttribute;
   readonly placed: BufferAttribute;
   deformed = false;
   private readonly batches: Box3[] = [];

   /**
    * Create one draw call for a chunk and retain its picking data.
    * @param surfaces Visible surfaces of one material pass.
    * @param material Shared material for this pass.
    * @returns One mesh with independent lighting updates and bounds for picking face batches.
    */
   constructor(surfaces: Surfaces, material: ShaderMaterial) {
      const { geometry, positions, lighting } = meshSurfaces(surfaces);
      super(geometry, material);
      this.positions = positions;
      this.surfaces = surfaces;
      this.lighting = lighting;
      this.placed = new BufferAttribute(new Uint8Array(surfaces.faces.length * 4), 1);
      geometry.setAttribute('placed', this.placed);
      this.matrixAutoUpdate = false;
      if (surfaces.faces.length > batchFaces) {
         const stride = batchFaces * 12;
         for (let i = 0; i < positions.length; i += stride)
            this.batches.push(new Box3().setFromArray(positions.subarray(i, i + stride)));
      }
   }

   /** Update a hinged vertex, retaining conservative picking and frustum bounds.
    * @param index Vertex index in this mesh.
    * @param point Animated position in world coordinates.
    * @returns Nothing.
    */
   moveVertex(index: number, point: Vector3) {
      this.deformed = true;
      const position = this.geometry.getAttribute('position');
      position.setXYZ(index, point.x, point.y, point.z);
      if (position instanceof BufferAttribute) position.addUpdateRange(index * 3, 3);
      position.needsUpdate = true;
      this.geometry.boundingBox?.expandByPoint(point);
      this.geometry.boundingSphere?.expandByPoint(point);
      this.batches[Math.floor(index / (4 * batchFaces))]?.expandByPoint(point);
   }

   /** Test only intersected face batches while retaining Three's UVs and triangle indices.
    * @param raycaster Current camera ray with near and far limits.
    * @param intersects Destination for exact triangle hits in original buffer order.
    * @returns Nothing. Restores the render range even if a material rejects the query.
    */
   override raycast(raycaster: Raycaster, intersects: Intersection[]): void {
      if (!this.batches.length) return super.raycast(raycaster, intersects);
      const { geometry } = this;
      inverse.copy(this.matrixWorld).invert();
      localRay.copy(raycaster.ray).applyMatrix4(inverse);
      if (geometry.boundingBox && !localRay.intersectsBox(geometry.boundingBox)) return;
      const { start, count } = geometry.drawRange;
      const stride = batchFaces * 6;
      try {
         for (let i = 0; i < this.batches.length; i++) {
            if (!localRay.intersectsBox(this.batches[i])) continue;
            const first = Math.max(start, i * stride);
            const end = Math.min(start + count, (i + 1) * stride);
            if (end <= first) continue;
            geometry.setDrawRange(first, end - first);
            super.raycast(raycaster, intersects);
         }
      } finally {
         geometry.setDrawRange(start, count);
      }
   }
}

/**
 * Build static chunk meshes, replacing only regions crossed by a height cut.
 * @param space Indexed project occupancy and bounds.
 * @param palette Preprocessed shapes.
 * @param atlas Shared texture atlas.
 * @param display Lighting mode used for all material passes and layer cuts.
 * @param figures Decorative feet positions and pose indices, outside the collision grid.
 * @param initialCut Highest layer requested while preparing this world.
 * @param lighting Optional vertex samples for the initial cut, in region order.
 * @returns A scene group, visibility and lighting controls, preview data and resource cleanup.
 */
export function chunkGroup(
   space: Space,
   palette: Shape[],
   atlas: Atlas,
   display: DisplayMode,
   figures: Block[] = [],
   initialCut = Infinity,
   lighting?: Lighting
) {
   const root = new Group();
   const table = lightmap();
   const unlit = { value: display === 'unlit' };
   const glow = { value: 0 };
   let firstFrame: number | undefined;
   const solid = blockMaterial(atlas.texture, table.texture, false, unlit, glow);
   const blend = blockMaterial(atlas.texture, table.texture, true, unlit, glow);
   const chunks = new Map<Region, ChunkMesh[]>();
   const population: Region = { cells: figures, bottom: -Infinity, top: Infinity };
   let figureCut = -Infinity;
   let previous = -Infinity;
   let illuminated = false;
   let sampler: ReturnType<typeof cornerSampler> | undefined;

   /**
    * Free any existing geometry for a region.
    * @param region Region to replace or remove.
    * @returns Nothing.
    */
   function remove(region: Region) {
      const meshes = chunks.get(region);
      if (!meshes) return;
      for (const mesh of meshes) {
         root.remove(mesh);
         mesh.geometry.dispose();
      }
      chunks.delete(region);
   }

   /** Upload changed light bytes only, preserving the buffers of unaffected meshes.
    * @param region Region in the same order as the light job.
    * @param passes Nonempty solid and transparent samples for the new geometry.
    * @returns Nothing.
    */
   function applyLight(region: Region, passes: Uint8Array[]) {
      const meshes = chunks.get(region);
      if (!meshes) return;
      for (let i = 0; i < meshes.length; i++) {
         const attribute = meshes[i].lighting;
         const data = passes[i];
         for (let j = 0; j < data.length; j++) {
            if (attribute.array[j] === data[j]) continue;
            attribute.array.set(data);
            attribute.needsUpdate = true;
            break;
         }
      }
   }

   /** Apply prepared lighting or sample locally for cuts and interactions.
    * @param affected Regions to resample when light transport is unchanged, otherwise all.
    * @param baked Optional vertex samples for the current region and face order.
    * @returns Nothing.
    */
   function relight(affected?: Set<Region>, baked?: Lighting) {
      if (unlit.value || illuminated || !chunks.size) return;
      if (!affected) sampler = undefined;
      if (baked) {
         for (const [i, region] of space.regions.entries()) applyLight(region, baked[i]);
         applyLight(population, baked[space.regions.length]);
         illuminated = true;
         return;
      }
      const illuminate = sampler ?? cornerSampler(space, palette, previous);
      if (space.lighting.size(previous) <= 4_194_304) sampler = illuminate;
      for (const region of affected ?? chunks.keys())
         for (const mesh of chunks.get(region) ?? []) illuminate(mesh.surfaces, mesh.lighting);
      illuminated = true;
   }

   /** Switch lighting without replacing mesh and picking buffers.
    * @param mode Requested appearance.
    * @returns Nothing.
    */
   function appearance(mode: DisplayMode) {
      if (display === mode) return;
      display = mode;
      unlit.value = mode === 'unlit';
      relight();
   }

   /** Rebuild the two material passes for one region at the current cut.
    * @param region Occupied region affected by the cut or an interaction.
    * @param maxY Highest visible block coordinate.
    * @returns Nothing.
    */
   function rebuild(region: Region, maxY: number) {
      remove(region);
      if (region.bottom > maxY) return;
      const surfaces = visibleSurfaces(region, space, palette, maxY);
      const meshes: ChunkMesh[] = [];
      if (surfaces.solid.faces.length) meshes.push(new ChunkMesh(surfaces.solid, solid));
      if (surfaces.blend.faces.length) meshes.push(new ChunkMesh(surfaces.blend, blend));
      if (meshes.length) {
         root.add(...meshes);
         chunks.set(region, meshes);
      }
   }

   /** Swap local variants with unchanged neighbor culling, such as both halves of a door.
    * @param changes Occupied positions and target palette indices.
    * @returns Nothing. Hidden regions keep their changes until exposed.
    */
   function change(changes: Block[]) {
      const affected = new Set<Region>();
      let local = illuminated;
      for (const block of changes) {
         const [x, y, z, target] = block;
         const before = palette[space.at(x, y, z)];
         const region = space.replace(block);
         if (!region || y > previous) continue;
         affected.add(region);
         const after = palette[target];
         if (
            before.filter !== after.filter ||
            before.lightMask !== after.lightMask ||
            before.emission !== after.emission
         )
            local = false;
      }
      if (!affected.size) return;
      for (const region of affected) rebuild(region, previous);
      illuminated = false;
      relight(local ? affected : undefined);
   }

   /** Remesh changed regions and adjacent faces while retaining unchanged GPU buffers.
    * @param next Newly indexed cells with the same palette and no figure pass.
    * @param maxY Existing inclusive cutoff, or Infinity for the full project.
    * @param baked Optional exact light samples for the new occupied volume.
    * @returns Nothing. Retained meshes receive updated light from neighboring cells.
    */
   function replace(next: Space, maxY: number, baked?: Lighting) {
      glow.value = 0;
      const affected = new Set<Region>();
      /** Include neighboring meshes whose exposed faces depend on this coordinate.
       * @param x East coordinate.
       * @param y Height coordinate.
       * @param z South coordinate.
       * @returns Nothing.
       */
      function invalidate(x: number, y: number, z: number) {
         for (const region of [
            next.regionAt(x, y, z),
            next.regionAt(x - 1, y, z),
            next.regionAt(x + 1, y, z),
            next.regionAt(x, y - 1, z),
            next.regionAt(x, y + 1, z),
            next.regionAt(x, y, z - 1),
            next.regionAt(x, y, z + 1),
         ])
            if (region) affected.add(region);
      }
      for (const region of space.regions)
         for (const [x, y, z, state] of region.cells)
            if (next.at(x, y, z) !== state) invalidate(x, y, z);
      for (const region of next.regions)
         for (const [x, y, z] of region.cells) if (space.at(x, y, z) < 0) invalidate(x, y, z);
      const retained = new Map<Region, ChunkMesh[]>();
      const movedCut = previous !== space.lighting.layer(maxY);
      for (const [before, meshes] of chunks) {
         const [x, y, z] = before.cells[0];
         const after = next.regionAt(x, y, z);
         if (after && !affected.has(after)) {
            const reordered = baked && before.cells.some((cell, i) => cell !== after.cells[i]);
            if (movedCut || reordered || meshes.some((mesh) => mesh.deformed)) affected.add(after);
         }
         if (!after || affected.has(after)) remove(before);
         else retained.set(after, meshes);
      }
      chunks.clear();
      for (const [region, meshes] of retained) chunks.set(region, meshes);
      space = next;
      previous = space.lighting.layer(maxY);
      for (const region of affected) rebuild(region, previous);
      sampler = undefined;
      illuminated = false;
      relight(undefined, baked);
   }

   /** Mark new and replaced surfaces in a single pass using canonical states, independent of palette order.
    * @param before Occupancy of the most recently rendered view.
    * @param original Canonical states of the previous occupancy.
    * @param current Canonical states of the incoming occupancy.
    * @returns Nothing. One animation clock covers the entire visible batch.
    */
   function reveal(before: Space, original: string[], current: string[]) {
      firstFrame = undefined;
      glow.value = 0;
      for (const [region, meshes] of chunks) {
         if (region === population) continue;
         for (const mesh of meshes) {
            const { owners } = mesh.surfaces;
            const placed = mesh.placed.array;
            let changed = false;
            let value = 0;
            for (let i = 0; i < owners.length; i++) {
               if (owners[i] !== owners[i - 1]) {
                  const [x, y, z, state] = owners[i];
                  value = Number(original[before.at(x, y, z)] !== current[state]);
                  if (value) glow.value = 1;
               }
               if (placed[i * 4] === value) continue;
               placed.fill(value, i * 4, i * 4 + 4);
               changed = true;
            }
            if (changed) mesh.placed.needsUpdate = true;
         }
      }
   }

   /** Fade the active placement highlight over the existing render loop.
    * @param skip Whether to end the effect immediately after a mode or motion preference change.
    * @returns Whether the shared effect needs another frame.
    */
   function animate(skip: boolean) {
      if (!glow.value) return false;
      const now = performance.now();
      firstFrame ??= now;
      glow.value = skip ? 0 : Math.max(0, 1 - (now - firstFrame) / revealMs) ** 2;
      return glow.value > 0;
   }

   /**
    * Update surfaces and light only when a cut crosses an occupied layer.
    * @param maxY Highest visible block coordinate, inclusive.
    * @param baked Initial light samples for this exact cut when prepared off the main thread.
    * @returns Nothing.
    */
   function layer(maxY: number, baked?: Lighting) {
      const cut = maxY >= space.bounds.max.y - 1 ? Infinity : maxY;
      const changed = figures.length && cut !== figureCut;
      if (changed) {
         figureCut = cut;
         population.cells = figures.filter(([, y]) => Math.floor(y) <= cut);
         rebuild(population, Infinity);
      }
      maxY = space.lighting.layer(maxY);
      if (previous === maxY && !changed) return;
      const lower = Math.min(previous, maxY);
      const first = space.lighting.layer(lower + 1) === lower ? lower + 1 : lower;
      for (const region of space.regions) {
         if (region.top < first || region.bottom > Math.max(previous, maxY)) continue;
         rebuild(region, maxY);
      }
      previous = maxY;
      sampler = undefined;
      illuminated = false;
      relight(undefined, baked);
   }

   /**
    * Collect the active vertex arrays. Takes no inputs.
    * @returns World-space positions for preview framing.
    */
   function positions() {
      const arrays: Float32Array[] = [];
      for (const meshes of chunks.values()) for (const mesh of meshes) arrays.push(mesh.positions);
      return arrays;
   }

   /**
    * Release chunk buffers, light table and materials. Takes no inputs.
    * @returns Nothing.
    */
   function dispose() {
      sampler = undefined;
      for (const region of chunks.keys()) remove(region);
      solid.dispose();
      blend.dispose();
      table.texture.dispose();
   }

   layer(initialCut, lighting);
   return {
      root,
      positions,
      change,
      replace,
      reveal,
      animate,
      layer,
      appearance,
      table,
      unlit,
      dispose,
   };
}
