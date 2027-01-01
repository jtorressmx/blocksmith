import { z } from 'zod';

import { sides } from '../../../shared/faces.ts';
import { json, record } from '../resources/json.ts';
import type { Resources } from '../resources/resources.ts';

export { sides } from '../../../shared/faces.ts';
const side = z.enum(sides);
const point = z.tuple([z.number(), z.number(), z.number()]);
const surface = z.object({
   texture: z.string(),
   uv: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
   rotation: z.number().multipleOf(90).optional(),
   tintindex: z.number().optional(),
   cullface: side.optional().catch(undefined),
});
const element = z.object({
   from: point,
   to: point,
   shade: z.boolean().optional(),
   light_emission: z.int().min(0).max(15).optional(),
   rotation: z
      .object({
         angle: z.number().min(-90).max(90),
         axis: z.enum(['x', 'y', 'z']),
         origin: point,
         rescale: z.boolean().optional(),
      })
      .optional(),
   faces: z.partialRecord(side, surface),
});

export type Side = z.infer<typeof side>;
export type Surface = z.infer<typeof surface>;
export type Element = z.infer<typeof element>;
export type Shape = {
   elements: Element[];
   textures: Record<string, unknown>;
   ambientOcclusion?: boolean;
};
const cache = new WeakMap<Resources, Map<string, Shape>>();

/**
 * Resolve a vanilla model hierarchy, preserving child overrides and inherited geometry.
 * @param assets Currently loaded client.
 * @param name Namespaceless model path, relative to models.
 * @param depth Number of links followed, bounded to prevent recursive parent cycles.
 * @returns Flattened shape with validated elements and inherited ambient occlusion.
 */
export function shape(assets: Resources, name: string, depth = 0): Shape {
   const shapes = cache.get(assets) ?? new Map<string, Shape>();
   const known = shapes.get(name);
   if (known) return known;
   if (depth > 24) return { elements: [], textures: {} };
   cache.set(assets, shapes);
   const data = json(assets.files.get('assets/minecraft/models/' + name + '.json'));
   const base =
      typeof data.parent === 'string'
         ? shape(assets, data.parent.replace(/^minecraft:/, ''), depth + 1)
         : undefined;
   const elements = Array.isArray(data.elements) ? [] : (base?.elements ?? []);
   if (Array.isArray(data.elements)) {
      for (const part of data.elements) {
         const parsed = element.safeParse(part);
         if (parsed.success) elements.push(parsed.data);
      }
   }
   const textures = { ...base?.textures, ...(record(data.textures) ? data.textures : {}) };
   const ambientOcclusion =
      typeof data.ambientocclusion === 'boolean' ? data.ambientocclusion : base?.ambientOcclusion;
   const result = { elements, textures, ambientOcclusion };
   shapes.set(name, result);
   return result;
}
