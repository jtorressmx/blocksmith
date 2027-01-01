import type { Box3 } from 'three';

import type { Block } from '../space.ts';

const reach = 15;

/** Keep a full light radius on both sides of empty spans and one exterior cell per end.
 * @param axis Occupied positions flagged with one, overwritten with padded grid coordinates.
 * @returns The padded axis length.
 */
function compress(axis: Int32Array) {
   let coordinate = 0;
   let gap = 0;
   for (let i = 0; i < axis.length; i++) {
      gap = axis[i] ? 0 : gap + 1;
      if (gap <= 2 * reach) coordinate++;
      axis[i] = coordinate;
   }
   return coordinate + 2;
}

/** Collapse empty spans that cannot affect a surface through attenuated light.
 * @param blocks Occupied cells including invisible sources.
 * @param bounds Integer bounds with exclusive upper limits.
 * @returns Compact offsets, layer dimensions and the highest occupied layer below each cut.
 */
export function lightGrid(blocks: Block[], bounds: Box3) {
   const { min, max } = bounds;
   const columns = new Int32Array(max.x - min.x);
   const rows = new Int32Array(max.z - min.z);
   const heights = new Int32Array(max.y - min.y);
   for (const [x, y, z] of blocks) {
      columns[x - min.x] = rows[z - min.z] = heights[y - min.y] = 1;
   }
   const layers = new Int32Array(heights.length);
   let last = min.y - 1;
   for (let i = 0; i < layers.length; i++) {
      if (heights[i]) last = min.y + i;
      layers[i] = last;
   }
   const width = compress(columns);
   const plane = width * compress(rows);
   compress(heights);

   /** Flatten an occupied world coordinate, including the exterior padding.
    * @param x East coordinate.
    * @param y Height coordinate.
    * @param z South coordinate.
    * @returns X-fastest offset with space for all immediate neighbors.
    */
   function offset(x: number, y: number, z: number) {
      return heights[y - min.y] * plane + rows[z - min.z] * width + columns[x - min.x];
   }

   /** Normalize an inclusive cut to the highest occupied visible layer.
    * @param maxY Requested integer layer or Infinity to show the entire project.
    * @returns The effective height or one below the build for an empty selection.
    */
   function layer(maxY: number) {
      return maxY < min.y ? min.y - 1 : layers[Math.min(maxY, max.y - 1) - min.y];
   }

   /** Size the active light volume, including exterior air above and below.
    * @param maxY Last visible block layer or Infinity.
    * @returns Number of cells in one light channel.
    */
   function size(maxY: number) {
      const top = layer(maxY);
      return top < min.y ? 0 : (heights[top - min.y] + 2) * plane;
   }

   return { width, plane, offset, layer, size };
}
