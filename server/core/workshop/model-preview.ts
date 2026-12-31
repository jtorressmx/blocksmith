import { PNG } from 'pngjs';
import { Box3 } from 'three';

import { AppearanceError } from '../../../shared/model-family.ts';
import { partition, type Pose, type Structure } from '../../../shared/model-parts.ts';
import { modelPose } from '../../../shared/model-pose.ts';
import type { voxelFrame } from '../../../shared/voxels.ts';
import { frameThumbnail } from '../../../src/scene/rendering/framing.ts';
import { rasterize } from '../../../src/scene/rendering/raster.ts';
import { voxelMeshes, whitePixel } from '../../../src/scene/workshop/voxelMesh.ts';
import { UserError } from '../limits.ts';

/** Render a fitted static image of the model or one isolated part at a temporary pose.
 * @param frame Checked final voxel grid.
 * @param structure Selected appearance's hierarchy, if any.
 * @param pose Temporary offsets, omitted for the original bind pose.
 * @param partId Optional individual owner to frame.
 * @returns PNG and inspectable transforms, counts, pivots and anchors in model pixels.
 */
export function modelPreview(
   frame: ReturnType<typeof voxelFrame>,
   structure?: Structure,
   pose: Pose = [],
   partId?: string
) {
   const frames = modelPose(structure ?? { parts: [] }, pose);
   const ownership = structure ? partition(frame, structure) : undefined;
   if (partId && !ownership?.counts.get(partId))
      throw new AppearanceError('Elige una parte existente con geometría para aislarla.');
   const parts = structure?.parts.map((part) => {
      const current = frames.get(part.id);
      return {
         ...part,
         count: ownership?.counts.get(part.id),
         worldPivot: current?.pivot,
         worldAnchors: current?.anchors,
         transform: current?.matrix.toArray(),
      };
   });
   const meshes = voxelMeshes(frame, partId || pose.length ? ownership : undefined);
   try {
      const selected = meshes.filter((m) => !partId || m.id === partId);
      const width = 560,
         height = 400;
      const bounds = new Box3();
      for (const mesh of selected) {
         const current = frames.get(mesh.id);
         if (current) mesh.geometry.applyMatrix4(current.matrix);
         bounds.union(new Box3().setFromArray(mesh.positions));
      }
      const camera = frameThumbnail(
         selected.map((m) => m.positions),
         bounds,
         width / height
      );
      const data = new Uint8ClampedArray(width * height * 4);
      if (!rasterize(selected, camera, whitePixel, { width, height, data }, undefined, 32_000_000))
         throw new UserError('Reduce la complejidad del modelo para generar su vista previa.');
      const png = new PNG({ width, height });
      png.data = Buffer.from(data.buffer);
      return {
         image: PNG.sync.write(png),
         parts,
         contactFaces: ownership ? ownership.contacts * 2 : undefined,
      };
   } finally {
      for (const mesh of meshes) mesh.geometry.dispose();
   }
}
