import { quantity } from '../../shared/materials.ts';
import type { Point } from '../../shared/types.ts';
import { installations } from '../game/installations.ts';
import { bounds } from './geometry.ts';
import { Grid } from './grid.ts';
import { read } from './queries.ts';
import { box } from './selection.ts';
import { reviewSupport } from './support.ts';

/**
 * Count each exact block state and return a compact project overview.
 * @param id Project identifier.
 * @param offset First state in descending frequency order.
 * @returns Summary, minimum corner, available support checks and up to 100 states with quantities.
 */
export function inspect(id: string, offset: number) {
   const { blocks, palette, entities = [], ...details } = read(id);
   const counts = new Uint32Array(palette.length);
   for (const block of blocks) counts[block[3]]++;
   const materials = palette
      .map((state, i) => ({ state, count: counts[i], items: counts[i] * quantity(state) }))
      .sort((a, b) => b.count - a.count);
   return {
      ...details,
      entities,
      support: installations().some((client) => client.id === details.version)
         ? reviewSupport(details.version, { blocks, palette })
         : undefined,
      min: bounds(blocks).min,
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
 * @returns Up to 512 block placements, total matches and revision for consistency.
 */
export function region(id: string, from: Point, to: Point, offset: number) {
   const { revision, blocks, palette } = read(id);
   const { x0, x1, y0, y1, z0, z1 } = box(from, to);
   const page: typeof blocks = [];
   let total = 0;
   for (const block of blocks) {
      const [x, y, z] = block;
      if (x < x0 || x > x1 || y < y0 || y > y1 || z < z0 || z > z1) continue;
      if (total >= offset && page.length < 512) page.push(block);
      total++;
   }
   return { revision, total, ...new Grid({ palette, blocks: page }).compact() };
}
