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

import { cellKey } from '../../../shared/map.ts';
import { complete } from '../../../shared/work.ts';
import type { Atlas } from './atlas.ts';
import type { DisplayMode } from '../display.ts';
import { meshSurfaces } from './geometry.ts';
import type { Lighting } from './lighting.ts';
import { lightmap } from './lightmap.ts';
import { blockMaterial } from './material.ts';
import { casterLayer, solarUniforms } from './shadows.ts';
import { cornerSampler } from './occlusion.ts';
import type { Shape } from './palette.ts';
import { type Block, type Region, type Space, unchangedRegions } from '../space.ts';
import { type Surfaces, visibleSurfaces } from './visibility.ts';

const batchFaces = 64;
const revealMs = 240;
const inverse = new Matrix4();
const localRay = new Ray();

export class ChunkMesh extends Mesh {
   readonly surfaces: Surfaces;
   positions: Float32Array;
   lighting: BufferAttribute;
   placed: BufferAttribute;
   deformed = false;
   private users = { count: 1 };
   private batches: Box3[] = [];

   /** Check whether a preceding view already holds these GPU buffers. No inputs.
    * @returns True for borrowed geometry that has not been changed locally.
    */
   get shared() {
      return this.users.count > 1;
   }

   /**
    * Create a draw call, optionally borrowing an unchanged pass until either view writes.
    * @param surfaces Visible surfaces of one material pass.
    * @param material Shared material for this pass.
    * @param source Matching undeformed geometry from an active or retained view.
    * @returns One mesh with shared picking data and independent material uniforms.
    */
   constructor(surfaces: Surfaces, material: ShaderMaterial, source?: ChunkMesh) {
      const { geometry, positions, lighting } = source ?? meshSurfaces(surfaces);
      super(geometry, material);
      if (!material.transparent) this.layers.enable(casterLayer);
      this.positions = positions;
      this.surfaces = surfaces;
      this.lighting = lighting;
      this.matrixAutoUpdate = false;
      if (source) {
         this.users = source.users;
         this.users.count++;
         this.placed = source.placed;
         this.batches = source.batches;
         return;
      }
      this.placed = new BufferAttribute(new Uint8Array(surfaces.faces.length * 4), 1);
      geometry.setAttribute('placed', this.placed);
      if (surfaces.faces.length > batchFaces) {
         const stride = batchFaces * 12;
         for (let i = 0; i < positions.length; i += stride)
            this.batches.push(new Box3().setFromArray(positions.subarray(i, i + stride)));
      }
   }

   /** Detach shared buffers before changing positions, lighting or highlights. No inputs.
    * @returns Nothing. Other views keep their original GPU allocation.
    */
   writable() {
      if (this.users.count === 1) return;
      this.users.count--;
      this.users = { count: 1 };
      const { geometry, positions, lighting } = meshSurfaces(this.surfaces);
      lighting.array.set(this.lighting.array);
      this.lighting = lighting;
      this.positions = positions;
      this.placed = this.placed.clone();
      geometry.setAttribute('placed', this.placed);
      this.geometry = geometry;
      this.batches = this.batches.map((box) => box.clone());
   }

   /** Release this mesh's share of the GPU buffers. No inputs.
    * @returns Nothing.
    */
   release() {
      if (--this.users.count === 0) this.geometry.dispose();
   }

   /** Update a hinged vertex without deforming other views of the same chunk.
    * @param index Vertex index in this mesh.
    * @param point Animated position in world coordinates.
    * @returns Nothing.
    */
   moveVertex(index: number, point: Vector3) {
      this.writable();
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

/** Construct an immediate preview without scheduling work on another frame.
 * @param space Indexed preview occupancy.
 * @param palette Preprocessed shapes.
 * @param atlas Shared texture atlas.
 * @param display Lighting mode for the preview.
 * @param figures Optional posed figures outside the occupancy grid.
 * @returns Complete mesh and lighting controls.
 */
export function chunkGroup(
   space: Space,
   palette: Shape[],
   atlas: Atlas,
   display: DisplayMode,
   figures: Block[] = []
) {
   return complete(chunkSteps(space, palette, atlas, display, figures));
}

/**
 * Stage terrain independently of light transport, releasing borrowed buffers on cancellation.
 * @param space Indexed project occupancy and bounds.
 * @param palette Preprocessed shapes.
 * @param atlas Shared texture atlas.
 * @param display Lighting mode used for all material passes and layer cuts.
 * @param figures Decorative feet positions and pose indices, outside the collision grid.
 * @param initialCut Highest layer requested while preparing this world.
 * @param inherited Unchanged passes from the preceding view with matching atlas coordinates.
 * @param deferLight Wait for a concurrent light pass before sampling the initial view.
 * @returns Steps producing a scene group, visibility, lighting and cleanup controls.
 */
export function* chunkSteps(
   space: Space,
   palette: Shape[],
   atlas: Atlas,
   display: DisplayMode,
   figures: Block[] = [],
   initialCut = Infinity,
   inherited?: Map<Region, ChunkMesh[]>,
   deferLight = false
) {
   const root = new Group();
   const shadows = { uniforms: solarUniforms(), dirty: true };
   const table = lightmap();
   const unlit = { value: display === 'unlit' };
   const blockLight = { value: display === 'lit' };
   const glow = { value: 0 };
   let firstFrame: number | undefined;
   const solid = blockMaterial(
      atlas.texture,
      table.texture,
      false,
      unlit,
      blockLight,
      glow,
      shadows.uniforms
   );
   const blend = blockMaterial(
      atlas.texture,
      table.texture,
      true,
      unlit,
      blockLight,
      glow,
      shadows.uniforms
   );
   const chunks = new Map<Region, ChunkMesh[]>();
   const population: Region = { cells: figures, bottom: -Infinity, top: Infinity };
   const streams: Region = { cells: [], bottom: -Infinity, top: Infinity };
   let figureCut = -Infinity;
   let previous = -Infinity;
   let illuminated = false;
   let edited = false;
   let sampler: ReturnType<typeof cornerSampler> | undefined;

   /**
    * Release the current view's reference to the geometry of a region.
    * @param region Region to replace or remove.
    * @returns Nothing.
    */
   function remove(region: Region) {
      const meshes = chunks.get(region);
      if (!meshes) return;
      for (const mesh of meshes) {
         root.remove(mesh);
         mesh.release();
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
            const mesh = meshes[i];
            mesh.writable();
            mesh.lighting.array.set(data);
            mesh.lighting.needsUpdate = true;
            break;
         }
      }
   }

   /** Sample locally for cuts, interactions and previews without worker lighting.
    * @param affected Regions to resample when light transport is unchanged, otherwise all.
    * @returns Nothing.
    */
   function relight(affected?: Set<Region>) {
      if (unlit.value || illuminated || !chunks.size) return;
      if (!affected) sampler = undefined;
      const illuminate = sampler ?? cornerSampler(space, palette, previous);
      if (space.lighting.size(previous) <= 4_194_304) sampler = illuminate;
      for (const region of affected ?? chunks.keys())
         for (const mesh of chunks.get(region) ?? []) {
            mesh.writable();
            illuminate(mesh.surfaces, mesh.lighting);
         }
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
      blockLight.value = mode === 'lit';
      relight();
   }

   /** Create the two material passes for a dirty region at the current cut.
    * @param region Occupied region affected by the cut or an interaction.
    * @param maxY Highest visible block coordinate.
    * @returns Nothing.
    */
   function rebuild(region: Region, maxY: number) {
      shadows.dirty = true;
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

   /** Swap local variants and prevent retaining simulated interactions as saved geometry.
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
         if (region) edited = true;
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

   /** Remesh flowing water and adjacent authored liquid boundaries without editing the build.
    * @param changes Cells added, strengthened or removed by the water solver.
    * @returns Nothing. Existing terrain lighting is reused for the transient pass.
    */
   function water(changes: Block[]) {
      if (!changes.length) return;
      streams.cells = [...space.flow.values()];
      const affected = new Set([streams]);
      for (const [x, y, z] of changes) {
         for (let dx = -1; dx <= 1; dx++)
            for (let dz = -1; dz <= 1; dz++)
               for (let dy = -1; dy <= 1; dy++) {
                  const region = space.regionAt(x + dx, y + dy, z + dz);
                  if (
                     !region ||
                     affected.has(region) ||
                     space.flow.has(cellKey(x + dx, y + dy, z + dz))
                  )
                     continue;
                  if (palette[space.at(x + dx, y + dy, z + dz)]?.liquid) affected.add(region);
               }
      }
      for (const region of affected) rebuild(region, previous);
      illuminated = false;
      relight(affected);
   }

   /** Lend unchanged draw passes without transferring ownership of local interactions.
    * @param next New occupancy with the same baked palette.
    * @param cut Requested layer cutoff in the new view.
    * @returns Reusable meshes keyed by the incoming regions.
    */
   function share(next: Space, cut: number) {
      const result = new Map<Region, ChunkMesh[]>();
      for (const [region, prior] of unchangedRegions(space, next, previous, cut)) {
         const meshes = chunks.get(prior) ?? [];
         if (!meshes.some((mesh) => mesh.deformed)) result.set(region, meshes);
      }
      return result;
   }

   /** Skip unchanged passes unless a previous batch left highlights to clear.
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
            if (mesh.shared && !mesh.placed.array.includes(1)) continue;
            const { owners } = mesh.surfaces;
            let placed = mesh.placed.array;
            let changed = false;
            let value = 0;
            for (let i = 0; i < owners.length; i++) {
               if (owners[i] !== owners[i - 1]) {
                  const [x, y, z, state] = owners[i];
                  value = Number(original[before.at(x, y, z)] !== current[state]);
                  if (value) glow.value = 1;
               }
               if (placed[i * 4] === value) continue;
               if (!changed) {
                  mesh.writable();
                  placed = mesh.placed.array;
               }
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

   /** Apply and illuminate a user-selected cut immediately in the interactive view.
    * @param maxY Highest visible block coordinate, inclusive.
    * @returns Nothing.
    */
   function layer(maxY: number) {
      shadows.dirty = true;
      complete(slice(maxY));
      relight();
   }

   /** Rebuild local figure geometry after a viewer interaction. No inputs.
    * @returns Nothing. A changed population cannot be reused as a saved view.
    */
   function updateFigures() {
      edited = true;
      rebuild(population, Infinity);
      relight(new Set([population]));
   }

   /** Install the initial light samples, falling back to local lighting if the worker failed.
    * @param baked Samples prepared alongside the geometry in the same region order.
    * @returns Steps applying one region at a time before activation.
    */
   function* illuminate(baked?: Lighting) {
      if (!baked) return relight();
      for (const [index, region] of space.regions.entries()) {
         applyLight(region, baked[index]);
         yield;
      }
      applyLight(population, baked[space.regions.length]);
      illuminated = true;
   }

   /** Claim shared buffers before yielding and build missing regions in small runs.
    * @param maxY Highest visible block coordinate, inclusive.
    * @param shared Matching meshes for the initial cut, keyed by incoming region.
    * @returns Steps that stop between complete region passes.
    */
   function* slice(maxY: number, shared?: Map<Region, ChunkMesh[]>) {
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
      if (shared) {
         for (const [region, passes] of shared) {
            if (!passes.length || region.bottom > maxY) continue;
            chunks.set(
               region,
               passes.map((mesh) => {
                  const pass = mesh.surfaces.faces[0].translucent ? blend : solid;
                  return new ChunkMesh(mesh.surfaces, pass, mesh);
               })
            );
         }
      }
      for (const region of space.regions) {
         if (region.top < first || region.bottom > Math.max(previous, maxY)) continue;
         const borrowed = shared && chunks.get(region);
         if (borrowed) root.add(...borrowed);
         else if (!shared?.has(region)) rebuild(region, maxY);
         yield;
      }
      previous = maxY;
      sampler = undefined;
      illuminated = false;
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

   try {
      yield* slice(initialCut, inherited);
      if (!deferLight) relight();
   } catch (error) {
      dispose();
      throw error;
   }
   return {
      root,
      /** Check for local state or pose changes before caching a complete view. No inputs.
       * @returns Whether the view still matches its source snapshot.
       */
      get pristine() {
         return (
            !edited &&
            !space.flow.size &&
            !root.children.some((mesh) => mesh instanceof ChunkMesh && mesh.deformed)
         );
      },
      positions,
      illuminate,
      change,
      water,
      share,
      reveal,
      animate,
      layer,
      updateFigures,
      appearance,
      table,
      unlit,
      blockLight,
      shadows,
      dispose,
   };
}
