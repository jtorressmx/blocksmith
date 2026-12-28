import { PNG } from 'pngjs';
import { Box3, Vector3 } from 'three';
import { z } from 'zod';

import type { Model } from '../../shared/types.ts';
import { layout, normalizeTiles } from '../../src/scene/atlas.ts';
import { frameThumbnail } from '../../src/scene/framing.ts';
import { meshSurfaces } from '../../src/scene/geometry.ts';
import { lightmap } from '../../src/scene/lightmap.ts';
import { cornerSampler } from '../../src/scene/occlusion.ts';
import { blockOffset } from '../../src/scene/offset.ts';
import { bakePalette, type Shape } from '../../src/scene/palette.ts';
import { rasterize } from '../../src/scene/raster.ts';
import { type Block, indexSpace, type Region, type Space } from '../../src/scene/space.ts';
import { visibleSurfaces } from '../../src/scene/visibility.ts';
import { pose } from '../../src/scene/world.ts';
import { entityModel } from '../game/entity.ts';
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
   const { side: size, tiles } = layout(models);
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
      const square = Math.min(bitmap.width, bitmap.height);
      const entity = key.startsWith('entity/');
      const scaleX = (entity ? bitmap.width : square) / pixels;
      const scaleY = (entity ? bitmap.height : square) / pixels;
      for (let y = -1; y <= pixels; y++) {
         const row = Math.floor((Math.max(0, Math.min(pixels - 1, y)) + 0.5) * scaleY);
         for (let x = -1; x <= pixels; x++) {
            const column = Math.floor((Math.max(0, Math.min(pixels - 1, x)) + 0.5) * scaleX);
            const index = (row * bitmap.width + column) * 4;
            const offset = ((tile.y + y) * size + tile.x + x) * 4;
            rgba.set(bitmap.data.subarray(index, index + 4), offset);
         }
      }
   }
   return normalizeTiles(tiles, size, rgba);
}

/**
 * Fit the actual silhouette, including models such as banners extending beyond their cells.
 * @param regions Occupied regions and optional decorative figures to frame.
 * @param shapes Posed palette entries with vertices relative to their cells.
 * @returns A generator yielding packed model bounds in world coordinates per region.
 */
function* outline(regions: Region[], shapes: Shape[]) {
   const point = new Vector3();
   const boxes = shapes.map(({ faces, liquid }) => {
      const box = new Box3();
      for (const face of liquid?.surface ?? faces)
         for (const vertex of face.corners) box.expandByPoint(point.fromArray(vertex));
      return box;
   });
   for (const region of regions) {
      const positions = new Float32Array(region.cells.length * 24);
      let i = 0;
      for (const [x, y, z, id] of region.cells) {
         const box = boxes[id];
         if (box.isEmpty()) continue;
         const [a, b, c] = blockOffset(shapes[id].offset, x, z);
         for (const dx of [box.min.x, box.max.x])
            for (const dy of [box.min.y, box.max.y])
               for (const dz of [box.min.z, box.max.z]) {
                  positions[i++] = x + a + dx;
                  positions[i++] = y + b + dy;
                  positions[i++] = z + c + dz;
               }
      }
      yield positions.subarray(0, i);
   }
}

/**
 * Stream visible chunk geometry so large builds never require all meshes in memory.
 * @param space Indexed occupancy of the selected blocks.
 * @param shapes Baked block models in palette order.
 * @param regions Block regions followed by any decorative figures.
 * @returns A generator yielding one shaded mesh per nonempty material pass.
 */
function* meshes(space: Space, shapes: Shape[], regions: Region[]) {
   const sample = cornerSampler(space, shapes, Infinity);
   for (const region of regions) {
      const { solid, blend } = visibleSurfaces(region, space, shapes, Infinity);
      for (const surfaces of [solid, blend]) {
         if (!surfaces.faces.length) continue;
         const mesh = meshSurfaces(surfaces);
         try {
            sample(surfaces, mesh.lighting);
            yield mesh;
         } finally {
            mesh.geometry.dispose();
         }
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
   if (!build.blocks.length && !build.entities?.length)
      throw new UserError('No hay bloques en la selección.');
   if (build.palette.length > 4096)
      throw new UserError('Demasiados estados de bloque. Selecciona una región más pequeña.');
   const models = build.palette.map((state) => model(version, state));
   const states = build.palette.slice();
   const entities = build.entities ?? [];
   for (const { id } of entities) {
      states.push('entity:' + id);
      models.push(entityModel(version, id));
   }
   const atlas = sheet(version, models);
   const shapes = bakePalette(models, atlas, states);
   const space = indexSpace(build.blocks);
   const regions = space.regions.slice();
   if (entities.length) {
      const cells: Block[] = [];
      for (const [i, { position, yaw }] of entities.entries()) {
         const index = build.palette.length + i;
         shapes[index] = pose(shapes[index], yaw);
         cells.push([...position, index]);
      }
      regions.push({ cells, bottom: -Infinity, top: Infinity });
   }
   const width = 896;
   const height = 768;
   const camera = frameThumbnail(
      outline(regions, shapes),
      space.bounds,
      width / height,
      directions[angle].clone().normalize()
   );
   const png = new PNG({ width, height });
   const data = new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.byteLength);
   const lighting = lightmap();
   try {
      const complete = rasterize(
         meshes(space, shapes, regions),
         camera,
         atlas,
         { width, height, data },
         lighting.pixels,
         150_000_000
      );
      if (!complete)
         throw new UserError(
            'La vista tiene demasiadas superficies superpuestas. Cambia el ángulo o reduce la región.'
         );
   } finally {
      lighting.texture.dispose();
   }
   if (!data.some((byte, i) => i % 4 === 3 && byte))
      throw new UserError(
         'No se ven superficies. Cambia la vista o selecciona una región más pequeña.'
      );
   return PNG.sync
      .write(png, { filterType: 0, deflateStrategy: 0, deflateLevel: 6 })
      .toString('base64');
}
