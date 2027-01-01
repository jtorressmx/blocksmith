import { SEA_LEVEL } from '../../shared/layers.ts';
import { extent } from '../../shared/map.ts';
import type { Build, Point } from '../../shared/types.ts';
import { MAX_BLOCKS, UserError, volume } from './limits.ts';

export type Blueprint = Pick<
   Build,
   | 'world'
   | 'excavated'
   | 'palette'
   | 'blocks'
   | 'layers'
   | 'entities'
   | 'workshop'
   | 'guideRevision'
   | 'map'
   | 'agentPlaces'
   | 'builtWithMcp'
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
   const result = extent(blocks);
   volume(result.size);
   return result;
}
