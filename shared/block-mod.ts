import { z } from 'zod';

import type { ModelFamily, StaticDesign } from './model-family.ts';
import type { Edition } from './versions.ts';

export type ModTarget = {
   id: string;
   edition: Edition;
   version: string;
   rulesVersion: number;
   kinds: ('block' | 'entity')[];
   java?: number;
   loader?: string;
   fabricApi?: string;
};

const identifier = z
   .string()
   .regex(/^[a-z][a-z0-9_]{0,47}$/)
   .refine((id) => !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(id));

export const blockSpec = z.strictObject({
   namespace: identifier
      .min(2)
      .refine(
         (id) =>
            ![
               'minecraft',
               'java',
               'fabric',
               'fabricloader',
               'fabric_api',
               'brigadier',
               'realms',
            ].includes(id)
      )
      .describe('Unique mod ID per element. Keep it stable across updates.'),
   path: identifier.describe('Local registry ID.'),
   name: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[^§\p{Cc}\p{Zl}\p{Zp}]+$/u),
   sound: z
      .enum(['moss', 'grass', 'stone', 'wood'])
      .describe('Native material for footsteps and interactions.'),
   hardness: z
      .number()
      .min(0.1)
      .max(50)
      .describe('Java block hardness or Bedrock mining time in seconds.'),
   light: z.int().min(0).max(15).describe('Emitted light level.'),
});

export type BlockSpec = z.infer<typeof blockSpec>;
export type BlockRequest = {
   id: string;
   revision: number;
   target: string;
   spec: BlockSpec;
   variantId?: string;
   stateId?: string;
};

/** Produce commands for one installation using the correct function separator.
 * @param spec Registered block identity and behavior.
 * @param edition Selected game edition.
 * @returns Player commands to obtain the item and build a test strip.
 */
export function blockCommands(spec: BlockSpec, edition: Edition) {
   return {
      give: '/give @s ' + spec.namespace + ':' + spec.path,
      test: '/function ' + spec.namespace + (edition === 'java' ? ':test' : '/test'),
   };
}

/** Suggest editable identifiers and soft ground settings for a published model.
 * @param name Display name from the gallery.
 * @returns Block settings with a portable ASCII identifier.
 */
export function defaultBlock(name: string): BlockSpec {
   const stem = name
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
   const slug = (/^[a-z]/.test(stem) ? stem : 'block_' + stem).slice(0, 45).replace(/_+$/, '');
   const path = identifier.safeParse(slug).success ? slug : 'block_' + slug;
   return { namespace: 'bs_' + path, path, name, sound: 'moss', hardness: 0.6, light: 0 };
}

/** Check that visible geometry matches an opaque, collidable unit block.
 * @param model Gallery publication or viewer snapshot.
 * @param design Effective design after selecting a variant and state.
 * @returns The first actionable mismatch or undefined for supported geometry.
 */
export function blockProblem(
   model: Pick<ModelFamily, 'style' | 'purpose' | 'pixelsPerBlock'>,
   design: ModelFamily['design'] | StaticDesign
): string | undefined {
   if (model.style !== 'minecraft' || model.purpose?.category !== 'block')
      return 'Elige un modelo de Minecraft de la categoría bloque.';
   if ((model.pixelsPerBlock ?? 16) !== 16 || design.size.some((n) => n !== 16))
      return 'Usa un diseño de 16 × 16 × 16 píxeles a escala de un bloque.';
   const boxes = 'cuboids' in design ? design.cuboids : undefined;
   if (
      boxes?.length !== 1 ||
      boxes[0].at.some((n) => n !== 0) ||
      boxes[0].size.some((n) => n !== 16)
   )
      return 'La apariencia debe ser un único cubo sólido que llene todo el bloque.';
}

/** Name an installable package using only validated portable identifiers.
 * @param spec Block registration settings.
 * @param target Selected game edition and release.
 * @param revision Published family revision.
 * @returns File name with the edition-specific extension.
 */
export function blockFilename(
   spec: Pick<BlockSpec, 'namespace'>,
   target: ModTarget,
   revision: number
): string {
   return (
      spec.namespace +
      '-' +
      target.version +
      '-r' +
      revision +
      (target.edition === 'java' ? '.jar' : '.mcaddon')
   );
}
