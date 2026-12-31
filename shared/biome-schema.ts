import { z } from 'zod';

import { biomeTypes, mapLimit, mapRadius } from './biome.ts';

const coord = z.int().min(-mapLimit).max(mapLimit);
const xz = z.tuple([coord, coord]);
const biome = z.enum(biomeTypes);
const outline = z.array(xz).min(3).max(96);
const elevation = z.int().min(-56).max(240);
const surface = z.enum([
   'grass_block',
   'dirt',
   'coarse_dirt',
   'podzol',
   'moss_block',
   'mycelium',
   'mud',
   'sand',
   'sandstone',
   'red_sand',
   'terracotta',
   'gravel',
   'stone',
   'deepslate',
   'snow_block',
   'packed_ice',
   'blue_ice',
]);
export type Surface = z.infer<typeof surface>;

export const biomeSource = z
   .strictObject({
      biomeMap: z.strictObject({
         biome,
         outline,
         columns: z
            .int()
            .positive()
            .max((mapLimit * 2) ** 2),
         spawnY: z.int().min(-55).max(241),
      }),
      x: z.int(),
      z: z.int(),
      radius: z.int().min(1).max(mapRadius),
      target: xz,
   })
   .refine(({ x, z, radius, biomeMap, target }) => {
      const half = radius * 16;
      return (
         x === -half &&
         z === -half &&
         biomeMap.outline.every(([a, b]) => Math.abs(a) < half && Math.abs(b) < half) &&
         target.every((n) => Math.abs(n) < half)
      );
   });

export const biomeDesign = z.strictObject({
   biome: biome.describe(
      'Native climate for the whole map. Add its landmarks and vegetation with edit_blocks.'
   ),
   outline: outline.describe(
      'Simple polygon of XZ grid corners in [-127,127], closed automatically. A block belongs by its center. Leave no crossings or disconnected slivers.'
   ),
   spawn: xz.describe('Interior [x,z] block. Keep this column dry and open to the sky.'),
   height: elevation.default(64).describe('Initial ground Y.'),
   surface: surface.optional().describe('Initial top block. Omit for the biome default.'),
   waterY: elevation
      .optional()
      .describe('Flood lower ground up to this elevation. Maximum water depth 16.'),
   strokes: z
      .array(
         z.strictObject({
            path: z
               .array(xz)
               .min(1)
               .max(32)
               .describe('One XZ block center or an ordered polyline of centers.'),
            radius: z
               .int()
               .min(0)
               .max(128)
               .describe('Distance in blocks receiving full height and surface.'),
            height: elevation.optional().describe('Absolute ground Y inside the stroke.'),
            fade: z
               .int()
               .min(0)
               .max(128)
               .default(0)
               .describe('Additional distance for a smooth transition to the previous height.'),
            surface: surface.optional().describe('Replace the top material inside the radius.'),
         })
      )
      .max(128)
      .default([])
      .describe(
         'Ordered hills, basins, paths and building terraces. Up to 512 path points in total.'
      ),
});
export type BiomeInput = z.input<typeof biomeDesign>;
export type Design = z.output<typeof biomeDesign>;
