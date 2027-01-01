import { Color, LinearSRGBColorSpace, Vector3 } from 'three';

import type { Build, Point } from '@shared/types.ts';
import { rasterizer } from '@/scene/rendering/raster.ts';
import { loadPalette } from '@/scene/world.ts';

/** Project block footprints, submerged surfaces and front symbols for vertical plants.
 * @param build Project with a nonempty palette.
 * @returns A north-up sheet with one tile per visible state and its pixel offsets.
 */
export async function sprites(build: Build) {
   const { atlas, shapes } = await loadPalette(build);
   const side = atlas.pixels;
   const columns = Math.ceil(Math.sqrt(shapes.length));
   const sheet = document.createElement('canvas');
   sheet.width = sheet.height = side * columns;
   const context = sheet.getContext('2d');
   if (!context) throw new Error('El plano necesita un lienzo compatible.');
   const a = new Vector3();
   const b = new Vector3();
   const d = new Vector3();
   const tint = new Color();
   const colors = [tint, tint, tint, tint] as const;
   const tiles: { x: number; y: number }[] = [];

   /** Convert a model vertex to a north-up pixel and depth.
    * @param point Local coordinates in blocks.
    * @param target Reusable projected position.
    * @returns Nothing.
    */
   function project([x, y, z]: Point, target: Vector3) {
      target.set(x * side, z * side, -y);
   }

   for (const [index, { faces, liquid }] of shapes.entries()) {
      if (!faces.length) continue;
      const image = context.createImageData(side, side);
      const draw = rasterizer(atlas, image);
      for (const { corners, tint: rgb, uv } of faces) {
         project(corners[0], a);
         project(corners[1], b);
         project(corners[3], d);
         const height = Math.max(0, Math.min(1, -(b.z + d.z) / 2));
         tint.setHex(rgb, LinearSRGBColorSpace).multiplyScalar(0.65 + 0.35 * height);
         draw(a, b, d, colors, uv);
      }
      if (!image.data.some(Boolean)) {
         for (const { side, corners, tint: rgb, uv } of faces) {
            if (side !== 2) continue;
            project(corners[0], a);
            project(corners[3], b);
            project(corners[1], d);
            tint.setHex(rgb, LinearSRGBColorSpace);
            draw(a, b, d, colors, [uv[0], uv[1], uv[6], uv[7], uv[4], uv[5], uv[2], uv[3]]);
         }
      }
      if (!image.data.some(Boolean)) {
         const { tint: rgb, uv } = faces[0];
         tint.setHex(rgb, LinearSRGBColorSpace);
         draw(a.set(0, 0, 0), b.set(0, side, 0), d.set(side, 0, 0), colors, uv);
      }
      const x = (index % columns) * side;
      const y = Math.floor(index / columns) * side;
      context.putImageData(image, x, y);
      if (liquid && liquid.surface !== faces) {
         const top = liquid.surface.find((face) => face.fluid && face.side === 3);
         if (top) {
            context.fillStyle = tint.setHex(top.tint).getStyle();
            context.globalAlpha = 0.35;
            context.fillRect(x, y, side, side);
            context.globalAlpha = 1;
         }
      }
      tiles[index] = { x, y };
   }
   return { sheet, side, tiles };
}
