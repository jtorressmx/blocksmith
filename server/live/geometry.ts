import { cellKey, type LiveGeometry, type LiveSegment } from '../../shared/live.ts';
import type { Build, Point } from '../../shared/types.ts';

type Cells = Pick<Build, 'blocks' | 'palette' | 'excavated'>;

/** Project only renderer inputs, referring to the saved map by snapshot number.
 * @param build Resolved proposal, possibly carrying private placement inputs and map notes.
 * @returns The public geometry without any authoring metadata.
 */
export function geometry(build: Build): LiveGeometry {
   const { blocks, palette, size, layers, entities, snapshot } = build;
   return {
      blocks,
      palette,
      size,
      layers,
      entities,
      snapshot,
      workshop: build.workshop,
      excavated: build.excavated,
   };
}

/** Compare effective states across independent palettes, indexing only displaced cells.
 * @param previous Saved geometry or the preceding proposal before applying the batch.
 * @param next Resolved proposal after all implicit placements and connections.
 * @returns Changed cells, canonical states, air, dimensions and the full mask, including an empty mask on restoration.
 */
export function difference(
   previous: Cells,
   next: Build
): Pick<LiveSegment, 'blocks' | 'palette' | 'removed' | 'size' | 'excavated' | 'workshop'> {
   const before = new Map<number, Build['blocks'][number]>();
   for (let i = 0; i < previous.blocks.length; i++) {
      const cell = previous.blocks[i];
      const key = cellKey(cell);
      if (!next.blocks[i] || cellKey(next.blocks[i]) !== key) before.set(key, cell);
   }
   const states = new Map<string, number>();
   const blocks: Build['blocks'] = [];
   for (let i = 0; i < next.blocks.length; i++) {
      const cell = next.blocks[i];
      const key = cellKey(cell);
      const prior = previous.blocks[i];
      const aligned = prior && cellKey(prior) === key;
      const original = aligned ? prior : before.get(key);
      if (original && !aligned) before.delete(key);
      const [x, y, z, index] = cell;
      const state = next.palette[index];
      if (original && previous.palette[original[3]] === state) continue;
      const local = states.get(state) ?? states.size;
      if (local === states.size) states.set(state, local);
      blocks.push([x, y, z, local]);
   }
   const removed: Point[] = [];
   for (const [x, y, z] of before.values()) removed.push([x, y, z]);
   return {
      blocks,
      palette: [...states.keys()],
      removed,
      size: next.size,
      workshop: next.workshop,
      excavated: next.excavated ?? (previous.excavated?.length ? [] : undefined),
   };
}
