import { z } from 'zod';

export const libraryId = z
   .string()
   .trim()
   .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/);
const fields = {
   name: z.string().trim().min(1).max(80),
   modelIds: z.array(z.uuid()).max(10000),
};
const target = { id: libraryId, revision: z.int().positive() };
export const modelLibrary = z.strictObject({ ...target, ...fields });
export const libraryChange = z.discriminatedUnion('action', [
   z.strictObject({ action: z.literal('create'), id: libraryId.optional(), ...fields }),
   modelLibrary.extend({ action: z.literal('update') }),
   z.strictObject({ action: z.literal('remove'), ...target }),
]);

export type LibraryChange = z.infer<typeof libraryChange>;
export type ModelLibrary = z.infer<typeof modelLibrary>;

const modelTarget = { id: z.uuid(), revision: z.int().positive() };
export const modelCardChange = z.discriminatedUnion('action', [
   z.strictObject({ action: z.literal('remove'), ...modelTarget }),
   z.strictObject({
      action: z.literal('move'),
      ...modelTarget,
      from: z.array(libraryId),
      to: libraryId.nullable(),
   }),
]);
export type ModelCardChange = z.infer<typeof modelCardChange>;
