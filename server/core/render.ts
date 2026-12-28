import { PNG } from 'pngjs';
import { Box3, Vector3 } from 'three';
import { z } from 'zod';

import type { Model } from '../../shared/types.ts';
import { layout, normalizeTiles } from '../../src/scene/atlas.ts';
import { frameThumbnail } from '../../src/scene/framing.ts';
import { meshSurfaces } from '../../src/scene/geometry.ts';
import { cornerSampler } from '../../src/scene/occlusion.ts';
import { bakePalette, type Shape } from '../../src/scene/palette.ts';
import { rasterize } from '../../src/scene/raster.ts';
import { indexSpace, type Space } from '../../src/scene/space.ts';
import { visibleSurfaces } from '../../src/scene/visibility.ts';
import { model, texture } from '../game/index.ts';
import type { Blueprint } from './geometry.ts';
import { UserError } from './limits.ts';

export const view = z.enum([
   'southeast',
   'southwest',
   'northwest',
   'northeast',
   'south',
   'north',
   'east',
   'west',
   'top',
]);
const directions: Record<z.infer<typeof view>, Vector3> = {
   southeast: new Vector3(0.78, 0.74, 1),
   southwest: new Vector3(-0.78, 0.74, 1),
   northwest: new Vector3(-0.78, 0.74, -1),
   northeast: new Vector3(0.78, 0.74, -1),
   south: new Vector3(0, 0, 1),
   north: new Vector3(0, 0, -1),
   east: new Vector3(1, 0, 0),
   west: new Vector3(-1, 0, 0),
   top: new Vector3(0, 1, 0),
};

/**
 * Decode bounded block frames and entity sheets into the viewer's texture layout.
 * @param version Java installation providing the sprites.
 * @param models Resolved block meshes in palette order.
 * @returns CPU texture sheet and normalized palette coordinates.
 */
function sheet(version: string, models: Model[]) {
   const { size, tiles } = layout(models);
   if (size > 2048) throw new UserError('Demasiadas texturas. Elige una región más pequeña.');
   const rgba = new Uint8ClampedArray(size * size * 4);
   for (const [key, tile] of tiles) {
      const bytes = Buffer.from(texture(version, key));
      const area = bytes.length < 33 ? 0 : bytes.readUInt32BE(16) * bytes.readUInt32BE(20);
      if (!area || area > 1_048_576 || bytes[28] !== 0)
         throw new UserError(
            'La textura de esta instalación no es compatible con la vista previa.'
         );
      const bitmap = PNG.sync.read(bytes);
      const pixels = tile.size;
      const scale = Math.min(bitmap.width, bitmap.height) / pixels;
      for (let y = -1; y <= pixels; y++) {
         const row = Math.floor((Math.max(0, Math.min(pixels - 1, y)) + 0.5) * scale);
         for (let x = -1; x <= pixels; x++) {
            const column = Math.floor((Math.max(0, Math.min(pixels - 1, x)) + 0.5) * scale);
            const index = (row * bitmap.width + column) * 4;
            const offset = ((tile.y + y) * size + tile.x + x) * 4;
            rgba.set(bitmap.data.subarray(index, index + 4), offset);
         }
      }
   }
   return { width: size, height: size, rgba, ...normalizeTiles(tiles, size, rgba) };
}

/**
 * Fit the actual silhouette, including models such as banners extending beyond their cells.
 * @param space Occupied regions to frame.
 * @param models Palette meshes with vertices relative to their cells.
 * @returns A generator yielding packed model bounds in world coordinates per region.
 */
function* outline(space: Space, models: Model[]) {
   const point = new Vector3();
   const boxes = models.map(({ faces }) => {
      const box = new Box3();
      for (const face of faces)
         for (const vertex of face.vertices) box.expandByPoint(point.fromArray(vertex));
      return box;
   });
   for (const region of space.regions) {
      const positions = new Float32Array(region.cells.length * 24);
      let i = 0;
      for (const [x, y, z, id] of region.cells) {
         const box = boxes[id];
         if (box.isEmpty()) continue;
         for (const dx of [box.min.x, box.max.x])
            for (const dy of [box.min.y, box.max.y])
               for (const dz of [box.min.z, box.max.z]) {
                  positions[i++] = x + dx;
                  positions[i++] = y + dy;
                  positions[i++] = z + dz;
               }
      }
      yield positions.subarray(0, i);
   }
}

/**
 * Stream visible chunk geometry so large builds never require all meshes in memory.
 * @param space Indexed occupancy of the selected blocks.
 * @param shapes Baked block models in palette order.
 * @returns A generator yielding one shaded mesh per nonempty material pass.
 */
function* meshes(space: Space, shapes: Shape[]) {
   const sample = cornerSampler(space, shapes, Infinity);
   for (const region of space.regions) {
      const { solid, blend } = visibleSurfaces(region, space, shapes, Infinity);
      for (const surfaces of [solid, blend]) {
         if (surfaces.faces.length) yield meshSurfaces(surfaces, sample);
      }
   }
}

/**
 * Render a local project or cutaway using the same block models and shading as gallery previews.
 * @param build Nonempty compact selection with a local palette.
 * @param version Java installation used to resolve block states and textures.
 * @param angle Camera position relative to the selection.
 * @returns A base64 PNG suitable for an MCP image response.
 */
export function render(build: Blueprint, version: string, angle: z.infer<typeof view>): string {
   if (!build.blocks.length) throw new UserError('No hay bloques en la selección.');
   if (build.palette.length > 4096)
      throw new UserError('Demasiados estados de bloque. Selecciona una región más pequeña.');
   const models = build.palette.map((state) => model(version, state));
   const atlas = sheet(version, models);
   const shapes = bakePalette(models, atlas);
   const space = indexSpace(build.blocks);
   const width = 896;
   const height = 768;
   const camera = frameThumbnail(
      outline(space, models),
      space.bounds,
      width / height,
      directions[angle].clone().normalize()
   );
   const png = new PNG({ width, height });
   const data = new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.byteLength);
   const complete = rasterize(
      meshes(space, shapes),
      camera,
      atlas,
      atlas.rgba,
      { width, height, data },
      150_000_000
   );
   if (!complete)
      throw new UserError(
         'La vista tiene demasiadas superficies superpuestas. Cambia el ángulo o reduce la región.'
      );
   if (!data.some((byte, i) => i % 4 === 3 && byte))
      throw new UserError(
         'No se ven superficies. Cambia la vista o selecciona una región más pequeña.'
      );
   return PNG.sync
      .write(png, { filterType: 0, deflateStrategy: 0, deflateLevel: 6 })
      .toString('base64');
}
