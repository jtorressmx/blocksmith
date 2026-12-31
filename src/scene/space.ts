import { Box3, Vector3 } from 'three';

import { type Layers, terrain } from '../../shared/layers.ts';
import { box, cellKey } from '../../shared/map.ts';
import { type Buried, cellIndex } from '../../shared/overworld.ts';
import type { Build, Corners } from '../../shared/types.ts';
import { complete } from '../../shared/work.ts';
import { lightGrid } from './rendering/lightGrid.ts';

export type Block = Build['blocks'][number];

export type Region = {
   cells: Block[];
   bottom: number;
   top: number;
};

const chunkSize = 16;

/** Pack signed chunk coordinates into a single map key.
 * @param x East block coordinate.
 * @param y Height in blocks.
 * @param z South block coordinate.
 * @returns Unique chunk key within the supported project range.
 */
function regionKey(x: number, y: number, z: number) {
   return (
      Math.floor(x / chunkSize) +
      4096 * (Math.floor(y / chunkSize) + 4096 * Math.floor(z / chunkSize))
   );
}

/**
 * Build a complete spatial index for synchronous consumers.
 * @param blocks Occupied coordinates and palette indices in a validated build.
 * @param capacity Number of states including optional viewer-only alternatives.
 * @param layers Absolute layer reference for Overworld projects, omitted for local schematics.
 * @param zone Inclusive project coordinates to frame while an isolated zone is empty.
 * @param buried Packed invisible terrain for occupancy queries.
 * @returns Occupancy queries, terrain, regions, lighting and full or clipped bounds.
 */
export function indexSpace(
   blocks: Block[],
   capacity = 0,
   layers?: Layers,
   zone?: Corners,
   buried?: Buried
) {
   return complete(indexSteps(blocks, capacity, layers, zone, buried));
}

/** Group cells and populate occupancy in bounded runs, without exposing partial indices.
 * @param blocks Sparse positions with palette indices.
 * @param capacity State count including viewer-only alternatives.
 * @param layers Absolute layer reference for Overworld projects.
 * @param zone Optional frame for an empty isolated selection.
 * @param buried Packed terrain enclosed by opaque blocks.
 * @returns Steps yielding between runs with the complete spatial index as their final value.
 */
export function* indexSteps(
   blocks: Block[],
   capacity: number,
   layers?: Layers,
   zone?: Corners,
   buried?: Buried
) {
   const bounds = new Box3();
   const sections = new Map<number, Box3>();
   const chunks = new Map<number, Region>();
   const point = new Vector3();
   let largest = capacity;
   for (let i = 0; i < blocks.length; i++) {
      if (i && !(i % 8192)) yield;
      const block = blocks[i];
      const [x, y, z, state] = block;
      largest = Math.max(largest, state + 1);
      bounds.expandByPoint(point.set(x, y, z));
      let section = sections.get(y);
      if (!section) {
         section = new Box3();
         sections.set(y, section);
      }
      section.expandByPoint(point);
      const key = regionKey(x, y, z);
      let region = chunks.get(key);
      if (!region) {
         region = { cells: [], bottom: y, top: y };
         chunks.set(key, region);
      }
      region.cells.push(block);
      region.bottom = Math.min(region.bottom, y);
      region.top = Math.max(region.top, y);
   }
   if (!blocks.length) {
      const surface = layers?.seaLevel ?? 0;
      const area = zone && box(zone.from, zone.to);
      const floor = area ? Math.max(area.y0, Math.min(surface, area.y1)) : surface;
      bounds.min.set(area?.x0 ?? -5, floor, area?.z0 ?? -5);
      bounds.max.set(area?.x1 ?? 4, floor, area?.z1 ?? 4);
   }
   const { min, max } = bounds;
   max.addScalar(1);
   const lighting = lightGrid(blocks, bounds);
   const extent = new Box3();
   for (const [, section] of [...sections].sort(([a], [b]) => a - b)) {
      section.max.addScalar(1);
      section.copy(extent.union(section));
   }

   /** Find cumulative occupied bounds without refitting across gaps of empty layers.
    * @param ceiling Highest visible layer or Infinity for a full model.
    * @returns Shared read-only block bounds, using the blank work area for an empty project.
    */
   function visibleBounds(ceiling: number) {
      return sections.get(lighting.layer(ceiling)) ?? bounds;
   }

   const width = max.x - min.x;
   const depth = max.z - min.z;
   const volume = width * depth * (max.y - min.y);
   const Storage = largest < 256 ? Uint8Array : largest < 65536 ? Uint16Array : Uint32Array;
   const sparse = volume > 1_048_576 && volume > 128 * blocks.length;
   const ids = sparse ? new Map<number, number>() : new Storage(volume);
   const flow = new Map<number, Block>();

   /**
    * Flatten integer voxel coordinates within the bounding box.
    * @param x East coordinate.
    * @param y Height coordinate.
    * @param z South coordinate.
    * @returns X-fastest array offset.
    */
   function offset(x: number, y: number, z: number) {
      return (y - min.y) * width * depth + (z - min.z) * width + x - min.x;
   }

   for (let i = 0; i < blocks.length; i++) {
      if (!(i % 8192)) yield;
      const [x, y, z, id] = blocks[i];
      const index = offset(x, y, z);
      if (ids instanceof Map) ids.set(index, id);
      else ids[index] = id + 1;
   }

   /**
    * Look up a voxel including transient flow without wrapping at row boundaries.
    * @param x East coordinate.
    * @param y Height coordinate.
    * @param z South coordinate.
    * @returns A palette index or -1 for empty space.
    */
   function at(x: number, y: number, z: number) {
      if (flow.size) {
         const cell = flow.get(cellKey(x, y, z));
         if (cell) return cell[3];
      }
      if (x < min.x || x >= max.x || y < min.y || y >= max.y || z < min.z || z >= max.z) return -1;
      const index = offset(x, y, z);
      const value = ids instanceof Map ? (ids.get(index) ?? -1) : ids[index] - 1;
      if (value >= 0 || !buried) return value;
      const state = buried.cells[cellIndex(buried.world, x, y, z)];
      return state ? buried.start + state : -1;
   }

   /** Locate a render region even when the requested cell itself is air.
    * @param x East coordinate.
    * @param y Height coordinate.
    * @param z South coordinate.
    * @returns The region intersecting the cell, or undefined for an empty region.
    */
   function regionAt(x: number, y: number, z: number) {
      return chunks.get(regionKey(x, y, z));
   }

   /** Replace one occupied cell locally without mutating its project tuple.
    * @param block Coordinates and new palette index within the reserved capacity.
    * @returns Changed render region or undefined for empty and unchanged positions.
    */
   function replace(block: Block) {
      const [x, y, z, id] = block;
      const current = at(x, y, z);
      if (current < 0 || current === id || id < 0 || id >= largest) return;
      const region = regionAt(x, y, z);
      if (!region) return;
      const slot = region.cells.findIndex(([a, b, c]) => a === x && b === y && c === z);
      if (slot < 0) return;
      region.cells[slot] = block;
      const index = offset(x, y, z);
      if (ids instanceof Map) ids.set(index, id);
      else ids[index] = id + 1;
      return region;
   }

   return {
      at,
      flow,
      regionAt,
      replace,
      bounds,
      layers,
      visibleBounds,
      buried,
      terrain: terrain(blocks, min.y, layers),
      regions: Array.from(chunks.values()),
      lighting,
   };
}

export type Space = ReturnType<typeof indexSpace>;

/** Materialize interior cells only on a newly exposed horizontal plane.
 * @param region A 16-block region or the separate figure pass.
 * @param space Packed terrain and sparse construction.
 * @param maxY Highest visible block.
 * @returns Surface candidates with any exposed buried blocks appended.
 */
export function layerCells(region: Region, space: Space, maxY: number) {
   const { buried } = space;
   if (!buried || !Number.isFinite(region.bottom) || maxY < region.bottom || maxY > region.top)
      return region.cells;
   const [east, , south] = region.cells[0];
   const left = Math.floor(east / chunkSize) * chunkSize;
   const back = Math.floor(south / chunkSize) * chunkSize;
   const cells = region.cells.slice();
   for (let z = back; z < back + chunkSize; z++)
      for (let x = left; x < left + chunkSize; x++) {
         const state = buried.cells[cellIndex(buried.world, x, maxY, z)];
         if (state) cells.push([x, maxY, z, buried.start + state]);
      }
   return cells;
}

/** Match regions with the same cell order, visible cut and neighboring liquid corners.
 * @param before Previously rendered occupancy, including local interactions.
 * @param after Newly indexed occupancy with compatible palette indices.
 * @param previous Effective previous ceiling.
 * @param cut Requested ceiling for the incoming view.
 * @returns Incoming regions mapped to reusable predecessors, excluding exposed seams.
 */
export function unchangedRegions(before: Space, after: Space, previous: number, cut: number) {
   const matches = new Map<Region, Region>();
   const changed = new Set<Region>();
   const ceiling = after.lighting.layer(cut);

   /** Exclude adjoining chunks whose boundary faces or liquid heights may have changed.
    * @param cell Any cell in the changed, added or removed chunk.
    * @returns Nothing.
    */
   function excludeNeighbors([x, y, z]: Block) {
      for (let dx = -chunkSize; dx <= chunkSize; dx += chunkSize)
         for (let dz = -chunkSize; dz <= chunkSize; dz += chunkSize)
            for (let dy = -chunkSize; dy <= 0; dy += chunkSize) {
               const region = after.regionAt(x + dx, y + dy, z + dz);
               if (region) changed.add(region);
            }
      const above = after.regionAt(x, y + chunkSize, z);
      if (above) changed.add(above);
   }

   for (const next of after.regions) {
      const [x, y, z] = next.cells[0];
      const prior = before.regionAt(x, y, z);
      if (
         prior &&
         Math.min(previous, prior.top) === Math.min(ceiling, next.top) &&
         prior.cells.length === next.cells.length &&
         next.cells.every((cell, i) => {
            const old = prior.cells[i];
            return (
               cell === old ||
               (cell[0] === old[0] &&
                  cell[1] === old[1] &&
                  cell[2] === old[2] &&
                  cell[3] === old[3])
            );
         })
      )
         matches.set(next, prior);
      else excludeNeighbors(next.cells[0]);
   }
   for (const prior of before.regions) {
      const [x, y, z] = prior.cells[0];
      if (!after.regionAt(x, y, z)) excludeNeighbors(prior.cells[0]);
   }
   for (const region of changed) matches.delete(region);
   return matches;
}
