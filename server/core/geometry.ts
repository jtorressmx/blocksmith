import { extent } from '../../shared/map.ts';
import type { Build, Point } from '../../shared/types.ts';
import { MAX_BLOCKS, UserError, volume } from './limits.ts';

export type Blueprint = Pick<Build, 'palette' | 'blocks' | 'entities' | 'guideRevision' | 'map'> & {
   inputs?: string[];
};

/**
 * Measure the tight enclosure of occupied positions.
 * @param blocks Sparse positions with palette references.
 * @returns The smallest corner and inclusive dimensions, all zero for an empty project.
 */
export function bounds(blocks: Build['blocks']): { min: Point; size: Point } {
   if (blocks.length > MAX_BLOCKS) {
      throw new UserError('Cada proyecto admite hasta 250 000 bloques.');
   }
   const result = extent(blocks);
   if (blocks.length) volume(result.size);
   return result;
}
