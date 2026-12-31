import { normals } from '../../../shared/faces.ts';
import type { Point } from '../../../shared/types.ts';
import type { Side, Surface } from './shapes.ts';

export type UV = [number, number];

export { corners, normals } from '../../../shared/faces.ts';

/**
 * Project a point to the default vanilla face UV frame.
 * @param normal Outward axis-aligned face normal.
 * @param point Vertex in native sixteenths.
 * @returns Texture coordinates measured from the top left.
 */
export function project(normal: Point, point: Point): UV {
   const [x, y, z] = point;
   if (normal[0]) return [normal[0] > 0 ? 16 - z : z, 16 - y];
   if (normal[1]) return [x, normal[1] > 0 ? z : 16 - z];
   return [normal[2] > 0 ? x : 16 - x, 16 - y];
}

/**
 * Resolve explicit crops, flips and texture rotations or project missing coordinates.
 * @param surface Face definition.
 * @param side Local axis direction.
 * @param points Four untransformed corners in native units.
 * @returns Four texture positions in native units, aligned to the input vertices.
 */
export function mapping(surface: Surface, side: Side, points: Point[]): UV[] {
   const [left, top, right, bottom] = surface.uv ?? [0, 0, 16, 16];
   const uv: UV[] = surface.uv
      ? [
           [left, top],
           [left, bottom],
           [right, bottom],
           [right, top],
        ]
      : points.map((point) => project(normals[side], point));
   const shift = ((((surface.rotation ?? 0) / 90) % 4) + 4) % 4;
   return uv.slice(shift).concat(uv.slice(0, shift));
}
