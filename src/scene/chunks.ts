import { Group, Mesh, MeshBasicMaterial, MeshLambertMaterial } from 'three';

import type { Atlas } from './atlas.ts';
import type { DisplayMode } from './display.ts';
import { meshSurfaces } from './geometry.ts';
import { cornerSampler } from './occlusion.ts';
import type { Shape } from './palette.ts';
import type { Block, Region, Space } from './space.ts';
import { type Surfaces, visibleSurfaces } from './visibility.ts';

export class ChunkMesh extends Mesh {
   readonly owners: Block[];
   readonly positions: Float32Array;

   /**
    * Create one draw call for a chunk and retain its picking data.
    * @param surfaces Visible surfaces of one material pass.
    * @param material Shared material for this pass.
    * @param sample Optional brightness sampler for an owner, face and vertex. Omit for unlit tints.
    * @returns A mesh with two triangles per owner.
    */
   constructor(
      surfaces: Surfaces,
      material: MeshBasicMaterial | MeshLambertMaterial,
      sample?: ReturnType<typeof cornerSampler>
   ) {
      const { geometry, positions } = meshSurfaces(surfaces, sample);
      super(geometry, material);
      this.positions = positions;
      this.owners = surfaces.owners;
      this.receiveShadow = material instanceof MeshLambertMaterial;
      this.castShadow = this.receiveShadow && !material.transparent;
      this.matrixAutoUpdate = false;
   }
}

/**
 * Build static chunk meshes, replacing only regions crossed by a height cut.
 * @param space Indexed project occupancy and bounds.
 * @param palette Preprocessed shapes.
 * @param atlas Shared texture atlas.
 * @param display Lighting mode used for all material passes and layer cuts.
 * @param initialLayer Highest initially visible Y coordinate, defaulting to all layers.
 * @returns A scene group, layer control, preview vertex access and resource cleanup.
 */
export function chunkGroup(
   space: Space,
   palette: Shape[],
   atlas: Atlas,
   display: DisplayMode,
   initialLayer = Infinity
) {
   const root = new Group();
   const Material = display === 'lit' ? MeshLambertMaterial : MeshBasicMaterial;
   const solid = new Material({
      map: atlas.texture,
      alphaTest: 0.45,
      vertexColors: true,
   });
   const blend = new Material({
      map: atlas.texture,
      transparent: true,
      depthWrite: false,
      vertexColors: true,
   });
   const chunks = new Map<Region, ChunkMesh[]>();
   let previous = -Infinity;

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

   /**
    * Update the clipping level without leaving holes in newly exposed surfaces.
    * @param maxY Highest visible block coordinate, inclusive.
    * @returns Nothing.
    */
   function layer(maxY: number) {
      if (previous === maxY) return;
      const sample = display === 'lit' ? cornerSampler(space, palette, maxY) : undefined;
      for (const region of space.regions) {
         if (region.top < Math.min(previous, maxY) || region.bottom > Math.max(previous, maxY))
            continue;
         remove(region);
         if (region.bottom > maxY) continue;
         const surfaces = visibleSurfaces(region, space, palette, maxY);
         const meshes: ChunkMesh[] = [];
         if (surfaces.solid.faces.length) meshes.push(new ChunkMesh(surfaces.solid, solid, sample));
         if (surfaces.blend.faces.length) meshes.push(new ChunkMesh(surfaces.blend, blend, sample));
         if (meshes.length) {
            root.add(...meshes);
            chunks.set(region, meshes);
         }
      }
      previous = maxY;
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
    * Release chunk buffers and materials. Takes no inputs.
    * @returns Nothing.
    */
   function dispose() {
      for (const region of chunks.keys()) remove(region);
      solid.dispose();
      blend.dispose();
   }

   layer(initialLayer);
   return { root, positions, layer, dispose };
}
