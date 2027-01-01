import { z } from 'zod';

import type { Behavior } from './behavior.ts';
import type { Cuboid } from './cuboids.ts';
import type { ModelFamily, StaticDesign } from './model-family.ts';
import type { Edition } from './versions.ts';

export const reservedNamespaces = [
   'minecraft',
   'java',
   'fabric',
   'fabricloader',
   'fabric_api',
   'brigadier',
   'realms',
];

const identifier = z
   .string()
   .regex(/^[a-z][a-z0-9_]{0,47}$/)
   .refine((id) => !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(id));

export const blockSpec = z.strictObject({
   namespace: identifier
      .min(2)
      .refine((id) => !reservedNamespaces.includes(id))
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
      return 'Las reglas v1 requieren 16 × 16 × 16 píxeles. Para otras alturas en Fabric 1.21.1 usa v4.';
   const boxes = 'cuboids' in design ? design.cuboids : undefined;
   if (
      boxes?.length !== 1 ||
      boxes[0].at.some((n) => n !== 0) ||
      boxes[0].size.some((n) => n !== 16)
   )
      return 'Las reglas v1 requieren un cubo macizo. Para varios prismas en Fabric 1.21.1 usa v4.';
}

/** Select the same native assembly, interaction and test mode for the exporter and workshop.
 * @param model Minecraft block family.
 * @param design Selected geometry.
 * @param program Optional saved or one-off object rules.
 * @returns Whether selection requires the column path instead of full-cube textures.
 */
export function usesColumn(
   model: Pick<ModelFamily, 'style' | 'purpose' | 'pixelsPerBlock'>,
   design: ModelFamily['design'] | StaticDesign,
   program?: Behavior
) {
   return !!blockProblem(model, design) || !!program?.objects.some((o) => o.target.kind === 'part');
}

/** Determine occupied block height at native pixel scale without adding empty top cells.
 * @param boxes Painted prisms in base-relative coordinates.
 * @returns Number of vertical cells including the base.
 */
export function blockLevels(boxes: Cuboid[]) {
   return Math.ceil(Math.max(...boxes.map(({ at, size }) => at[1] + size[1])) / 16);
}

/** Check a column assembled from one or more independently selectable cell shapes.
 * @param model Publication or workshop snapshot.
 * @param design Effective appearance, including any variant substitution.
 * @returns An actionable adapter limitation, or undefined for an exportable column.
 */
export function columnProblem(
   model: Pick<ModelFamily, 'style' | 'purpose' | 'pixelsPerBlock'>,
   design: ModelFamily['design'] | StaticDesign
): string | undefined {
   if (
      model.style !== 'minecraft' ||
      model.purpose?.category !== 'block' ||
      (model.pixelsPerBlock ?? 16) !== 16
   )
      return 'Elige un bloque de Minecraft a 16 píxeles por bloque.';
   if (design.size[0] > 16 || design.size[2] > 16)
      return 'Fabric 1.21.1 v4 admite una columna de hasta 16 × 128 × 16 píxeles. Falta soporte para varias posiciones horizontales.';
   if (!('cuboids' in design) || !design.cuboids?.length) return 'Define la geometría con prismas.';
   for (let level = 0; level < blockLevels(design.cuboids); level++) {
      if (
         !design.cuboids.some(
            ({ at, size }) => at[1] < (level + 1) * 16 && at[1] + size[1] > level * 16
         )
      )
         return 'Falta geometría seleccionable en el nivel ' + (level + 1) + ' de la columna.';
   }
}
