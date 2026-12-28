import { Box3, Vector3 } from 'three';

import type { Build } from '../../shared/types.ts';
import { lightGrid } from './lightGrid.ts';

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
 * Group sparse cells by render region and index the compact export volume for lookups.
 * @param blocks Occupied coordinates and palette indices in a validated build.
 * @param capacity Number of states including optional viewer-only alternatives.
 * @returns Occupancy queries, regions, a light grid and bounds including a blank work area.
 */
export function indexSpace(blocks: Block[], capacity = 0) {
   const bounds = new Box3();
   const chunks = new Map<number, Region>();
   const point = new Vector3();
   let largest = capacity;
   for (const block of blocks) {
      const [x, y, z, state] = block;
      largest = Math.max(largest, state + 1);
      bounds.expandByPoint(point.set(x, y, z));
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
   if (!blocks.length) bounds.set(new Vector3(-5, 0, -5), new Vector3(4, 0, 4));
   const { min, max } = bounds;
   max.addScalar(1);
   const width = max.x - min.x;
   const depth = max.z - min.z;
   const volume = width * depth * (max.y - min.y);
   const Storage = largest < 256 ? Uint8Array : largest < 65536 ? Uint16Array : Uint32Array;
   const sparse = volume > 1_048_576 && volume > 128 * blocks.length;
   const ids = sparse ? new Map<number, number>() : new Storage(volume);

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

   for (const [x, y, z, id] of blocks) {
      const index = offset(x, y, z);
      if (ids instanceof Map) ids.set(index, id);
      else ids[index] = id + 1;
   }

   /**
    * Look up a voxel without wrapping at row boundaries.
    * @param x East coordinate.
    * @param y Height coordinate.
    * @param z South coordinate.
    * @returns A palette index or -1 for empty space.
    */
   function at(x: number, y: number, z: number) {
      if (x < min.x || x >= max.x || y < min.y || y >= max.y || z < min.z || z >= max.z) return -1;
      const index = offset(x, y, z);
      return ids instanceof Map ? (ids.get(index) ?? -1) : ids[index] - 1;
   }

   /** Replace one occupied cell locally without mutating its project tuple.
    * @param block Coordinates and new palette index within the reserved capacity.
    * @returns Changed render region or undefined for empty and unchanged positions.
    */
   function replace(block: Block) {
      const [x, y, z, id] = block;
      const current = at(x, y, z);
      if (current < 0 || current === id || id < 0 || id >= largest) return;
      const region = chunks.get(regionKey(x, y, z));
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
      replace,
      bounds,
      regions: Array.from(chunks.values()),
      lighting: lightGrid(blocks, bounds),
   };
}

export type Space = ReturnType<typeof indexSpace>;
