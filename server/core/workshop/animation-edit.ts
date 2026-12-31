import { z } from 'zod';

import {
   address,
   type Animation,
   animation,
   keyframe,
   localId,
   type Track,
   track,
} from '../../../shared/animation-schema.ts';
import { channelId } from '../../../shared/model-animation.ts';
import { unique } from '../../../shared/model-parts.ts';
import { UserError } from '../limits.ts';

const channel = z.strictObject(address);
const updates = animation.omit({ id: true, tracks: true }).partial();
export const animationEdit = z.strictObject({
   id: localId,
   remove: z
      .boolean()
      .optional()
      .describe('Remove this clip only, rejecting dangling associations.'),
   changes: updates
      .optional()
      .describe(
         'Patch metadata. Only supplied fields change. Supplied lists replace those fields. Set name, durationMs and mode on creation.'
      ),
   clear: z
      .array(
         z.enum([
            'purpose',
            'description',
            'variantIds',
            'stateIds',
            'overrides',
            'eventIds',
            'layers',
            'weight',
            'priority',
            'blend',
            'transitions',
            'markers',
         ])
      )
      .max(12)
      .optional(),
   tracks: z
      .array(track)
      .max(128)
      .optional()
      .describe(
         'Insert or replace whole tracks by partId, kind and axis. Unrelated tracks are retained.'
      ),
   removeTracks: z.array(channel).max(128).optional(),
   setKeys: z
      .array(z.strictObject({ ...address, ...keyframe.shape }))
      .max(512)
      .optional()
      .describe(
         'Upsert keys at timeMs. Existing easing and direct flags are retained when omitted.'
      ),
   removeKeys: z
      .array(z.strictObject({ ...address, timeMs: keyframe.shape.timeMs }))
      .max(512)
      .optional()
      .describe('Delete specific times. Use removeTracks for a whole channel.'),
});
export type AnimationEdit = z.infer<typeof animationEdit>;

/** Apply one immutable edit, leaving the original validated draft available on any failure.
 * @param library Published or private animations.
 * @param edit Explicit insertions, replacements and removals for one clip.
 * @returns A candidate library, checked again with the entire family before publication.
 */
export function editAnimation(library: Animation[], edit: AnimationEdit): Animation[] {
   const current = library.find((a) => a.id === edit.id);
   if (edit.remove) {
      if (!current || Object.keys(edit).some((k) => k !== 'id' && k !== 'remove'))
         throw new UserError('Elige solo el identificador de la animación que quieres retirar.');
      return library.filter((c) => c !== current);
   }
   const tracks = new Map<string, Track>(current?.tracks.map((t) => [channelId(t), t]));
   unique([...(edit.tracks ?? []), ...(edit.removeTracks ?? [])].map(channelId));
   for (const t of edit.removeTracks ?? [])
      if (!tracks.delete(channelId(t)))
         throw new UserError('No existe la pista ' + channelId(t) + '.');
   for (const t of edit.tracks ?? []) tracks.set(channelId(t), t);
   unique(
      [...(edit.removeKeys ?? []), ...(edit.setKeys ?? [])].map(
         (k) => channelId(k) + '/' + k.timeMs
      )
   );
   for (const key of edit.removeKeys ?? []) {
      const id = channelId(key),
         old = tracks.get(id);
      if (!old?.keys.some((k) => k.timeMs === key.timeMs))
         throw new UserError('No existe el fotograma indicado en ' + id + '.');
      tracks.set(id, { ...old, keys: old.keys.filter((k) => k.timeMs !== key.timeMs) });
   }
   for (const { partId, kind, axis, ...key } of edit.setKeys ?? []) {
      const id = channelId({ partId, kind, axis });
      const keys = tracks.get(id)?.keys ?? [];
      const previous = keys.find((k) => k.timeMs === key.timeMs);
      tracks.set(id, {
         partId,
         kind,
         axis,
         keys: [...keys.filter((k) => k !== previous), { ...previous, ...key }].sort(
            (a, b) => a.timeMs - b.timeMs
         ),
      });
   }
   const result = { ...current, ...edit.changes, id: edit.id, tracks: [...tracks.values()] };
   for (const field of edit.clear ?? []) delete result[field];
   const parsed = animation.safeParse(result);
   if (!parsed.success)
      throw new UserError(
         'Revisa «' + edit.id + '»: ' + parsed.error.issues[0].path.join('.') + '.'
      );
   return current
      ? library.map((a) => (a === current ? parsed.data : a))
      : [...library, parsed.data];
}
