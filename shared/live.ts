import type { Build, Point } from './types.ts';

export const phases = ['structure', 'interior', 'landscape', 'lighting', 'correction'] as const;
export type LiveActivity = {
   phase?: (typeof phases)[number];
   message?: string;
   point?: string;
};

export type LiveCursor = {
   projectId: string;
   sessionId: string;
   draftId: string;
   baseRevision: number;
   seq: number;
};

export type LiveGeometry = Pick<
   Build,
   'blocks' | 'palette' | 'size' | 'layers' | 'entities' | 'snapshot'
>;

export type LiveSegment = LiveCursor &
   Pick<LiveGeometry, 'blocks' | 'palette' | 'size'> & {
      type: 'segment';
      removed: Point[];
      zone?: string;
      origin?: string;
      activity?: LiveActivity;
   };

export type LiveEvent =
   | LiveSegment
   | (LiveCursor & { type: 'snapshot'; geometry: LiveGeometry })
   | (LiveCursor & { type: 'activity'; message: string })
   | (LiveCursor & { type: 'committed'; revision: number; snapshot: number })
   | (LiveCursor & { type: 'discarded' | 'stale' });

/** Compare public draft identities independently of playback progress.
 * @param a First cursor or event.
 * @param b Second cursor or event.
 * @returns Whether both describe the same proposal against the same saved revision.
 */
export function sameDraft(a: LiveCursor, b: LiveCursor): boolean {
   return (
      a.projectId === b.projectId &&
      a.sessionId === b.sessionId &&
      a.draftId === b.draftId &&
      a.baseRevision === b.baseRevision
   );
}

/** Pack already validated signed project coordinates into one exact number.
 * @param cell A position with an optional trailing palette index.
 * @returns A key shared by full geometry and segment cells.
 */
export function cellKey([x, y, z]: [number, number, number, number?]): number {
   return (y * 65536 + z) * 65536 + x;
}

/** Merge effective cells in one scan, keeping palette indices stable until a state disappears.
 * @param geometry Full saved or provisional geometry before this batch.
 * @param segment Next contiguous batch with an independent palette.
 * @returns A new whole-project geometry retaining the saved map reference and entity positions.
 */
export function applySegment(geometry: LiveGeometry, segment: LiveSegment): LiveGeometry {
   const changed = new Set<number>();
   for (const cell of segment.removed) changed.add(cellKey(cell));
   for (const cell of segment.blocks) changed.add(cellKey(cell));
   const blocks: Build['blocks'] = [];
   const states = new Map(geometry.palette.map((state, index) => [state, index]));
   const used = new Uint8Array(states.size);
   for (const cell of geometry.blocks) {
      if (changed.has(cellKey(cell))) continue;
      used[cell[3]] = 1;
      blocks.push(cell);
   }
   for (const [x, y, z, index] of segment.blocks) {
      const state = segment.palette[index];
      if (state === undefined) throw new RangeError('Invalid segment palette');
      const local = states.get(state) ?? states.size;
      if (local === states.size) states.set(state, local);
      if (local < used.length) used[local] = 1;
      blocks.push([x, y, z, local]);
   }
   let palette = geometry.palette;
   if (used.includes(0)) {
      const indices = new Int32Array(states.size).fill(-1);
      palette = [];
      for (const [state, index] of states) {
         if (used[index] === 0) continue;
         indices[index] = palette.push(state) - 1;
      }
      for (let i = 0; i < blocks.length; i++) {
         const [x, y, z, index] = blocks[i];
         const next = indices[index];
         if (next === undefined || next < 0) throw new RangeError('Invalid base palette');
         if (index !== next) blocks[i] = [x, y, z, next];
      }
   } else if (states.size !== palette.length) palette = [...states.keys()];
   const { layers, entities, snapshot } = geometry;
   return { blocks, palette, size: segment.size, layers, entities, snapshot };
}
