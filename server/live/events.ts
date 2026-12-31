import { z } from 'zod';

import { cellKey, type LiveEvent, type LiveSegment, phases } from '../../shared/live.ts';
import { extent } from '../../shared/map.ts';
import { maxVolume } from '../../shared/overworld.ts';
import { entities } from '../core/editing/entity-schema.ts';
import { MAX_BLOCKS, MAX_COORD, MAX_VOLUME, MIN_COORD } from '../core/limits.ts';
import { placeId } from '../core/editing/map-schema.ts';
import { workshopPalette } from '../core/editing/workshop.ts';

const message = z
   .string()
   .trim()
   .min(1)
   .max(160)
   .regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]+$/u)
   .refine(
      (text) =>
         !/https?:\/\/|[a-z]:\\|(?:^|\s)\/\S|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/i.test(
            text
         )
   );
export const status = z.strictObject({
   phase: z.enum(phases).optional(),
   message: message.describe(
      'Short public task and place in the player’s language. No private reasoning or secrets.'
   ),
});
export const activity = status.extend({
   message: message.optional().describe('One short public sentence in the player’s language.'),
   point: placeId.optional().describe('Existing waypoint ID only. Never moves the camera.'),
});

const revision = z.int().positive();
export const cursor = z.strictObject({
   mcpVersion: z.string().max(128).optional(),
   projectId: z.uuid(),
   sessionId: z.uuid(),
   draftId: z.uuid(),
   baseRevision: revision,
   seq: revision,
});

const coord = z.int().min(MIN_COORD).max(MAX_COORD);
const length = z
   .int()
   .min(0)
   .max(MAX_COORD - MIN_COORD + 1);
const state = z
   .string()
   .max(512)
   .regex(
      /^(?:(?:minecraft:)?[a-z0-9_]+(?:\[[a-z0-9_=,]+\])?|workshop:[a-zA-Z0-9_/-]+(?:\[turn=[1-3]\])?)$/
   );

/** Validate packed coordinates in place on a freshly decoded transport message.
 * @param value Unknown list from the local channel.
 * @param width Three for removals, four for placements with a palette index.
 * @returns Whether the list is bounded and every tuple has valid integer fields.
 */
function validPositions(value: unknown, width: 3 | 4): boolean {
   if (!Array.isArray(value) || value.length > MAX_BLOCKS) return false;
   for (const cell of value) {
      if (!Array.isArray(cell) || cell.length !== width) return false;
      for (let axis = 0; axis < 3; axis++) {
         const coordinate = cell[axis];
         if (!Number.isInteger(coordinate) || coordinate < MIN_COORD || coordinate > MAX_COORD)
            return false;
      }
      if (width === 4 && (!Number.isInteger(cell[3]) || cell[3] < 0 || cell[3] >= MAX_BLOCKS))
         return false;
   }
   return true;
}

const cells = {
   workshop: workshopPalette.optional(),
   excavated: z.array(z.int().min(0).lt(maxVolume)).max(maxVolume).optional(),
   size: z.tuple([length, length, length]),
   palette: z.array(state).max(MAX_BLOCKS),
   blocks: z.custom<LiveSegment['blocks']>((value) => validPositions(value, 4)),
};
const geometry = z.strictObject({
   ...cells,
   layers: z.strictObject({ minY: coord, seaLevel: coord, maxY: coord }).optional(),
   entities: entities.optional(),
   snapshot: revision,
});

/** Validate references and cell uniqueness after checking the transport envelope.
 * @param event A structurally valid, bounded local message.
 * @returns Whether the effective positions and palette form one coherent update.
 */
function validCells(event: LiveEvent): boolean {
   if (event.type !== 'segment' && event.type !== 'snapshot') return true;
   const { palette, blocks, size, workshop } = event.type === 'segment' ? event : event.geometry;
   if (palette.some((key) => key.startsWith('workshop:') && !workshop?.[key.split('[')[0]]))
      return false;
   if (new Set(palette).size !== palette.length || size[0] * size[1] * size[2] > MAX_VOLUME)
      return false;
   const seen = new Set<number>();
   for (const block of blocks) {
      const key = cellKey(block);
      if (block[3] >= palette.length || seen.has(key)) return false;
      seen.add(key);
   }
   if (event.type === 'snapshot') {
      const actual = extent(blocks).size;
      return actual.every((side, index) => side === size[index]);
   }
   for (const position of event.removed) {
      const key = cellKey(position);
      if (seen.has(key)) return false;
      seen.add(key);
   }
   return true;
}

export const eventSchema = z
   .discriminatedUnion('type', [
      cursor.extend({ type: z.literal('snapshot'), geometry, activity: activity.optional() }),
      cursor.extend({
         type: z.literal('segment'),
         ...cells,
         removed: z.custom<LiveSegment['removed']>((value) => validPositions(value, 3)),
         zone: placeId.optional(),
         origin: placeId.optional(),
         activity: activity.optional(),
      }),
      cursor.extend({ type: z.literal('planning'), ...status.shape }),
      cursor.extend({ type: z.literal('activity'), ...status.shape }),
      cursor.extend({ type: z.literal('committed'), revision, snapshot: revision }),
      cursor.extend({ type: z.literal(['discarded', 'stale']) }),
   ])
   .refine(validCells);
