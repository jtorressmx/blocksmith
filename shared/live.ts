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

/** Merge effective cells without interpreting authoring operations or retaining unused states.
 * @param geometry Full saved or provisional geometry before this batch.
 * @param segment Next contiguous batch with an independent palette.
 * @returns A new whole-project geometry retaining the saved map reference and entity positions.
 */
export function applySegment(geometry: LiveGeometry, segment: LiveSegment): LiveGeometry {
   const changed = new Set(segment.removed.map(cellKey));
   for (const cell of segment.blocks) changed.add(cellKey(cell));
   const remaining = geometry.blocks.filter((cell) => !changed.has(cellKey(cell)));
   const used = new Set(remaining.map((cell) => cell[3]));
   const palette = geometry.palette.filter((_, index) => used.has(index));
   const states = new Map(palette.map((state, index) => [state, index]));
   const blocks: Build['blocks'] = remaining;
   if (palette.length !== geometry.palette.length) {
      const indices = geometry.palette.map((state) => states.get(state));
      for (let i = 0; i < blocks.length; i++) {
         const [x, y, z, index] = blocks[i];
         const next = indices[index];
         if (next === undefined) throw new RangeError('Invalid base palette');
         if (index !== next) blocks[i] = [x, y, z, next];
      }
   }
   for (const [x, y, z, index] of segment.blocks) {
      const state = segment.palette[index];
      if (state === undefined) throw new RangeError('Invalid segment palette');
      const local = states.get(state) ?? states.size;
      if (local === states.size) {
         palette.push(state);
         states.set(state, local);
      }
      blocks.push([x, y, z, local]);
   }
   const { layers, entities, snapshot } = geometry;
   return { blocks, palette, size: segment.size, layers, entities, snapshot };
}
