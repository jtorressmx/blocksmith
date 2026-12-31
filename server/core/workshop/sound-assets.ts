import { createHash } from 'node:crypto';

import { z } from 'zod';

import type {
   IndependentSound,
   MinecraftResource,
   ModelFamily,
} from '../../../shared/model-family.ts';
import { assetId, soundSource } from '../../../shared/sound-schema.ts';
import { localEffect } from '../../game/resources/sound.ts';
import { database } from '../projects/database.ts';
import { UserError } from '../limits.ts';
import { decode, readWav, recipe, synth, wav } from './sound-codec.ts';

const source = z.union([
   z.strictObject({
      type: z.enum(['user', 'generated']),
      base64: z
         .string()
         .min(4)
         .max(8388608)
         .describe('Complete WAV or Ogg Vorbis as raw base64. No URLs or paths.'),
   }),
   z.strictObject({ type: z.literal('procedural'), recipe }),
   z.strictObject({ type: z.literal('minecraft'), local: soundSource }),
]);
export const soundImport = z.strictObject({ name: z.string().trim().min(1).max(80), source });
const info = z.strictObject({
   id: assetId,
   name: z.string(),
   source: z.enum(['user', 'generated', 'procedural', 'minecraft']),
   local: soundSource.optional(),
   recipe: recipe.optional(),
   rate: z.int(),
   channels: z.int(),
   frames: z.int(),
   durationMs: z.number(),
   bytes: z.int(),
});
type Info = z.infer<typeof info>;
type Asset = { info: Info; pcm: Buffer | null; file?: string };
export type SoundBank = Map<string, Asset>;
export const projectSound = z.strictObject({
   info,
   file: z
      .string()
      .regex(/^minecraft\/sounds\/[a-z0-9_/-]+\.ogg$/)
      .optional(),
});
type ProjectSound = z.infer<typeof projectSound>;

/** Identify canonical PCM or an exact game reference bound to its original bytes.
 * @param bytes PCM file or local Ogg object.
 * @param local Optional local installation identity.
 * @returns Stable content key.
 */
function digest(bytes: Buffer, local?: Info['local']) {
   return createHash('sha256')
      .update(local ? JSON.stringify(local) : '')
      .update(bytes)
      .digest('hex');
}

/** Read metadata for published assets without extracting binary data.
 * @param bank Private assets of this MCP session.
 * @returns Unique available assets, including unpublished imports in this session.
 */
export function catalogue(bank: SoundBank) {
   const entries = new Map([...bank].map(([id, a]) => [id, a.info]));
   for (const row of database.prepare('SELECT info FROM sound_assets ORDER BY rowid DESC').all()) {
      const asset = info.parse(JSON.parse(String(row.info)));
      entries.set(asset.id, asset);
   }
   return [...entries.values()];
}

/** Validate, identify and stage an asset locally to this session.
 * @param bank Private session storage.
 * @param input Validated import.
 * @param input.name Label for discovery.
 * @param input.source Bytes, synthesis recipe or indexed Minecraft event.
 * @returns Stable metadata without binary data.
 */
export async function stageAsset(bank: SoundBank, input: z.infer<typeof soundImport>) {
   const { name, source } = input;
   const local = source.type === 'minecraft' ? source.local : undefined;
   const indexed = local ? await localEffect(local.version, local.event, local.variant) : undefined;
   const bytes =
      indexed?.bytes ?? ('base64' in source ? Buffer.from(source.base64, 'base64') : undefined);
   if ('base64' in source && bytes?.toString('base64') !== source.base64)
      throw new UserError('Envía audio en base64 válido.');
   const signal =
      source.type === 'procedural' ? synth(source.recipe) : await decode(bytes ?? Buffer.alloc(0));
   const canonical = wav(signal);
   const id = digest(local && bytes ? bytes : canonical, local);
   const frames = signal.channels[0].length;
   const metadata: Info = {
      id,
      name,
      source: source.type,
      local,
      recipe: source.type === 'procedural' ? source.recipe : undefined,
      rate: signal.rate,
      channels: signal.channels.length,
      frames,
      durationMs: (frames * 1000) / signal.rate,
      bytes: canonical.length,
   };
   if (
      !bank.has(id) &&
      (bank.size >= 128 ||
         [...bank.values()].reduce((n, a) => n + (a.pcm?.length ?? 0), canonical.length) >
            48 * 1024 * 1024)
   )
      throw new UserError(
         'La sesión alcanzó su límite de muestras. Publica o descarta los recursos privados.'
      );
   bank.set(id, { info: metadata, pcm: local ? null : canonical, file: indexed?.file });
   return metadata;
}

/** Look up a sample by content ID only. Detect corruption before exposing bytes.
 * @param id Stable resource identifier.
 * @param bank Session overlay, empty for HTTP.
 * @returns Asset and source metadata.
 */
function lookup(id: string, bank: SoundBank): Asset {
   const staged = bank.get(id);
   if (staged) return staged;
   const row = database
      .prepare('SELECT info,pcm,file FROM sound_assets LEFT JOIN sound_files USING(id) WHERE id=?')
      .get(id);
   if (row) {
      const metadata = info.parse(JSON.parse(String(row.info)));
      const pcm = row.pcm instanceof Uint8Array ? Buffer.from(row.pcm) : null;
      if (metadata.id === id && (metadata.local || (pcm && digest(pcm) === id)))
         return { info: metadata, pcm, file: typeof row.file === 'string' ? row.file : undefined };
   }
   throw new UserError('Muestra ausente o dañada. Vuelve a importar el recurso ' + id + '.');
}

/** Obtain a canonical WAV without retaining or redistributing installation files.
 * @param id Resource identifier.
 * @param bank Optional private overlay.
 * @returns Decodable PCM bytes.
 */
export async function assetWave(id: string, bank: SoundBank = new Map()) {
   const asset = lookup(id, bank);
   if (asset.pcm) return asset.pcm;
   const local = asset.info.local;
   if (!local) throw new UserError('Falta la fuente del audio.');
   const { bytes: data } = await localEffect(local.version, local.event, local.variant);
   if (digest(data, local) !== id)
      throw new UserError('El recurso local ha cambiado desde la revisión.');
   return wav(await decode(data));
}

/** Identify the samples actually used by a family, including simultaneous layers.
 * @param family Current model revision or private draft.
 * @returns Distinct asset IDs in order of first use.
 */
function sampleIds(family: ModelFamily) {
   return new Set(
      family.sounds?.flatMap((s) => [...s.samples, ...(s.layers ?? [])].map((v) => v.assetId))
   );
}

/** Resolve only metadata so old models remain inspectable without installed game files.
 * @param family Current model references.
 * @param bank Optional private imports that have not yet been published.
 * @returns Game references and independent sound labels keyed by asset ID, without audio.
 */
export function soundSources(family: ModelFamily, bank?: SoundBank) {
   const ids = sampleIds(family);
   const resources: Record<string, MinecraftResource> = {};
   const independent: Record<string, IndependentSound> = {};
   /** Keep installation requirements separate from independently supplied clips.
    * @param metadata Sample origin recorded at import.
    * @param file Logical asset path when available.
    * @returns Nothing.
    */
   function add(metadata: Info, file?: string) {
      if (metadata.local) resources[metadata.id] = { kind: 'sound', ...metadata.local, file };
      else if (metadata.source !== 'minecraft')
         independent[metadata.id] = { source: metadata.source, name: metadata.name };
   }
   const missing: string[] = [];
   for (const id of ids) {
      const staged = bank?.get(id);
      if (!staged) missing.push(id);
      else add(staged.info, staged.file);
   }
   if (missing.length) {
      const rows = database
         .prepare(
            `SELECT id,info,file FROM sound_assets LEFT JOIN sound_files USING(id)
             WHERE id IN (SELECT value FROM json_each(?))`
         )
         .all(JSON.stringify(missing));
      for (const row of rows) {
         const metadata = info.parse(JSON.parse(String(row.info)));
         if (metadata.id === row.id)
            add(metadata, typeof row.file === 'string' ? row.file : undefined);
      }
   }
   return {
      resources,
      independentSounds: Object.keys(independent).length ? independent : undefined,
   };
}

/** Enforce existence and the family-wide decoded sample budget without touching stored drafts.
 * @param family Edited sound definitions.
 * @param bank Session overlay.
 * @returns Distinct references for publication.
 */
export function referencedAssets(family: ModelFamily, bank: SoundBank) {
   const ids = sampleIds(family);
   let total = 0;
   for (const id of ids) {
      const asset = lookup(id, bank);
      const local = asset.info.local,
         target = family.purpose?.target;
      if (
         local &&
         target &&
         ((target.edition && target.edition !== local.edition) ||
            (target.version && target.version !== local.version))
      )
         throw new UserError(
            'El efecto local «' +
               asset.info.name +
               '» no corresponde a la edición y versión objetivo.'
         );
      total += asset.info.bytes;
      if (total > 24 * 1024 * 1024 || ids.size > 96)
         throw new UserError('La familia supera 96 muestras o 24 MiB de audio PCM.');
   }
   return ids;
}

/** Collect the exact published audio entries, including game references without installation bytes.
 * @param family Published model whose samples and simultaneous layers are being exported.
 * @returns Metadata and stored PCM for each referenced sound.
 */
export function projectSounds(family: ModelFamily) {
   const bank: SoundBank = new Map();
   return Array.from(referencedAssets(family, bank), (id) => lookup(id, bank));
}

/** Verify all archived sound entries before recording them inside the publication transaction.
 * @param family Imported model with validated audio definitions.
 * @param sounds Resource metadata from the project manifest.
 * @param take Read and consume the WAV file for the requested asset ID.
 * @returns Nothing.
 */
export function restoreSounds(
   family: ModelFamily,
   sounds: ProjectSound[],
   take: (id: string) => Buffer
): void {
   const ids = sampleIds(family);
   const bank: SoundBank = new Map();
   for (const { info: metadata, file } of sounds) {
      const { id, name, source, local, recipe, rate, channels, frames, bytes, durationMs } =
         metadata;
      if (
         !ids.delete(id) ||
         name.length < 1 ||
         name.length > 80 ||
         (source === 'minecraft') !== Boolean(local) ||
         (source === 'procedural') !== Boolean(recipe) ||
         (file && !local) ||
         rate < 8000 ||
         rate > 96000 ||
         (channels !== 1 && channels !== 2) ||
         frames < 1 ||
         frames > rate * 30 ||
         channels * frames > 3000000 ||
         bytes !== 44 + channels * frames * 2 ||
         durationMs !== (frames * 1000) / rate
      )
         throw new UserError('Los metadatos de audio del proyecto son incoherentes.');
      const pcm = local ? null : take(id);
      if (local) {
         const row = database.prepare('SELECT info FROM sound_assets WHERE id=?').get(id);
         if (
            row &&
            JSON.stringify(info.parse(JSON.parse(String(row.info))).local) !== JSON.stringify(local)
         )
            throw new UserError(
               'Una referencia de audio del proyecto entra en conflicto con la galería.'
            );
      } else if (pcm) {
         if (pcm.length !== bytes || digest(pcm) !== id)
            throw new UserError('El WAV del proyecto no coincide con su identificador.');
         const signal = readWav(pcm);
         if (
            signal.rate !== rate ||
            signal.channels.length !== channels ||
            signal.channels[0].length !== frames ||
            !wav(signal).equals(pcm)
         )
            throw new UserError('El WAV del proyecto no coincide con sus metadatos.');
      }
      bank.set(id, { info: metadata, pcm, file });
   }
   if (ids.size) throw new UserError('Faltan muestras de audio en el proyecto.');
   storeAssets(family, bank);
}

/** Commit only referenced imports inside the family revision transaction.
 * @param family Validated family.
 * @param bank Session-local imports.
 * @returns Nothing. Previously shared catalog entries survive removal of links.
 */
export function storeAssets(family: ModelFamily, bank: SoundBank) {
   const insert = database.prepare(
      `INSERT INTO sound_assets(id,info,pcm) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET
         pcm=excluded.pcm,
         info=CASE WHEN json_extract(sound_assets.info,'$.local') IS json_extract(excluded.info,'$.local')
            THEN sound_assets.info ELSE excluded.info END`
   );
   for (const id of referencedAssets(family, bank)) {
      const asset = bank.get(id);
      if (!asset) continue;
      insert.run(id, JSON.stringify(asset.info), asset.pcm);
      if (asset.file)
         database
            .prepare('INSERT OR IGNORE INTO sound_files(id,file) VALUES (?,?)')
            .run(id, asset.file);
   }
}
