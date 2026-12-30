import { PNG } from 'pngjs';
import { Box3 } from 'three';

import type { voxelFrame } from '../../shared/voxels.ts';
import { frameThumbnail } from '../../src/scene/framing.ts';
import { rasterize } from '../../src/scene/raster.ts';
import { voxelMesh, whitePixel } from '../../src/scene/voxelMesh.ts';
import { UserError } from './limits.ts';

/** Render the same colored mesh for private MCP review and its published gallery cover.
 * @param frame Last visible step of a checked model.
 * @returns Transparent PNG with a fitted three-quarter view.
 */
export function modelPreview(frame: ReturnType<typeof voxelFrame>): Buffer {
   const mesh = voxelMesh(frame);
   try {
      const width = 560,
         height = 400;
      const bounds = new Box3().setFromArray(mesh.positions);
      const camera = frameThumbnail([mesh.positions], bounds, width / height);
      const data = new Uint8ClampedArray(width * height * 4);
      if (!rasterize([mesh], camera, whitePixel, { width, height, data }, undefined, 32_000_000))
         throw new UserError('Reduce la complejidad del modelo para generar su vista previa.');
      const png = new PNG({ width, height });
      png.data = Buffer.from(data.buffer);
      return PNG.sync.write(png);
   } finally {
      mesh.geometry.dispose();
   }
}
