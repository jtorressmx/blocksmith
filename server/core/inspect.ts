import { quantity } from '../../shared/materials.ts';
import type { Point } from '../../shared/types.ts';
import { installations } from '../game/installations.ts';
import { inspectBuild } from './edit.ts';
import { bounds } from './geometry.ts';
import { Grid } from './grid.ts';
import { flatSpans } from './review.ts';
import { box } from './selection.ts';
import { reviewSupport } from './support.ts';

/**
 * Count each exact block state and return a compact project overview.
 * @param id Project identifier.
 * @param offset First state in descending frequency order.
 * @param previewId Optional identifier of the draft to inspect.
 * @returns Summary, layer reference, first-page occupied heights and up to 100 states with quantities.
 */
export function inspect(id: string, offset: number, previewId?: string) {
   const { blocks, palette, entities = [], ...details } = inspectBuild(id, previewId);
   const counts = new Uint32Array(palette.length);
   const heights = offset === 0 ? new Set<number>() : undefined;
   for (const [, y, , index] of blocks) {
      counts[index]++;
      heights?.add(y);
   }
   const materials = palette
      .map((state, i) => ({ state, count: counts[i], items: counts[i] * quantity(state) }))
      .sort((a, b) => b.count - a.count);
   return {
      ...details,
      previewId,
      entities,
      support: installations().some((client) => client.id === details.version)
         ? reviewSupport(details.version, { blocks, palette, layers: details.layers })
         : undefined,
      min: bounds(blocks).min,
      occupiedY: heights && heights.size <= 384 ? [...heights].sort((a, b) => a - b) : undefined,
      occupiedLayerCount: heights?.size,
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
 * @param previewId Optional identifier of the draft to inspect.
 * @returns Up to 512 placements with their layer reference, total matches and revision.
 */
export function region(id: string, from: Point, to: Point, offset: number, previewId?: string) {
   const { revision, layers, blocks, palette } = inspectBuild(id, previewId);
   const { x0, x1, y0, y1, z0, z1 } = box(from, to);
   const page: typeof blocks = [];
   let total = 0;
   for (const block of blocks) {
      const [x, y, z] = block;
      if (x < x0 || x > x1 || y < y0 || y > y1 || z < z0 || z > z1) continue;
      if (total >= offset && page.length < 512) page.push(block);
      total++;
   }
   return { revision, previewId, layers, total, ...new Grid({ palette, blocks: page }).compact() };
}
