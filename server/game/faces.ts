import type { Point } from '../../shared/types.ts';
import type { Side, Surface } from './shapes.ts';

export type UV = [number, number];

export const normals: Record<Side, Point> = {
   north: [0, 0, -1],
   south: [0, 0, 1],
   east: [1, 0, 0],
   west: [-1, 0, 0],
   up: [0, 1, 0],
   down: [0, -1, 0],
};

/**
 * Construct the outward-facing quad in native sixteenth-block coordinates.
 * @param side Direction of the surface.
 * @param from Lower XYZ bounds.
 * @param to Upper XYZ bounds.
 * @returns Corners in counterclockwise order, starting at the top left.
 */
export function corners(side: Side, from: Point, to: Point): Point[] {
   const [x, y, z] = from,
      [a, b, c] = to;
   switch (side) {
      case 'up':
         return [
            [x, b, z],
            [x, b, c],
            [a, b, c],
            [a, b, z],
         ];
      case 'down':
         return [
            [x, y, c],
            [x, y, z],
            [a, y, z],
            [a, y, c],
         ];
      case 'north':
         return [
            [a, b, z],
            [a, y, z],
            [x, y, z],
            [x, b, z],
         ];
      case 'south':
         return [
            [x, b, c],
            [x, y, c],
            [a, y, c],
            [a, b, c],
         ];
      case 'east':
         return [
            [a, b, c],
            [a, y, c],
            [a, y, z],
            [a, b, z],
         ];
      case 'west':
         return [
            [x, b, z],
            [x, y, z],
            [x, y, c],
            [x, b, c],
         ];
   }
}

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
