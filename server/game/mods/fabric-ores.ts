import { z } from 'zod';

import { blockSpec } from '../../../shared/block-mod.ts';
import { UserError } from '../../core/limits.ts';
import { json } from './pack.ts';

const height = z.int().min(-64).max(319);
export const oreSpec = z.strictObject({
   block: blockSpec.shape.path.describe(
      'Path of a cube in this package. One vein definition per block.'
   ),
   replace: z.enum(['stone', 'deepslate', 'both']),
   size: z.int().min(1).max(64).describe('Native ore feature size, not a guaranteed yield.'),
   attempts: z.int().min(1).max(64).describe('Placement attempts per new Overworld chunk.'),
   minY: height,
   maxY: height,
});
export type Ore = z.infer<typeof oreSpec>;

/** Encode native Overworld ore generation for a selected block.
 * @param namespace Validated project namespace.
 * @param ores Checked ore parameters, one per selected cube.
 * @returns Configured and placed feature resource files.
 */
export function oreFiles(namespace: string, ores: Ore[]) {
   const files: Record<string, Uint8Array> = {};
   const root = 'data/' + namespace + '/worldgen/';
   for (const { block, replace, size, attempts, minY, maxY } of ores) {
      if (minY > maxY)
         throw new UserError('La altura mínima de una veta no puede superar la máxima.');
      const id = namespace + ':' + block;
      const targets = (replace === 'both' ? ['stone', 'deepslate'] : [replace]).map((rock) => ({
         state: { Name: id },
         target: {
            predicate_type: 'minecraft:tag_match',
            tag: 'minecraft:' + rock + '_ore_replaceables',
         },
      }));
      files[root + 'configured_feature/' + block + '.json'] = json({
         type: 'minecraft:ore',
         config: { size, targets, discard_chance_on_air_exposure: 0 },
      });
      files[root + 'placed_feature/' + block + '.json'] = json({
         feature: id,
         placement: [
            { type: 'minecraft:count', count: attempts },
            { type: 'minecraft:in_square' },
            {
               type: 'minecraft:height_range',
               height: {
                  type: 'minecraft:uniform',
                  min_inclusive: { absolute: minY },
                  max_inclusive: { absolute: maxY },
               },
            },
            { type: 'minecraft:biome' },
         ],
      });
   }
   return files;
}
