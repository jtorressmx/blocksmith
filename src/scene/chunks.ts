import { type BufferAttribute, Group, Mesh, type ShaderMaterial } from 'three';

import type { Atlas } from './atlas.ts';
import type { DisplayMode } from './display.ts';
import { meshSurfaces } from './geometry.ts';
import { lightmap } from './lightmap.ts';
import { blockMaterial } from './material.ts';
import { cornerSampler } from './occlusion.ts';
import type { Shape } from './palette.ts';
import type { Region, Space } from './space.ts';
import { type Surfaces, visibleSurfaces } from './visibility.ts';

export class ChunkMesh extends Mesh {
   readonly surfaces: Surfaces;
   readonly positions: Float32Array;
   readonly lighting: BufferAttribute;

   /**
    * Create one draw call for a chunk and retain its picking data.
    * @param surfaces Visible surfaces of one material pass.
    * @param material Shared material for this pass.
    * @returns A mesh with two triangles per owner and independently updatable lighting.
    */
   constructor(surfaces: Surfaces, material: ShaderMaterial) {
      const { geometry, positions, lighting } = meshSurfaces(surfaces);
      super(geometry, material);
      this.positions = positions;
      this.surfaces = surfaces;
      this.lighting = lighting;
      this.matrixAutoUpdate = false;
   }
}

/**
 * Build static chunk meshes, replacing only regions crossed by a height cut.
 * @param space Indexed project occupancy and bounds.
 * @param palette Preprocessed shapes.
 * @param atlas Shared texture atlas.
 * @param display Lighting mode used for all material passes and layer cuts.
 * @returns A scene group, visibility and lighting controls, preview data and resource cleanup.
 */
export function chunkGroup(space: Space, palette: Shape[], atlas: Atlas, display: DisplayMode) {
   const root = new Group();
   const table = lightmap();
   const unlit = { value: display === 'unlit' };
   const solid = blockMaterial(atlas.texture, table.texture, false, unlit);
   const blend = blockMaterial(atlas.texture, table.texture, true, unlit);
   const chunks = new Map<Region, ChunkMesh[]>();
   let previous = -Infinity;
   let illuminated = false;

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

   /** Refresh stale lighting after a cut, including regions below a removed roof. No inputs.
    * @returns Nothing.
    */
   function relight() {
      if (unlit.value || illuminated || !chunks.size) return;
      const illuminate = cornerSampler(space, palette, previous);
      for (const meshes of chunks.values())
         for (const mesh of meshes) illuminate(mesh.surfaces, mesh.lighting);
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

   /**
    * Update surfaces and light only when a cut crosses an occupied layer.
    * @param maxY Highest visible block coordinate, inclusive.
    * @returns Nothing.
    */
   function layer(maxY: number) {
      maxY = space.lighting.layer(maxY);
      if (previous === maxY) return;
      const lower = Math.min(previous, maxY);
      const first = space.lighting.layer(lower + 1) === lower ? lower + 1 : lower;
      for (const region of space.regions) {
         if (region.top < first || region.bottom > Math.max(previous, maxY)) continue;
         remove(region);
         if (region.bottom > maxY) continue;
         const surfaces = visibleSurfaces(region, space, palette, maxY);
         const meshes: ChunkMesh[] = [];
         if (surfaces.solid.faces.length) meshes.push(new ChunkMesh(surfaces.solid, solid));
         if (surfaces.blend.faces.length) meshes.push(new ChunkMesh(surfaces.blend, blend));
         if (meshes.length) {
            root.add(...meshes);
            chunks.set(region, meshes);
         }
      }
      previous = maxY;
      illuminated = false;
      relight();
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
      for (const region of chunks.keys()) remove(region);
      solid.dispose();
      blend.dispose();
      table.texture.dispose();
   }

   layer(Infinity);
   return { root, positions, layer, appearance, table, unlit, dispose };
}
