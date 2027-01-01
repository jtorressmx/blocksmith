import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { Box3, Color, MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { z } from 'zod';

import type { box } from '../../../shared/map.ts';
import {
   type Buried,
   composeTerrain,
   terrainMask,
   type TerrainData,
} from '../../../shared/overworld.ts';
import type { Build, Model, Point } from '../../../shared/types.ts';
import { figureKey, workshopShape } from '../../../shared/workshop-placement.ts';
import { layout, normalizeTiles } from '../../../src/scene/rendering/atlas.ts';
import { dayMinutes } from '../../../src/scene/environment/climate.ts';
import { defaultBrightness } from '../../../src/scene/display.ts';
import { skyPalette } from '../../../src/scene/environment/environment.ts';
import { frameThumbnail } from '../../../src/scene/rendering/framing.ts';
import { meshSurfaces } from '../../../src/scene/rendering/geometry.ts';
import { daylight, lightmap } from '../../../src/scene/rendering/lightmap.ts';
import { cornerSampler } from '../../../src/scene/rendering/occlusion.ts';
import { blockOffset } from '../../../src/scene/rendering/offset.ts';
import { bakePalette, type Shape } from '../../../src/scene/rendering/palette.ts';
import { storms } from '../../../src/scene/environment/precipitation.ts';
import { rasterize } from '../../../src/scene/rendering/raster.ts';
import { type Block, indexSpace, type Region, type Space } from '../../../src/scene/space.ts';
import { visibleSurfaces } from '../../../src/scene/rendering/visibility.ts';
import { frameBounds, pose } from '../../../src/scene/world.ts';
import { entityModel } from '../../game/models/entity.ts';
import { model } from '../../game/index.ts';
import type { Blueprint } from '../geometry.ts';
import { UserError } from '../limits.ts';
import { sprite } from './swatch.ts';

export const climate = z.strictObject({
   minute: z
      .int()
      .min(0)
      .lt(dayMinutes)
      .default(720)
      .describe('Minutes after midnight. 0 midnight, 360 dawn, 720 noon, 1080 dusk.'),
   weather: z.enum(['clear', 'rain', 'thunder', 'snow']).default('clear'),
   intensity: z.number().min(0).max(1).default(0.7),
   brightness: z.number().min(0).max(1).default(defaultBrightness),
});
type Conditions = z.infer<typeof climate>;
type Camera = { from: Point; target: Point; fov?: number };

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
 * @param workshop Embedded sheets keyed by frozen appearance.
 * @returns CPU texture sheet and normalized palette coordinates.
 */
function sheet(version: string, models: Model[], workshop?: Build['workshop']) {
   const { side: size, tiles } = layout(models, false, undefined, workshop);
   if (size > 2048) throw new UserError('Demasiadas texturas. Elige una región más pequeña.');
   const rgba = new Uint8ClampedArray(size * size * 4);
   for (const [key, tile] of tiles) {
      const embedded = workshop?.[key];
      const bitmap = embedded
         ? { ...PNG.sync.read(Buffer.from(embedded.png, 'base64')), stride: embedded.side }
         : sprite(version, key);
      const pixels = tile.size;
      const scaleX = bitmap.width / pixels;
      const scaleY = bitmap.height / pixels;
      for (let y = -1; y <= pixels; y++) {
         const row = Math.floor((Math.max(0, Math.min(pixels - 1, y)) + 0.5) * scaleY);
         for (let x = -1; x <= pixels; x++) {
            const column = Math.floor((Math.max(0, Math.min(pixels - 1, x)) + 0.5) * scaleX);
            const index = (row * bitmap.stride + column) * 4;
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

/** Project a deterministic sample of nearby snow or rain, clipped by roofs and opaque surfaces.
 * @param png Shaded perspective frame.
 * @param depth Opaque camera-space depths for each pixel.
 * @param camera Player camera for the still image.
 * @param space Occupied cells of the current selection.
 * @param weather Precipitation style.
 * @param intensity Density from zero to one.
 * @returns Nothing. Only visible precipitation modifies the output.
 */
function precipitation(
   png: PNG,
   depth: Float32Array,
   camera: PerspectiveCamera,
   space: Space,
   weather: keyof typeof storms,
   intensity: number
) {
   const { width, height, data } = png;
   const roofs = new Map<number, number>();
   const { x, y, z } = camera.position;
   for (const region of space.regions)
      for (const [a, b, c] of region.cells) {
         if (Math.abs(a - x) > 21 || Math.abs(c - z) > 21) continue;
         const key = a * 65536 + c;
         roofs.set(key, Math.max(b + 1, roofs.get(key) ?? -Infinity));
      }
   const { count, velocity } = storms[weather];
   const position = new Vector3(),
      screen = new Vector3();
   const snow = weather === 'snow';
   let seed = 17;
   /** Advance a local deterministic sequence. No inputs.
    * @returns A unit fraction for particle placement.
    */
   function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
   }
   for (let i = 0; i < count * intensity; i++) {
      position.set(x + 40 * random() - 20, y + 24 * random() - 12, z + 40 * random() - 20);
      const floor = roofs.get(Math.floor(position.x) * 65536 + Math.floor(position.z)) ?? -Infinity;
      for (let j = 0; j < (snow ? 2 : 12); j++) {
         if (position.y < floor) break;
         screen.copy(position).applyMatrix4(camera.matrixWorldInverse);
         const distance = -screen.z;
         if (distance < 1) break;
         screen.applyMatrix4(camera.projectionMatrix);
         const u = Math.floor(((screen.x + 1) * width) / 2) + (snow ? j : 0),
            v = Math.floor(((1 - screen.y) * height) / 2);
         if (u >= 0 && v >= 0 && u < width && v < height && distance < depth[v * width + u]) {
            const off = (v * width + u) * 4;
            for (let k = 0; k < 3; k++)
               data[off + k] = MathUtils.lerp(
                  data[off + k],
                  snow ? 245 : 135 + k * 46,
                  snow ? 0.8 : 0.36
               );
         }
         position.addScaledVector(velocity, 0.002);
      }
   }
}

/**
 * Prepare shared textures and occupancy for one or more views of a snapshot.
 * @param build Nonempty selection with a local palette and optional model prefix for terrain scenes.
 * @param version Java installation used to resolve block states and textures.
 * @returns Baked shapes, texture atlas, occupancy and render regions.
 */
function prepare(build: Blueprint & { modelCount?: number; buried?: Buried }, version: string) {
   if (!build.blocks.length && !build.entities?.length)
      throw new UserError('No hay bloques en la selección.');
   if (build.palette.length > 4096)
      throw new UserError('Demasiados estados de bloque. Selecciona una región más pequeña.');
   const models = build.palette.map((state) => {
      const asset = build.workshop?.[state.split('[')[0]];
      return asset ? workshopShape(state, asset) : model(version, state);
   });
   const states = build.palette.slice();
   const entities = build.entities ?? [];
   for (const figure of entities) {
      const key = figureKey(figure);
      states.push(key);
      const asset = build.workshop?.[key];
      if ('id' in figure)
         models.push(entityModel(version, figure.id, 'facing' in figure ? figure.item : undefined));
      else if (asset) models.push(workshopShape(key, asset));
      else throw new UserError('Falta la figura del taller en la construcción.');
   }
   const atlas = sheet(version, models, build.workshop);
   const shapes = bakePalette(models, atlas, states);
   const space = indexSpace(build.blocks, 0, undefined, undefined, build.buried);
   const regions = space.regions.slice();
   if (entities.length) {
      const cells: Block[] = [];
      for (const [i, figure] of entities.entries()) {
         const index = build.palette.length + i;
         const { position, posed } = pose(shapes[index], figure);
         shapes[index] = posed;
         cells.push([...position, index]);
      }
      regions.push({ cells, bottom: -Infinity, top: Infinity });
   }
   const bounds = frameBounds(space.bounds, build.blocks, build.modelCount);
   return { atlas, shapes, space, regions, bounds, surfaceOnly: build.modelCount !== undefined };
}

/**
 * Rasterize one frame using the same block models and shading as gallery previews.
 * @param scene Prepared project shared across the requested views.
 * @param width Output width in pixels.
 * @param height Output height in pixels.
 * @param angle Camera position relative to the selection.
 * @param conditions Local time, weather, intensity and brightness for this image only.
 * @param eye Player camera with feet coordinates, target cell and optional vertical field of view.
 * @returns Uncompressed RGBA frame for standalone encoding or a tour.
 */
function frame(
   scene: ReturnType<typeof prepare>,
   width: number,
   height: number,
   angle: z.infer<typeof view>,
   conditions?: Conditions,
   eye?: Camera
): PNG {
   const { atlas, shapes, space, regions } = scene;
   const camera = eye
      ? new PerspectiveCamera(eye.fov ?? 70, width / height, 0.05, 100000)
      : frameThumbnail(
           outline(regions, shapes),
           scene.bounds,
           width / height,
           directions[angle].clone().normalize(),
           scene.surfaceOnly
        );
   if (eye) {
      const [x, y, z] = eye.from;
      const head = shapes[space.at(x, y + 1, z)];
      if (
         head?.collision.some(
            ([x0, y0, z0, x1, y1, z1]) =>
               x0 < 0.5 && x1 > 0.5 && y0 < 0.62 && y1 > 0.62 && z0 < 0.5 && z1 > 0.5
         )
      )
         throw new UserError(
            'La cámara queda dentro de un bloque. Elige otra posición para los pies.'
         );
      camera.position.set(x + 0.5, y + 1.62, z + 0.5);
      camera.lookAt(new Vector3(...eye.target).addScalar(0.5));
      camera.updateMatrixWorld();
   }
   const png = new PNG({ width, height });
   const depth =
      eye && conditions?.weather && conditions.weather !== 'clear'
         ? new Float32Array(width * height)
         : undefined;
   const data = new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.byteLength);
   const lighting = lightmap();
   const { minute, weather, intensity, brightness } = conditions ?? climate.parse({});
   lighting.update(daylight(minute, weather, intensity), brightness);
   try {
      const complete = rasterize(
         meshes(space, shapes, regions),
         camera,
         atlas,
         { width, height, data, depth },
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
   if (conditions || eye) {
      const colors = [new Color(), new Color()];
      const { cover, brightness: skyLight } = skyPalette(minute, weather, intensity, colors);
      const color = new Color();
      for (let row = 0; row < height; row++) {
         color.lerpColors(colors[0], colors[1], MathUtils.smoothstep(row / height, 0, 0.65));
         const grey = color.r * 0.21 + color.g * 0.72 + color.b * 0.07;
         color
            .lerp(new Color(0.76 * grey, 0.88 * grey, grey), cover)
            .multiplyScalar(skyLight)
            .convertLinearToSRGB();
         for (let i = row * width * 4; i < (row + 1) * width * 4; i += 4) {
            const alpha = data[i + 3] / 255;
            if (alpha === 1) continue;
            data[i] = MathUtils.lerp(255 * color.r, data[i], alpha);
            data[i + 1] = MathUtils.lerp(255 * color.g, data[i + 1], alpha);
            data[i + 2] = MathUtils.lerp(255 * color.b, data[i + 2], alpha);
            data[i + 3] = 255;
         }
      }
      if (depth && camera instanceof PerspectiveCamera && weather !== 'clear')
         precipitation(png, depth, camera, space, weather, intensity);
   }
   return png;
}

/** Keep enclosed terrain in packed form, exposing faces along requested cuts.
 * @param build Project or draft geometry.
 * @param data Full native snapshot for this project.
 * @param clip Optional inclusive bounds matching the selected model.
 * @returns Visible voxel list and dense lookup for enclosed solids.
 */
export function terrainScene(build: Build, data: TerrainData, clip?: ReturnType<typeof box>) {
   return composeTerrain(
      build,
      data,
      terrainMask(data.palette.map((state) => model(build.version, state))),
      clip
   );
}

/** Render the saved model with the gallery camera and daylight for the native world picker.
 * @param build Full project geometry including its entities.
 * @returns Bedrock landscape JPEG or supersampled Java PNG.
 */
export function worldIcon(build: Build) {
   const bedrock = build.edition === 'bedrock';
   const image = frame(
      prepare(build, build.version),
      bedrock ? 800 : 256,
      bedrock ? 450 : 256,
      'southeast',
      climate.parse({})
   );
   if (bedrock) return jpeg.encode(image, 92).data;
   const icon = new PNG({ width: 64, height: 64 });
   for (let y = 0; y < 64; y++)
      for (let x = 0; x < 64; x++) {
         for (let channel = 0; channel < 4; channel++) {
            let sum = 0;
            for (let dy = 0; dy < 4; dy++)
               for (let dx = 0; dx < 4; dx++)
                  sum += image.data[((y * 4 + dy) * image.width + x * 4 + dx) * 4 + channel];
            icon.data[(y * 64 + x) * 4 + channel] = Math.round(sum / 16);
         }
      }
   return PNG.sync.write(icon);
}

/**
 * Encode a completed frame for the MCP image content type.
 * @param png Single view or assembled tour.
 * @returns Base64 PNG bytes.
 */
function encode(png: PNG): string {
   return PNG.sync
      .write(png, { filterType: 0, deflateStrategy: 0, deflateLevel: 6 })
      .toString('base64');
}

/**
 * Render a local project or cutaway at full inspection resolution.
 * @param build Nonempty compact selection with a local palette.
 * @param version Java installation used to resolve block states and textures.
 * @param angle Camera position relative to the selection.
 * @param conditions Optional local time, weather, intensity and brightness for this image only.
 * @param eye Player camera with feet coordinates, target cell and optional vertical field of view.
 * @returns A base64 PNG suitable for an MCP image response.
 */
export function render(
   build: Blueprint,
   version: string,
   angle: z.infer<typeof view>,
   conditions?: Conditions,
   eye?: Camera
): string {
   return encode(frame(prepare(build, version), 896, eye ? 560 : 768, angle, conditions, eye));
}

/**
 * Combine four small views of the same geometry using one texture atlas and spatial index.
 * @param build Complete project or draft.
 * @param version Installed Java version for this build.
 * @param cameras Ordered room, circulation and night cameras. Missing views use exterior angles.
 * @returns A single PNG and its row-major camera and time labels.
 */
export function tour(build: Blueprint, version: string, cameras: (Camera | undefined)[]) {
   const scene = prepare(build, version);
   const width = 512;
   const height = 320;
   const gap = 4;
   const png = new PNG({ width: width * 2 + gap, height: height * 2 + gap });
   png.data.fill(32);
   for (let i = 3; i < png.data.length; i += 4) png.data[i] = 255;
   const angles: z.infer<typeof view>[] = ['southeast', 'northwest', 'southwest', 'northeast'];
   const panels = angles.map((angle, i) => {
      const camera = i ? cameras[i - 1] : undefined;
      const minute = i === 3 ? 0 : 720;
      const tile = frame(scene, width, height, angle, climate.parse({ minute }), camera);
      PNG.bitblt(
         tile,
         png,
         0,
         0,
         width,
         height,
         (i % 2) * (width + gap),
         Math.floor(i / 2) * (height + gap)
      );
      return { view: camera ? 'perspective' : angle, camera, minute };
   });
   return { panels, data: encode(png) };
}
