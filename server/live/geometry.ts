import { cellKey, type LiveGeometry, type LiveSegment } from '../../shared/live.ts';
import type { Build, Point } from '../../shared/types.ts';

type Cells = Pick<Build, 'blocks' | 'palette'>;

/** Project only renderer inputs, referring to the saved map by snapshot number.
 * @param build Resolved proposal, possibly carrying private placement inputs and map notes.
 * @returns The public geometry without any authoring metadata.
 */
export function geometry(build: Build): LiveGeometry {
   const { blocks, palette, size, layers, entities, snapshot } = build;
   return { blocks, palette, size, layers, entities, snapshot };
}

/** Compare the effective states of two complete builds across independent palettes.
 * @param previous Saved geometry or the preceding proposal before applying the batch.
 * @param next Resolved proposal after all implicit placements and connections.
 * @returns Only changed cells, compact canonical states, air positions and final dimensions.
 */
export function difference(
   previous: Cells,
   next: Build
): Pick<LiveSegment, 'blocks' | 'palette' | 'removed' | 'size'> {
   const before = new Map<number, Build['blocks'][number]>();
   for (const cell of previous.blocks) before.set(cellKey(cell), cell);
   const states = new Map<string, number>();
   const blocks: Build['blocks'] = [];
   for (const cell of next.blocks) {
      const key = cellKey(cell);
      const original = before.get(key);
      const [x, y, z, index] = cell;
      const state = next.palette[index];
      if (original) {
         before.delete(key);
         if (previous.palette[original[3]] === state) continue;
      }
      const local = states.get(state) ?? states.size;
      if (local === states.size) states.set(state, local);
      blocks.push([x, y, z, local]);
   }
   const removed: Point[] = [];
   for (const [x, y, z] of before.values()) removed.push([x, y, z]);
   return { blocks, palette: [...states.keys()], removed, size: next.size };
}
