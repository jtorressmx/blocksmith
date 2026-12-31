import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

import { localId } from '../../shared/animation-schema.ts';
import { AppearanceError, type ModelFamily } from '../../shared/model-family.ts';
import { unique } from '../../shared/model-parts.ts';
import { assetId, soundDefinition, soundLink } from '../../shared/sound-schema.ts';
import { localEffects } from '../game/resources/sound.ts';
import { UserError } from '../core/limits.ts';
import { modelTarget } from '../core/workshop/model-schema.ts';
import { prepareModel } from '../core/workshop/models.ts';
import { addition, failure, offset, query, reply, targetVersion } from './protocol.ts';
import {
   catalogue,
   type SoundBank,
   soundImport,
   stageAsset,
} from '../core/workshop/sound-assets.ts';
import { reviewSound, soundOptions } from '../core/workshop/sound-review.ts';
import type { TextureBank } from '../core/workshop/visual-assets.ts';

type Candidate = ReturnType<typeof prepareModel>;
const patch = soundDefinition.partial().required({ id: true });
const edit = z.strictObject({
   previewId: z.uuid().optional(),
   replace: modelTarget.optional(),
   sounds: z
      .array(patch)
      .max(64)
      .optional()
      .describe(
         'Patch by ID. New definitions require name and samples. Supplied arrays replace just that field.'
      ),
   links: z
      .array(soundLink.partial().required({ id: true }))
      .max(256)
      .optional()
      .describe('Patch triggers by stable link ID. New links require trigger and soundId.'),
   removeSounds: z.array(localId).max(64).optional(),
   removeLinks: z.array(localId).max(256).optional(),
   clearOrigins: z
      .array(localId)
      .max(64)
      .optional()
      .describe('Sound IDs whose positional audio should be removed.'),
});

/** Apply immutable additions, partial updates and removals in one ID namespace.
 * @param existing Original members, if present.
 * @param changes Partial definitions retaining stable IDs.
 * @param removals IDs to delete.
 * @returns Merged candidates awaiting full validation.
 */
function merge<T extends { id: string }>(
   existing: T[] = [],
   changes: (Partial<T> & { id: string })[] = [],
   removals: string[] = []
) {
   unique([...changes.map((c) => c.id), ...removals]);
   const result = new Map<string, Partial<T> & { id: string }>(existing.map((c) => [c.id, c]));
   for (const id of removals)
      if (!result.delete(id)) throw new UserError('Referencia inexistente: ' + id + '.');
   for (const c of changes) result.set(c.id, { ...result.get(c.id), ...c });
   return [...result.values()];
}

/** Preserve unrelated definitions while patching sounds and associations atomically.
 * @param previous Private or published snapshot.
 * @param changes Validated edit tool arguments.
 * @returns Updated library and trigger list.
 */
function update(previous: ModelFamily, changes: z.infer<typeof edit>) {
   const sounds = merge(previous.sounds, changes.sounds, changes.removeSounds);
   const links = merge(previous.soundLinks, changes.links, changes.removeLinks);
   for (const id of changes.clearOrigins ?? [])
      if (!sounds.some((s) => s.id === id)) throw new UserError('No existe el sonido ' + id + '.');
   const definitions = soundDefinition.array().safeParse(sounds);
   const associations = soundLink.array().safeParse(links);
   if (!definitions.success || !associations.success)
      throw new UserError(
         'Completa el nombre y las muestras de cada sonido y el disparador y sonido de cada enlace.'
      );
   return {
      sounds: definitions.data.map((s) =>
         changes.clearOrigins?.includes(s.id) ? { ...s, origin: undefined } : s
      ),
      soundLinks: associations.data,
   };
}

/** Attach session-scoped sound discovery, import, editing and review.
 * @param server MCP host.
 * @param bank Private assets of this session.
 * @param textures Session sprites for synchronized images.
 * @param find Resolve a retained preview by its ID.
 * @param retain Validate and retain an immutable candidate.
 * @param used Whether an asset ID is needed by a retained preview.
 * @returns Nothing.
 */
export function registerSounds(
   server: McpServer,
   bank: SoundBank,
   textures: TextureBank,
   find: (id: string) => Candidate,
   retain: (draft: Candidate, parent?: string) => CallToolResult,
   used: (id: string) => boolean
) {
   server.registerTool(
      'list_sound_assets',
      {
         description:
            'List reusable published and private assets. Supply minecraft with edition and exact installed version to search local effects and variation indices. Java indexes only. No music. Up to 50 results.',
         annotations: query,
         inputSchema: z.strictObject({
            query: z.string().max(96).optional(),
            offset,
            minecraft: z
               .strictObject({
                  edition: z.enum(['java', 'bedrock']),
                  version: z.string().min(1).max(80),
               })
               .optional(),
         }),
      },
      ({ minecraft, query = '', offset = 0 }) =>
         reply(() => {
            const entries = minecraft
               ? localEffects(targetVersion(minecraft.version, minecraft.edition), query)
               : catalogue(bank).filter(
                    (e) => e.name.toLowerCase().includes(query.toLowerCase()) || e.id === query
                 );
            return { total: entries.length, assets: entries.slice(offset, offset + 50) };
         })
   );
   server.registerTool(
      'import_sound',
      {
         description:
            'Stage a reusable private effect. Supply actual user or externally generated WAV / Vorbis bytes (base64, <=6 MiB, mono/stereo, 8–96 kHz, <=30 s, <=3M samples), a procedural recipe or an indexed local Java reference. No file paths. Audio becomes persistent only when a family using it is published. Session budget 128 assets / 48 MiB. Use discard to release unused private imports.',
         annotations: addition,
         inputSchema: soundImport.partial().extend({ discard: assetId.optional() }),
      },
      async (input) => {
         try {
            const discard = input.discard;
            if (discard && !input.source) {
               if (used(discard))
                  throw new UserError('La muestra aún forma parte de un borrador privado.');
               return reply(() => ({ discarded: bank.delete(discard) }));
            }
            if (!input.name || !input.source || discard)
               throw new UserError('Indica nombre y fuente de audio, o solo discard.');
            const asset = await stageAsset(bank, { name: input.name, source: input.source });
            return reply(() => asset);
         } catch (error) {
            return failure(error);
         }
      }
   );
   server.registerTool(
      'edit_sound',
      {
         description:
            'Declare new sound IDs with plan_model and preview_model first. Privately create or patch sound definitions and links by ID. Use previewId or published replace. Trigger by eventId, stateId, animationId or animationId + markerId. Use offsetMs relative to the marker. Unspecified members and fields are preserved. Review the resulting previewId before publish_model.',
         annotations: addition,
         inputSchema: edit,
      },
      ({ previewId, replace, ...changes }) => {
         try {
            if (!!previewId === !!replace)
               throw new UserError('Elige una vista previa o una revisión publicada.');
            const source = previewId ? find(previewId).draft : prepareModel({}, replace).draft;
            return retain(prepareModel(update(source, changes), source), previewId);
         } catch (error) {
            return failure(error instanceof AppearanceError ? new UserError(error.message) : error);
         }
      }
   );
   server.registerTool(
      'review_sound',
      {
         description:
            'Listen before publishing. Supply assetId alone, or previewId with soundId (optional sample), linkId, eventId, state selection or animationId. For synchronized review use visual:true, optional eventId, transitions and sheet, sequence, seam or transition view. timeMs to endMs supports reverse order. Samples play forward. Up to 30 seconds. Seed defaults to 1. Returns timing, peaks, positions and a playable WAV. textAudio:true provides base64 when audio blocks are unsupported.',
         annotations: query,
         inputSchema: soundOptions.extend({ previewId: z.uuid().optional() }),
      },
      async ({ previewId, ...input }) => {
         try {
            return await reviewSound(
               previewId ? find(previewId).draft : undefined,
               bank,
               input,
               textures
            );
         } catch (error) {
            return failure(error instanceof AppearanceError ? new UserError(error.message) : error);
         }
      }
   );
}
