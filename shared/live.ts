import type { Build, Point } from './types.ts';

export const phases = [
   'planning',
   'structure',
   'interior',
   'landscape',
   'lighting',
   'review',
   'correction',
] as const;
export type LiveActivity = {
   phase?: (typeof phases)[number];
   message?: string;
   point?: string;
};

export type LiveCursor = {
   mcpVersion?: string;
   projectId: string;
   sessionId: string;
   draftId: string;
   baseRevision: number;
   seq: number;
};

export type LiveGeometry = Pick<
   Build,
   'blocks' | 'palette' | 'size' | 'layers' | 'entities' | 'snapshot' | 'excavated' | 'workshop'
>;

export type LiveSegment = LiveCursor &
   Pick<LiveGeometry, 'blocks' | 'palette' | 'size' | 'excavated' | 'workshop'> & {
      type: 'segment';
      removed: Point[];
      zone?: string;
      origin?: string;
      activity?: LiveActivity;
   };

export type LiveEvent =
   | LiveSegment
   | (LiveCursor & { type: 'snapshot'; geometry: LiveGeometry; activity?: LiveActivity })
   | (LiveCursor & { type: 'planning'; message: string; phase?: LiveActivity['phase'] })
   | (LiveCursor & { type: 'activity'; message: string; phase?: LiveActivity['phase'] })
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

/** Merge effective cells in one scan, probing only keys inside the changed range.
 * @param geometry Full saved or provisional geometry before this batch.
 * @param segment Next contiguous batch with an independent palette.
 * @returns A new whole-project geometry retaining the saved map reference and entity positions.
 */
export function applySegment(geometry: LiveGeometry, segment: LiveSegment): LiveGeometry {
   const changed = new Set<number>();
   let lower = Infinity,
      upper = -Infinity;
   for (const cells of [segment.removed, segment.blocks]) {
      for (const cell of cells) {
         const key = cellKey(cell);
         lower = Math.min(lower, key);
         upper = Math.max(upper, key);
         changed.add(key);
      }
   }
   const blocks: Build['blocks'] = new Array(geometry.blocks.length + segment.blocks.length);
   let count = 0;
   const states = new Map(geometry.palette.map((state, index) => [state, index]));
   const used = new Uint8Array(states.size);
   for (const cell of geometry.blocks) {
      const key = cellKey(cell);
      if (key >= lower && key <= upper && changed.has(key)) continue;
      used[cell[3]] = 1;
      blocks[count++] = cell;
   }
   for (const [x, y, z, index] of segment.blocks) {
      const state = segment.palette[index];
      if (state === undefined) throw new RangeError('Invalid segment palette');
      const local = states.get(state) ?? states.size;
      if (local === states.size) states.set(state, local);
      if (local < used.length) used[local] = 1;
      blocks[count++] = [x, y, z, local];
   }
   blocks.length = count;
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
   return {
      blocks,
      palette,
      size: segment.size,
      workshop: segment.workshop,
      layers,
      entities,
      snapshot,
      excavated: segment.excavated ?? geometry.excavated,
   };
}
