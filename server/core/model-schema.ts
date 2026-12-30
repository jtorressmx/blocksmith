import { z } from 'zod';

import { type VoxelDesign, VoxelError, voxelFrame } from '../../shared/voxels.ts';
import { UserError } from './limits.ts';
import { name } from './protocol.ts';

const coordinate = z.int().min(0).max(127);
const length = z.int().min(1).max(128);
const at = z.tuple([coordinate, coordinate, coordinate]).describe('Minimum corner [x,y,z].');
export const modelSize = z.tuple([length, length, length]);
export const modelStage = z.enum(['sketch', 'final']);
export const modelId = z.uuid().describe('Model UUID from list_models or publish_model.');
export const modelRevision = z
   .int()
   .positive()
   .describe('Current model revision from inspect_model.');
const box = z.strictObject({
   at,
   color: z
      .string()
      .regex(/^[a-zA-Z0-9-]$/)
      .describe('Palette key, or - to erase.'),
   size: modelSize.optional().describe('Filled XYZ dimensions. Omit for a single voxel.'),
});
const stamp = z.strictObject({
   at,
   rows: z
      .array(z.string().regex(/^[a-zA-Z0-9.-]{1,128}$/))
      .min(1)
      .max(128)
      .describe('Equal-width rows. Use palette keys, . to skip, - to erase.'),
   plane: z
      .enum(['xy', 'xz', 'zy'])
      .optional()
      .describe(
         'Columns go right along X or Z. Rows run top to bottom (-Y) or back to front (+Z) for xz. Default xy.'
      ),
   depth: length.optional().describe('Extrude along the remaining positive axis. Default 1.'),
});
export const modelDesign = z.strictObject({
   size: modelSize.describe('Canvas [width,height,depth], at most 262144 cells. +Y up, +Z front.'),
   palette: z
      .record(z.string().regex(/^[a-zA-Z0-9]$/), z.string().regex(/^#[0-9a-fA-F]{6}$/))
      .describe('One letter or digit per opaque sRGB color, e.g. {"A":"#FFAA32"}.'),
   steps: z
      .array(
         z.strictObject({
            label: name.describe('Public step title in the player’s language.'),
            paint: z
               .array(z.union([box, stamp]))
               .min(1)
               .max(2048),
         })
      )
      .min(1)
      .max(128)
      .describe('Cumulative, ordered steps. Every step must leave a visible model.'),
});

/** Check the replay budget and every frame before rendering or persistence.
 * @param design Parsed voxel design with bounded integers and palette symbols.
 * @returns The final frame or a public model validation error.
 */
export function checkDesign(design: VoxelDesign) {
   if (Buffer.byteLength(JSON.stringify(design)) > 512 * 1024)
      throw new UserError('La definición del modelo supera los 512 KiB.');
   try {
      return voxelFrame(design);
   } catch (error) {
      if (error instanceof VoxelError) throw new UserError(error.message);
      throw error;
   }
}
