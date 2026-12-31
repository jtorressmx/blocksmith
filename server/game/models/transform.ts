import type { Point } from '../../../shared/types.ts';
import { normals, project, type UV } from './faces.ts';
import type { Element, Side } from './shapes.ts';
import type { Variant } from './variants.ts';

/**
 * Rotate an element about its own origin with optional face-preserving rescale.
 * @param point Local vertex measured in sixteenths.
 * @param rotation Element rotation, if present.
 * @returns Local vertex before the blockstate transform.
 */
function tilt(point: Point, rotation: Element['rotation']): Point {
   if (!rotation?.angle) return point;
   const { axis, angle, origin, rescale } = rotation;
   const a = axis === 'x' ? 1 : axis === 'y' ? 2 : 0;
   const b = (a + 1) % 3;
   const radians = (angle * Math.PI) / 180;
   const cos = Math.cos(radians),
      sin = Math.sin(radians);
   const scale = rescale && Math.abs(cos) > 0.01 ? 1 / cos : 1;
   const u = point[a] - origin[a],
      v = point[b] - origin[b];
   const result: Point = [...point];
   result[a] = origin[a] + scale * (u * cos - v * sin);
   result[b] = origin[b] + scale * (u * sin + v * cos);
   return result;
}

/**
 * Rotate a vertex or normal by exact clockwise quarter turns in X then Y order.
 * @param point Original local position or direction.
 * @param part Chosen model or pattern rotation.
 * @param part.x Clockwise rotation about X, in multiples of 90 degrees.
 * @param part.y Clockwise rotation about Y, in multiples of 90 degrees.
 * @param center Shared pivot coordinate on each axis, zero for directions.
 * @returns Rotated point with exact axis alignment.
 */
export function spin(point: Point, part: Pick<Variant, 'x' | 'y'>, center = 0): Point {
   let [x, y, z] = point;
   for (let i = ((part.x % 360) + 360) % 360; i > 0; i -= 90) [y, z] = [z, 2 * center - y];
   for (let i = ((part.y % 360) + 360) % 360; i > 0; i -= 90) [x, z] = [2 * center - z, x];
   return [x, y, z];
}

/**
 * Place one corner in the viewer's right-handed coordinate system.
 * @param point Element-space corner.
 * @param element Element containing the optional local transform.
 * @param part Blockstate rotation.
 * @returns Block-relative XYZ coordinates, expressed in blocks.
 */
export function position(point: Point, element: Element, part: Variant): Point {
   const [x, y, z] = spin(tilt(point, element.rotation), part, 8);
   return [x / 16, y / 16, z / 16];
}

/**
 * Respect UV locking by projecting each texture point onto the rotated face.
 * @param coord Native UV coordinates.
 * @param side Unrotated face.
 * @param part State transformation, including UV locking.
 * @returns Normalized atlas tile coordinates in top-left order.
 */
export function texel(coord: UV, side: Side, part: Variant): UV {
   let [u, v] = coord;
   if (part.uvlock && (part.x || part.y)) {
      const normal = normals[side];
      const point: Point = normal[0]
         ? [8, 16 - v, normal[0] > 0 ? 16 - u : u]
         : normal[1]
           ? [u, 8, normal[1] > 0 ? v : 16 - v]
           : [normal[2] > 0 ? u : 16 - u, 16 - v, 8];
      [u, v] = project(spin(normal, part), spin(point, part, 8));
   }
   return [Math.min(1, Math.max(0, u / 16)), Math.min(1, Math.max(0, v / 16))];
}
