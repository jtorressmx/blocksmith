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

/**
 * Group sparse cells by render region and index the compact export volume for lookups.
 * @param blocks Occupied coordinates and palette indices in a validated build.
 * @returns Occupancy queries, regions, a light grid and bounds including a blank work area.
 */
export function indexSpace(blocks: Block[]) {
   const bounds = new Box3();
   const chunks = new Map<number, Region>();
   const point = new Vector3();
   let largest = 0;
   for (const block of blocks) {
      const [x, y, z, state] = block;
      largest = Math.max(largest, state + 1);
      bounds.expandByPoint(point.set(x, y, z));
      const key =
         Math.floor(x / chunkSize) +
         4096 * (Math.floor(y / chunkSize) + 4096 * Math.floor(z / chunkSize));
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

   return { at, bounds, regions: Array.from(chunks.values()), lighting: lightGrid(blocks, bounds) };
}

export type Space = ReturnType<typeof indexSpace>;
