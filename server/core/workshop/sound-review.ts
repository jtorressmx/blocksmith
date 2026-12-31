import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';

import { localId } from '../../../shared/animation-schema.ts';
import {
   appearance,
   compatible,
   inScope,
   type ModelFamily,
   selectionFor,
} from '../../../shared/model-family.ts';
import {
   availableSounds,
   mixRate,
   type Played,
   soundEngine,
} from '../../../shared/sound-engine.ts';
import { assetId, type Recording } from '../../../shared/sound-schema.ts';
import type { Point } from '../../../shared/types.ts';
import {
   reviewAnimation,
   reviewOptions,
   reviewTimeline,
   timelineCues,
} from './animation-review.ts';
import { UserError } from '../limits.ts';
import { assetWave, type SoundBank } from './sound-assets.ts';
import { readWav, wav } from './sound-codec.ts';
import type { TextureBank } from './visual-assets.ts';

export const soundOptions = reviewOptions.partial().extend({
   assetId: assetId.optional(),
   soundId: localId.optional(),
   eventId: localId.optional(),
   linkId: localId.optional(),
   sample: z.int().min(0).max(15).optional().describe('Fixed zero-based alternative for soundId.'),
   seed: z.int().nonnegative().max(4294967295).optional(),
   speed: z.number().min(0.1).max(4).optional(),
   spatial: z.boolean().optional(),
   solo: localId.optional(),
   visual: z.boolean().optional(),
   textAudio: z
      .boolean()
      .optional()
      .describe(
         'Return a base64 WAV in a text block instead of MCP audio for clients without audio support.'
      ),
});
type Options = z.infer<typeof soundOptions>;

/** Return auditable signal measurements separately from the actual listening material.
 * @param signal Output of the offline mixer or an individual decoded asset.
 * @param details Structured timing, selection and source metadata.
 * @param textAudio Use a base64 text block when binary MCP audio is unsupported.
 * @param images Optional matching visual review.
 * @returns Structured text plus playable WAV and optional frames.
 */
function result(
   signal: Recording,
   details: object,
   textAudio?: boolean,
   images?: CallToolResult
): CallToolResult {
   let peak = 0,
      clipped = 0;
   for (const channel of signal.channels)
      for (const x of channel) {
         peak = Math.max(peak, Math.abs(x));
         if (Math.abs(x) >= 0.99997) clipped++;
      }
   const data = wav(signal).toString('base64');
   return {
      content: [
         {
            type: 'text',
            text: JSON.stringify({
               ...details,
               format: 'PCM16 WAV',
               rate: signal.rate,
               channels: signal.channels.length,
               durationMs: (1000 * signal.channels[0].length) / signal.rate,
               peak,
               clipped,
               assessment:
                  'Signal measurements only. Audition the WAV separately before judging quality.',
            }),
         },
         textAudio
            ? { type: 'text', text: JSON.stringify({ mimeType: 'audio/wav', data }) }
            : { type: 'audio', mimeType: 'audio/wav', data },
         ...(images?.content ?? []),
      ],
   };
}

/** Render a repeatable audition via the same frame clock, attenuation and envelopes as the player.
 * @param family Optional private family. A single raw asset needs no family.
 * @param bank Session-specific assets.
 * @param textures Session sprites for the image stream.
 * @param input Validated options for one asset, sound, link, event, state or animation interval.
 * @returns PCM, measurements, timing diagnostics and optional aligned images.
 */
export async function reviewSound(
   family: ModelFamily | undefined,
   bank: SoundBank,
   input: Options,
   textures: TextureBank = new Map()
): Promise<CallToolResult> {
   const { assetId, soundId, eventId, animationId, linkId, sample, seed = 1, solo } = input;
   if (assetId)
      return result(readWav(await assetWave(assetId, bank)), { assetId }, input.textAudio);
   if (!family) throw new UserError('Selecciona un borrador con previewId.');
   const sound = family.sounds?.find((s) => s.id === soundId);
   const event = family.events?.find((e) => e.id === eventId);
   const clip = family.animations?.find((c) => c.id === animationId);
   const link = family.soundLinks?.find((l) => l.id === linkId);
   if (
      (soundId && !sound) ||
      (eventId && !event) ||
      (animationId && !clip) ||
      (linkId && !link) ||
      (solo && !family.sounds?.some((s) => s.id === solo))
   )
      throw new UserError('No existe la referencia solicitada.');
   if (
      Number(!!sound) + Number(!!link) + Number(!!(event || clip)) > 1 ||
      (!sound && !link && !event && !clip && !input.selection?.stateId) ||
      (sample !== undefined && (!sound || !sound.samples[sample])) ||
      (input.visual && (sound || link || input.compareEffects))
   )
      throw new UserError(
         'Elige sonido, asociación, estado, evento o animación y una variación compatible.'
      );
   const scope = sound ?? clip ?? event;
   const matching =
      link && !input.selection
         ? ['base', ...family.variants.map((v) => v.id)]
              .flatMap((variantId) =>
                 [
                    undefined,
                    ...family.states.filter((s) => compatible(s, variantId)).map((s) => s.id),
                 ].map((stateId) => ({ variantId, stateId }))
              )
              .find((choice) => availableSounds(family, choice).some((v) => v.link.id === link.id))
         : undefined;
   const requested = input.selection ?? matching ?? (scope ? selectionFor(family, scope) : {});
   const actual = appearance(family, requested);
   const selection = { variantId: actual.variant?.id ?? 'base', stateId: actual.state?.id };
   if (
      [sound, event, clip].some((s) => s && !inScope(s, selection.variantId, selection.stateId)) ||
      (link && !availableSounds(family, selection).some((v) => v.link.id === linkId))
   )
      throw new UserError('El sonido o la acción no están disponibles para esta apariencia.');
   const view = input.view ?? (input.transitions ? 'transition' : 'sheet');
   if (view === 'pose' || view === 'compare')
      throw new UserError('Selecciona un intervalo para la revisión de audio.');
   const tail =
      clip &&
      view !== 'seam' &&
      !input.transitions &&
      !(input.repeat ?? (clip.mode === 'loop' || clip.mode === 'pingPong'))
         ? Math.max(clip.durationMs, Math.min(clip.durationMs + 500, 30000 * (input.speed ?? 1)))
         : undefined;
   const options = animationId
      ? { ...input, endMs: input.endMs ?? tail, selection, animationId, view }
      : undefined;
   const plan = options ? reviewTimeline(family, options) : undefined;
   const speed = input.speed ?? 1;
   const from = plan?.times[0] ?? input.timeMs ?? 0;
   const to = plan?.times.at(-1) ?? input.endMs ?? from + 3000;
   if (to === from || Math.abs(to - from) / speed > 30000)
      throw new UserError('Elige un intervalo de audio de hasta 30 segundos.');
   const velocity = Math.sign(to - from) * speed;
   const preRoll = velocity > 0 ? Math.min(30 * mixRate, Math.round((from * 24) / speed)) : 0;
   const begin = Math.max(0, from - (preRoll * velocity) / 24);
   const assets = new Map<string, Recording>();
   const definitions = sound
      ? [sound]
      : availableSounds(family, selection)
           .filter((v) => !link || v.link.id === link.id)
           .map((v) => v.sound);
   for (const s of definitions)
      for (const v of [...s.samples, ...(s.layers ?? [])])
         if (!assets.has(v.assetId))
            assets.set(v.assetId, readWav(await assetWave(v.assetId, bank)));
   const played: Played[] = [];
   const preceding: Played[] = [];
   let truncated = false,
      preLimitPeak = 0;
   const engine = soundEngine(family, selection, assets, (p) => {
      const audible = p.atMs >= preRoll / 24;
      if (!audible && preceding.length >= 32) preceding.shift();
      if (!audible || played.length < 2048)
         (audible ? played : preceding).push({
            ...p,
            atMs: p.atMs - preRoll / 24,
            timelineMs: p.timelineMs + (plan?.segments[active]?.start ?? 0),
         });
      else truncated = true;
   });
   if (begin > 0.001 && velocity > 0)
      engine.warnings.add('La revisión reconstruye hasta 30 s previos al intervalo.');
   const frames = Math.ceil((Math.abs(to - from) * 24) / speed) + preRoll;
   const left = new Float32Array(frames),
      right = new Float32Array(frames);
   const directions: Record<NonNullable<Options['camera']>, Point> = {
      isometric: [1, 0.65, 1.6],
      front: [0, 0, 1],
      back: [0, 0, -1],
      left: [-1, 0, 0],
      right: [1, 0, 0],
      top: [0, 1, 0.00001],
   };
   const direction = input.spatial === false ? undefined : directions[input.camera ?? 'isometric'];
   const repeat = view === 'seam' ? true : input.repeat;
   let active = -1;
   let finished = false;
   for (let i = 0; i < frames;) {
      const at = begin + (i * velocity) / 24;
      const segments = plan?.segments ?? [];
      const index = Math.max(
         0,
         segments.findLastIndex((s) => (velocity > 0 ? s.start <= at : s.start < at))
      );
      const segment = segments[index];
      const local = at - (segment?.start ?? 0);
      if (index !== active) {
         engine.enter(
            {
               program: segment?.program,
               fade: segment?.fade,
               repeat,
               eventId: i ? undefined : eventId,
               linkId,
               soundId,
               seed,
               sample,
               solo,
            },
            local,
            i === 0 ? !clip || begin === 0 || velocity < 0 : true
         );
         active = index;
         finished = false;
      }
      const c = segment?.program.clip;
      if (
         c &&
         !finished &&
         !(repeat ?? (c.mode === 'loop' || c.mode === 'pingPong')) &&
         velocity > 0 &&
         local > c.durationMs
      ) {
         engine.finish();
         finished = true;
      }
      const next = velocity > 0 ? segments[index + 1]?.start : index ? segment.start : undefined;
      const stop = Math.min(
         frames,
         i + 480,
         next === undefined
            ? Infinity
            : Math.max(i + 1, Math.ceil(((next - begin) * 24) / velocity))
      );
      const peak = engine.render(
         left.subarray(i, stop),
         right.subarray(i, stop),
         local,
         velocity,
         direction
      );
      if (stop > preRoll) preLimitPeak = Math.max(preLimitPeak, peak);
      i = stop;
   }
   const interval = plan ? timelineCues(plan.segments, from, to, repeat) : undefined;
   if (!played.length && !preLimitPeak)
      engine.warnings.add('No se activaron sonidos durante este intervalo.');
   const details = {
      ...selection,
      seed,
      speed: velocity,
      fromMs: from,
      toMs: to,
      played,
      preceding: preceding.length ? preceding : undefined,
      truncated,
      eventId,
      interval,
      preLimitPeak,
      limited: preLimitPeak > 0.85,
      warnings: [...engine.warnings],
   };
   return result(
      { rate: mixRate, channels: [left.subarray(preRoll), right.subarray(preRoll)] },
      details,
      input.textAudio,
      input.visual
         ? reviewAnimation(
              family,
              options ?? { ...input, selection, view, timeMs: from, endMs: to },
              textures
           )
         : undefined
   );
}
