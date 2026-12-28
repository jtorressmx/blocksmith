import type { Point } from '../../shared/types.ts';
import { inspectBuild } from './edit.ts';
import { bounds } from './geometry.ts';
import { Grid } from './grid.ts';
import { flatSpans } from './review.ts';
import { box } from './selection.ts';

/**
 * Count each exact block state and return a compact project overview.
 * @param id Project identifier.
 * @param offset First state in descending frequency order.
 * @param previewId Optional draft to inspect instead of the saved project.
 * @returns Summary, minimum corner, up to 100 materials and first-page surface observations.
 */
export function inspect(id: string, offset: number, previewId?: string) {
   const { blocks, palette, ...details } = inspectBuild(id, previewId);
   const counts = new Uint32Array(palette.length);
   for (const block of blocks) counts[block[3]]++;
   const materials = palette
      .map((state, i) => ({ state, count: counts[i] }))
      .sort((a, b) => b.count - a.count);
   return {
      ...details,
      previewId,
      min: bounds(blocks).min,
      flatSpans: offset === 0 ? flatSpans({ blocks, palette }) : undefined,
      states: materials.length,
      materials: materials.slice(offset, offset + 100),
   };
}

/**
 * Read only occupied cells inside an inclusive selection, with a local palette.
 * @param id Project identifier.
 * @param from First selection corner.
 * @param to Opposite selection corner.
 * @param offset Number of matching cells already fetched.
 * @param previewId Optional draft to read instead of the saved project.
 * @returns Up to 512 block placements, total matches and revision for consistency.
 */
export function region(id: string, from: Point, to: Point, offset: number, previewId?: string) {
   const { revision, blocks, palette } = inspectBuild(id, previewId);
   const { x0, x1, y0, y1, z0, z1 } = box(from, to);
   const page: typeof blocks = [];
   let total = 0;
   for (const block of blocks) {
      const [x, y, z] = block;
      if (x < x0 || x > x1 || y < y0 || y > y1 || z < z0 || z > z1) continue;
      if (total >= offset && page.length < 512) page.push(block);
      total++;
   }
   return { revision, previewId, total, ...new Grid({ palette, blocks: page }).compact() };
}
