import { z } from 'zod';

export const localId = z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/);
const ids = z.array(localId).min(1).max(64);
const text = z.string().trim().min(1).max(500);
const named = { id: localId, name: text.max(80), description: text.optional() };
const ms = z.int().min(0).max(300000);
const weight = z.number().min(0).max(1);
const priority = z.int().min(-1000).max(1000);
const blend = z.enum(['override', 'add']);
const curve = z.enum(['step', 'linear', 'smooth', 'easeIn', 'easeOut', 'easeInOut']);
export const address = {
   partId: localId,
   kind: z.enum(['rotation', 'translation', 'scale']),
   axis: z.enum(['x', 'y', 'z']),
};
export const keyframe = z.strictObject({
   timeMs: ms,
   value: z.number().min(-4096).max(4096),
   easing: curve.optional().describe('Outgoing segment, linear by default.'),
   direct: z
      .boolean()
      .optional()
      .describe(
         'Rotation only. True follows literal degrees for intentional turns, otherwise shortest feasible path.'
      ),
});
export const track = z.strictObject({
   ...address,
   keys: z
      .array(keyframe)
      .min(1)
      .max(512)
      .describe(
         'Strictly increasing integer milliseconds. Rest before first key. Hold after last.'
      ),
});
const tracks = z.array(track).min(1).max(128);
const marker = z.strictObject({
   ...named,
   timeMs: ms,
   partId: localId.optional(),
   anchorId: localId.optional(),
});
const transition = z.strictObject({
   to: localId,
   durationMs: ms.min(1).max(30000),
   easing: curve.exclude(['step']).optional(),
});
const layer = z.strictObject({
   animationId: localId,
   weight: weight.optional(),
   priority: priority.optional(),
   blend: blend.optional(),
   partIds: ids.optional(),
   channels: z.array(z.strictObject(address)).min(1).max(128).optional(),
});
const variantTracks = z.strictObject({ variantId: localId, stateId: localId.optional(), tracks });
export const animation = z.strictObject({
   ...named,
   purpose: text.optional(),
   durationMs: ms.min(1),
   mode: z
      .enum(['once', 'loop', 'pingPong', 'hold', 'rest'])
      .describe(
         'Once stops at the last frame then releases. Hold retains it. Rest eases from the last key of each track back to neutral by durationMs.'
      ),
   tracks: z
      .array(track)
      .max(128)
      .describe('One track per local channel. Use [] for a composition made only of layers.'),
   priority: priority.optional(),
   weight: weight.optional(),
   blend: blend.optional(),
   layers: z
      .array(layer)
      .min(1)
      .max(8)
      .optional()
      .describe(
         'Mix independent clips at the same elapsed time. Masks intersect. Higher priority applies last. Ties follow list order then main clip. Add uses offsets from rest. In rest mode layers fade out over the last fifth of the clip.'
      ),
   variantIds: ids.optional(),
   stateIds: ids.optional(),
   eventIds: ids.optional().describe('Offer previews wherever both event and clip are available.'),
   overrides: z
      .array(variantTracks)
      .min(1)
      .max(32)
      .optional()
      .describe(
         'Replace individual channels on a selected variant. Variant + state takes precedence.'
      ),
   markers: z
      .array(marker)
      .max(128)
      .optional()
      .describe(
         'Time cues on active clips and positive-weight layers. Explicit part/channel masks keep global cues and cues whose part or anchor owner retains a channel. Looping layers keep phase through parent loops, reflections follow the parent. Continuous playback reports crossings in either direction, excluding the departure instant. Seeks, pauses and outgoing clips are silent.'
      ),
   transitions: z
      .array(transition)
      .max(32)
      .optional()
      .describe(
         'Outgoing crossfades from the actual current pose to the target playing from zero.'
      ),
});
export const animations = z.array(animation).max(64);
export type Animation = z.infer<typeof animation>;
export type Track = z.infer<typeof track>;
export type Interpolation = z.infer<typeof curve>;
export type Marker = z.infer<typeof marker>;
