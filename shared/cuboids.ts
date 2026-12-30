import { type Side, sides } from './faces.ts';
import type { Point } from './types.ts';

export type Cuboid = {
   at: Point;
   size: Point;
   color: string;
   faces?: Partial<Record<Side | 'sides', string[]>>;
};

/** Resolve a surface in the same orientation as the renderer's outward corners.
 * @param box Opaque cuboid in rest pixels.
 * @param side Face seen from outside, with the north edge at the top of the upper face.
 * @returns Pixel dimensions and optional rows, with individual sides overriding the shared wrap.
 */
export function surface(box: Cuboid, side: Side) {
   const [w, h, d] = box.size;
   const horizontal = side === 'up' || side === 'down';
   const width = side === 'east' || side === 'west' ? d : w;
   const height = horizontal ? d : h;
   const rows = box.faces?.[side] ?? (horizontal ? undefined : box.faces?.sides);
   return { width, height, rows };
}

/** Index only the painted surface pixels, leaving occupancy and part selection unchanged.
 * @param boxes Validated non-overlapping geometry.
 * @param size Canvas dimensions in pixels.
 * @returns Face lookup falling back to the solid color for bare faces and exposed interiors.
 */
export function surfacePaint(boxes: Cuboid[], size: Point) {
   const [w, h, d] = size;
   const planes = new Map<Side, Uint8Array>();
   for (const box of boxes) {
      const [x, y, z] = box.at;
      const [dx, dy, dz] = box.size;
      const origin = x + w * (z + d * y);
      const right = dx - 1,
         top = (dy - 1) * w * d,
         front = (dz - 1) * w;
      const layout: Record<Side, Point> = {
         south: [top + front, 1, -w * d],
         north: [top + right, -1, -w * d],
         east: [right + top + front, -w, -w * d],
         west: [top, w, -w * d],
         up: [top, 1, w],
         down: [front, 1, -w],
      };
      for (const side of sides) {
         const { rows } = surface(box, side);
         if (!rows) continue;
         const plane = planes.get(side) ?? new Uint8Array(w * h * d);
         planes.set(side, plane);
         const [start, column, row] = layout[side];
         for (const [v, pixels] of rows.entries())
            for (let u = 0; u < pixels.length; u++)
               plane[origin + start + u * column + v * row] = pixels.charCodeAt(u);
      }
   }
   /** Sample a single outward face.
    * @param side Face normal in rest space.
    * @param x Pixel column.
    * @param y Pixel height.
    * @param z Pixel depth.
    * @returns Palette character code or zero for the underlying fill.
    */
   return function sample(side: Side, x: number, y: number, z: number) {
      return planes.get(side)?.[x + w * (z + d * y)] ?? 0;
   };
}
