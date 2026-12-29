import type { extent } from '../../shared/map.ts';
import type { Point } from '../../shared/types.ts';

export type Bounds = ReturnType<typeof extent>;
export type Direction = 'nw' | 'ne' | 'sw' | 'se';
export type Placement = 'original' | { start: Point; direction: Direction };

export const noOffset: Point = [0, 0, 0];

/** Keep translations and signed project coordinates within exact integer arithmetic.
 * @param value Candidate coordinate of the starting block.
 * @returns Whether the guide can add any local block displacement to this coordinate.
 */
export function validCoordinate(value: unknown): value is number {
   return (
      typeof value === 'number' &&
      Number.isSafeInteger(value) &&
      Math.abs(value) <= Number.MAX_SAFE_INTEGER - 65536
   );
}

/** Restore the chosen base corner independently of layer progress.
 * @param id Project identifier shared by its zones.
 * @param scope Coordinate preference for the guide or first-person navigation.
 * @returns The stored choice or undefined to request a location.
 */
export function readPlacement(
   id: string,
   scope: 'guide' | 'viewer' = 'guide'
): Placement | undefined {
   try {
      const saved: unknown = JSON.parse(localStorage.getItem(scope + '-placement:' + id) ?? 'null');
      if (saved === 'original') return saved;
      if (!saved || typeof saved !== 'object' || !('start' in saved) || !('direction' in saved))
         return;
      const { start, direction } = saved;
      if (!Array.isArray(start) || start.length !== 3 || !start.every(validCoordinate)) return;
      if (direction === 'nw' || direction === 'ne' || direction === 'sw' || direction === 'se')
         return { start: [start[0], start[1], start[2]], direction };
   } catch {
      return;
   }
}

/** Compute the inclusive footprint from the chosen corner without mirroring any block.
 * @param start Lower corner in world coordinates.
 * @param direction Direction toward the diagonally opposite corner.
 * @param size Dimensions of the whole project in blocks.
 * @returns The opposite top corner in world coordinates.
 */
export function opposite(start: Point, direction: Direction, size: Point): Point {
   return [
      start[0] + (direction.endsWith('e') ? 1 : -1) * (size[0] - 1),
      start[1] + size[1] - 1,
      start[2] + (direction.startsWith('s') ? 1 : -1) * (size[2] - 1),
   ];
}

/** Translate display coordinates only, using the entire build even inside an isolated zone.
 * @param bounds Inclusive project bounds before any zone crop.
 * @param placement Saved world corner or the original coordinate system.
 * @returns The displacement from local project coordinates to world coordinates.
 */
export function placementOffset(bounds: Bounds, placement: Placement): Point {
   if (placement === 'original') return noOffset;
   const { start, direction } = placement;
   const end = opposite(start, direction, bounds.size);
   return [
      Math.min(start[0], end[0]) - bounds.min[0],
      start[1] - bounds.min[1],
      Math.min(start[2], end[2]) - bounds.min[2],
   ];
}
