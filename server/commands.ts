import { z } from 'zod';

import { manualProjectCreation } from '../shared/api.ts';
import { setBlockLanguage } from './core/database.ts';
import { create, duplicate, remove, rename, undo, UserError } from './core/index.ts';
import { placeId } from './core/map-schema.ts';
import { editMap } from './core/maps.ts';
import { plan } from './design/index.ts';
import { setGamePath } from './game/index.ts';

export const locale = z
   .string()
   .max(32)
   .regex(/^[a-z0-9_]+$/);
const id = z.uuid(),
   name = z.string().min(1).max(80);
const schema = z.discriminatedUnion('action', [
   z.object({
      action: z.literal('create'),
      name,
      version: z.string(),
      template: z.string().optional(),
   }),
   z.object({ action: z.literal('rename'), id, name }),
   z.object({ action: z.literal('duplicate'), id }),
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

/** Apply a validated local command subject to the application's creation and map permissions.
 * @param data Decoded command request.
 * @returns A project summary or no data for deletion and preferences.
 */
export function command(data: unknown) {
   const op = schema.parse(data);
   switch (op.action) {
      case 'create':
         if (!manualProjectCreation.enabled)
            throw new UserError(manualProjectCreation.disabledMessage);
         return create(op.name, op.version, plan(op.template));
      case 'rename':
         return rename(op.id, op.name);
      case 'duplicate':
         return duplicate(op.id);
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
