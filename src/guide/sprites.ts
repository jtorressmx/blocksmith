import { Color, Vector3 } from 'three';

import type { Build, Point } from '../../shared/types.ts';
import { rasterizer } from '../scene/raster.ts';
import { loadPalette } from '../scene/world.ts';

/** Project block footprints, submerged surfaces and front symbols for vertical plants.
 * @param build Project with a nonempty palette.
 * @returns A north-up sheet with one tile per visible state and its pixel offsets.
 */
export async function sprites(build: Build) {
   const { atlas, shapes } = await loadPalette(build);
   const side = Math.round(atlas.texture.image.width * atlas.scale);
   const columns = Math.ceil(Math.sqrt(shapes.length));
   const sheet = document.createElement('canvas');
   sheet.width = sheet.height = side * columns;
   const context = sheet.getContext('2d');
   if (!context) throw new Error('El plano necesita un lienzo compatible.');
   const a = new Vector3();
   const b = new Vector3();
   const d = new Vector3();
   const tint = new Color();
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
      for (const { normal, corners, rgb, uv } of faces) {
         if (normal.y <= 0) continue;
         project(corners[0], a);
         project(corners[1], b);
         project(corners[3], d);
         const height = Math.max(0, Math.min(1, -(b.z + d.z) / 2));
         tint
            .copy(rgb)
            .convertLinearToSRGB()
            .multiplyScalar(0.65 + 0.35 * height);
         draw(a, b, d, tint, uv);
      }
      if (!image.data.some(Boolean)) {
         for (const { normal, corners, rgb, uv } of faces) {
            if (normal.y !== -1) continue;
            project(corners[0], a);
            project(corners[3], b);
            project(corners[1], d);
            tint.copy(rgb).convertLinearToSRGB();
            draw(a, b, d, tint, [uv[0], uv[1], uv[6], uv[7], uv[4], uv[5], uv[2], uv[3]]);
         }
      }
      if (!image.data.some(Boolean)) {
         const { rgb, uv } = faces[0];
         tint.copy(rgb).convertLinearToSRGB();
         draw(a.set(0, 0, 0), b.set(0, side, 0), d.set(side, 0, 0), tint, uv);
      }
      const x = (index % columns) * side;
      const y = Math.floor(index / columns) * side;
      context.putImageData(image, x, y);
      if (liquid && liquid.surface !== faces) {
         const top = liquid.surface.find((face) => face.fluid && face.normal.y === 1);
         if (top) {
            context.fillStyle = top.rgb.getStyle();
            context.globalAlpha = 0.35;
            context.fillRect(x, y, side, side);
            context.globalAlpha = 1;
         }
      }
      tiles[index] = { x, y };
   }
   return { sheet, side, tiles };
}
