import { SEA_LEVEL } from '../../shared/layers.ts';
import type { Build, Point } from '../../shared/types.ts';
import { MAX_BLOCKS, UserError, volume } from './limits.ts';

export type Blueprint = Pick<
   Build,
   'palette' | 'blocks' | 'layers' | 'entities' | 'guideRevision'
> & {
   inputs?: string[];
};

/**
 * Measure the tight enclosure of occupied positions.
 * @param blocks Sparse positions with palette references.
 * @returns The smallest corner and inclusive dimensions, or a zero-size starting point at sea level.
 */
export function bounds(blocks: Build['blocks']): { min: Point; size: Point } {
   if (blocks.length > MAX_BLOCKS) {
      throw new UserError('Cada proyecto admite hasta 250 000 bloques.');
   }
   if (!blocks.length) return { min: [0, SEA_LEVEL, 0], size: [0, 0, 0] };
   let x0 = Infinity;
   let y0 = Infinity;
   let z0 = Infinity;
   let x1 = -Infinity;
   let y1 = -Infinity;
   let z1 = -Infinity;
   for (const [x, y, z] of blocks) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      z0 = Math.min(z0, z);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
      z1 = Math.max(z1, z);
   }
   const size: Point = [x1 - x0 + 1, y1 - y0 + 1, z1 - z0 + 1];
   volume(size);
   return { min: [x0, y0, z0], size };
}
