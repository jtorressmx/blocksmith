import type { Point } from '../../../shared/types.ts';
import type { Element, Side } from './shapes.ts';

/** Unfold a south-facing Java skin cuboid into pixel crops.
 * @param size Original width, height and depth before scaling.
 * @returns Offsets and dimensions for each face relative to the part origin.
 */
export function skinNet([w, h, d]: Point): Record<Side, [number, number, number, number]> {
   return {
      south: [d, d, w, h],
      north: [2 * d + w, d, w, h],
      west: [0, d, d, h],
      east: [d + w, d, d, h],
      up: [d, 0, w, d],
      down: [d + w, 0, w, d],
   };
}

/** Fit a north-facing skin part to a block model.
 * @param texture Local sheet key.
 * @param center Cuboid center in block sixteenths.
 * @param size Original dimensions in skin pixels.
 * @param u Left pixel of the unfolded part.
 * @param v Top pixel of the unfolded part.
 * @param scale Model units per skin pixel.
 * @param width Logical sheet width.
 * @param height Logical sheet height.
 * @returns A textured cuboid ready for block orientation.
 */
export function skinBox(
   texture: string,
   center: Point,
   size: Point,
   u: number,
   v: number,
   scale = 1,
   width = 64,
   height = 64
): Element {
   const [x, y, z] = center;
   const [w, h, d] = size.map((extent) => (extent * scale) / 2);
   const net = skinNet(size);
   const faces: Element['faces'] = {};
   const opposite = {
      north: 'south',
      south: 'north',
      east: 'west',
      west: 'east',
      up: 'up',
      down: 'down',
   } as const;
   for (const side of Object.values(opposite)) {
      const [a, b, du, dv] = net[opposite[side]];
      const l = ((u + a) * 16) / width,
         t = ((v + b) * 16) / height;
      faces[side] = {
         texture,
         uv: [l, t, l + (du * 16) / width, t + (dv * 16) / height],
         rotation: side === 'up' || side === 'down' ? 180 : 0,
      };
   }
   return { from: [x - w, y - h, z - d], to: [x + w, y + h, z + d], faces };
}
