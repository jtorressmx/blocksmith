import type { Point } from './types.ts';

export const sides = ['north', 'south', 'up', 'down', 'east', 'west'] as const;
export type Side = (typeof sides)[number];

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
