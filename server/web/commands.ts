import { z } from 'zod';

import { manualProjectCreation } from '../../shared/api.ts';
import { biomeDesign } from '../../shared/biome-schema.ts';
import { currentSpace, setBlockLanguage } from '../core/projects/database.ts';
import { create, duplicate, remove, rename, undo, UserError } from '../core/index.ts';
import { loadSavedChunks } from '../core/projects/library.ts';
import { placeId } from '../core/editing/map-schema.ts';
import { editMap } from '../core/editing/maps.ts';
import { plan } from '../design/index.ts';
import { setGamePath } from '../game/index.ts';
import { biomeTerrain, landscape } from '../world/biome.ts';
import { generate } from '../world/generate.ts';
import { worldInput } from '../world/storage.ts';

export const locale = z
   .string()
   .max(32)
   .regex(/^[a-z0-9_]+$/);
const id = z.uuid(),
   name = z.string().min(1).max(80);
const schema = z.discriminatedUnion('action', [
   z.strictObject({
      action: z.literal('create-biome'),
      name,
      version: z.string().min(1).max(80),
      design: biomeDesign,
   }),
   z.object({
      action: z.literal('create'),
      name,
      version: z.string(),
      template: z.string().optional(),
      world: worldInput.optional(),
   }),
   z.object({ action: z.literal('rename'), id, name }),
   z.object({ action: z.literal('duplicate'), id }),
   z.object({ action: z.literal('load-saved-chunks'), id, revision: z.int().positive() }),
   z.object({ action: z.literal('remove'), id }),
   z.object({ action: z.literal('undo'), id, revision: z.int().positive() }),
   z.object({
      action: z.literal('import-map'),
      name,
      version: z.string(),
      file: z.nonoptional(z.unknown()),
   }),
   z.object({ action: z.literal('map'), id, revision: z.int().positive(), file: z.unknown() }),
   z.object({
      action: z.literal('remove-place'),
      id,
      revision: z.int().positive(),
      place: placeId,
   }),
   z.object({ action: z.literal('settings'), path: z.string().max(4096) }),
   z.object({ action: z.literal('language'), locale }),
]);

/** Apply a validated command for a world, biome map, model or application setting.
 * @param data Decoded command request.
 * @param signal Cancels a pending local world generation.
 * @returns A promise of a project summary or no data for deletion and preferences.
 */
export async function command(data: unknown, signal?: AbortSignal) {
   const op = schema.parse(data);
   switch (op.action) {
      case 'create-biome': {
         const terrain = biomeTerrain(landscape(op.version, op.design));
         signal?.throwIfAborted();
         return create(op.name, op.version, undefined, 'app', terrain);
      }
      case 'create':
         if (!op.world && !currentSpace() && !manualProjectCreation.enabled)
            throw new UserError(manualProjectCreation.disabledMessage);
         if (op.world && op.template)
            throw new UserError('Crea el terreno sin plantilla para conservar el relieve.');
         return create(
            op.name,
            op.version,
            plan(op.template),
            'app',
            op.world && (await generate(op.version, op.world, signal))
         );
      case 'rename':
         return rename(op.id, op.name);
      case 'duplicate':
         return duplicate(op.id);
      case 'load-saved-chunks':
         return loadSavedChunks(op.id, op.revision, signal);
      case 'remove':
         return remove(op.id);
      case 'undo':
         return undo(op.id, op.revision);
      case 'import-map':
         return create(op.name, op.version, { palette: [], blocks: [], map: op.file });
      case 'map':
         return editMap(op.id, op.revision, { file: op.file, replaceExisting: true, author: 'app' })
            .project;
      case 'remove-place':
         return editMap(op.id, op.revision, { remove: op.place }).project;
      case 'settings':
         return setGamePath(op.path);
      case 'language':
         return setBlockLanguage(op.locale);
   }
}
