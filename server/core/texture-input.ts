import { z } from 'zod';

import { texturePatterns, type TextureSize } from '../../shared/texture-patterns.ts';
import type { TextureOptions } from '../game/resources/texture-gen.ts';

export const textureSize = z
   .union([z.literal(8), z.literal(16), z.literal(32), z.literal(64)])
   .optional()
   .describe('Square output size in pixels. Defaults to 16.');

const hexColor = z
   .string()
   .regex(/^#[0-9a-fA-F]{6}$/)
   .describe('Hex color in #RRGGBB format.');

export const textureSpec = z.strictObject({
   pattern: z.enum(texturePatterns).describe('Procedural fill from list_texture_patterns.'),
   baseColor: hexColor.describe('Primary surface color.'),
   accentColor: hexColor.optional().describe('Secondary color for joints, stripes and gradients.'),
   alpha: z.int().min(0).max(255).optional().describe('Texture alpha. Defaults to 255.'),
   noise: z.number().min(0).max(1).optional().describe('Deterministic grain intensity.'),
   seed: z.int().optional().describe('Optional seed for reproducible noise.'),
});

/** Convert validated texture inputs to the integer colors used by the generator.
 * @param spec Texture pattern, hex colors and optional noise settings.
 * @param size Optional square output size.
 * @returns Generator options with packed RGB values.
 */
export function textureOptions(
   spec: z.infer<typeof textureSpec>,
   size?: TextureSize
): TextureOptions {
   return {
      ...spec,
      baseColor: Number.parseInt(spec.baseColor.slice(1), 16),
      accentColor: spec.accentColor ? Number.parseInt(spec.accentColor.slice(1), 16) : undefined,
      size,
   };
}

/** Read the legacy color query and optional size, alpha and seed from a browser request.
 * @param params Untrusted URL query parameters.
 * @returns Validated options with defaults matching the procedural texture tools.
 */
export function textureQuery(params: URLSearchParams): TextureOptions {
   /** Read a numeric query parameter without treating an empty value as zero.
    * @param name Query parameter name.
    * @returns A number for validation, or undefined when absent.
    */
   function number(name: string) {
      const value = params.get(name);
      if (value === null) return;
      return value.trim() ? Number(value) : NaN;
   }

   const base = params.get('base') ?? '898984';
   const accent = params.get('accent');
   return textureOptions(
      textureSpec.parse({
         pattern: params.get('pattern') ?? 'solid',
         baseColor: '#' + base.replace(/^#/, ''),
         accentColor: accent === null ? undefined : '#' + accent.replace(/^#/, ''),
         alpha: number('alpha'),
         noise: number('noise'),
         seed: number('seed'),
      }),
      textureSize.parse(number('size'))
   );
}
