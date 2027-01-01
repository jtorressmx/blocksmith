import { z } from 'zod';

import { localId } from './animation-schema.ts';

export const assetId = z.string().regex(/^[0-9a-f]{64}$/);
export const soundSource = z.strictObject({
   edition: z.literal('java'),
   version: z.string().min(1).max(80),
   event: z.string().min(1).max(96),
   variant: z.int().min(0).max(31),
});
export type SoundSource = z.infer<typeof soundSource>;
const ids = z.array(localId).min(1).max(64);
const scope = { variantIds: ids.optional(), stateIds: ids.optional() };
const volume = z.number().min(0).max(2);
const pitch = z.number().min(-24).max(24).describe('Semitones relative to the recorded sample.');
const ms = z.int().min(0).max(30000);
const coord = z.number().min(-4096).max(4096);
const origin = z.strictObject({
   partId: localId.optional(),
   anchorId: localId.optional(),
   position: z
      .tuple([coord, coord, coord])
      .optional()
      .describe(
         'Rest model pixels, transformed by partId when present. Omit for part pivot or model center.'
      ),
   distance: z
      .number()
      .min(0.1)
      .max(100)
      .optional()
      .describe('Attenuation reference in blocks, default 3.'),
});
const sample = z.strictObject({
   assetId,
   weight: z.number().positive().max(1000).optional(),
   volume: volume.optional(),
   pitch: pitch.optional(),
   delayMs: ms.optional(),
   durationMs: ms.min(1).optional(),
});
export const soundDefinition = z.strictObject({
   id: localId,
   name: z.string().trim().min(1).max(80),
   description: z.string().trim().min(1).max(500).optional(),
   purpose: z.string().trim().min(1).max(500).optional(),
   category: z.string().trim().min(1).max(64).optional(),
   samples: z.array(sample).min(1).max(16).describe('Choose one alternative on each trigger.'),
   layers: z
      .array(sample)
      .max(7)
      .optional()
      .describe('Also play each contribution, relative to the same trigger.'),
   selection: z
      .enum(['sequence', 'random', 'weighted', 'shuffle'])
      .optional()
      .describe('Default shuffle avoids consecutive repeats.'),
   volume: volume.optional(),
   pitch: pitch.optional(),
   speed: z.number().min(0.25).max(4).optional(),
   volumeVariation: z.number().min(0).max(0.5).optional(),
   pitchVariation: z.number().min(0).max(4).optional(),
   loop: z
      .boolean()
      .optional()
      .describe(
         'Sustain the chosen sample until its action ends. A loop associated to an animation continues across cycles.'
      ),
   durationMs: ms.min(1).optional(),
   cooldownMs: ms.optional(),
   maxVoices: z.int().min(1).max(12).optional(),
   fadeInMs: ms.optional(),
   fadeOutMs: ms.optional(),
   origin: origin.optional(),
   ...scope,
});
export const soundLink = z.strictObject({
   id: localId,
   soundId: localId,
   trigger: z
      .union([
         z.strictObject({ animationId: localId, markerId: localId.optional() }),
         z.strictObject({ eventId: localId }),
         z.strictObject({ stateId: localId }),
      ])
      .describe(
         'One trigger. Omit markerId for clip activation. Marker IDs follow edits to marker time.'
      ),
   offsetMs: z
      .int()
      .min(-5000)
      .max(5000)
      .optional()
      .describe('Signed timeline offset from a marker, nonnegative for activation.'),
   volume: volume.optional(),
   probability: z.number().min(0).max(1).optional(),
   origin: origin.optional(),
   interrupt: z
      .enum(['stop', 'fade', 'finish'])
      .optional()
      .describe('Outgoing tails, default fade. Loops always stop or fade.'),
   transition: z
      .enum(['play', 'skip', 'fade'])
      .optional()
      .describe('Incoming during a crossfade, default play.'),
   ...scope,
});
export const sounds = z.array(soundDefinition).max(64);
export const soundLinks = z.array(soundLink).max(256);
export type SoundDefinition = z.infer<typeof soundDefinition>;
export type SoundLink = z.infer<typeof soundLink>;
export type Origin = z.infer<typeof origin>;
export type Recording = { rate: number; channels: Float32Array[] };
