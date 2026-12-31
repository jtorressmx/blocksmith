import {
   Color,
   MathUtils,
   type Matrix4,
   type OrthographicCamera,
   PerspectiveCamera,
   Vector3,
} from 'three';

import type { Atlas } from './atlas.ts';
import { ChunkMesh } from './chunks.ts';
import type { World } from '../world.ts';

type Pixels = { width: number; height: number; data: Uint8ClampedArray; depth?: Float32Array };
type Sheet = Pick<Atlas, 'side' | 'rgba'>;
type MeshData = Pick<ChunkMesh, 'positions' | 'geometry' | 'lighting'> & { transform?: Matrix4 };

/** Sample the same four neighboring light texels as the linear GPU filter.
 * @param pixels Display-space RGBA light table with sixteen columns.
 * @param block Block light in sixteenths of a level.
 * @param sky Sky light in sixteenths of a level.
 * @param target Reusable color receiving the multiplier.
 * @returns Nothing.
 */
function sample(pixels: Uint8Array, block: number, sky: number, target: Color) {
   const start = 4 * ((sky >> 4) * 16 + (block >> 4));
   const dx = (block & 15) / 16;
   const dy = (sky & 15) / 16;

   /** Interpolate a single color component, staying inside the last row and column.
    * @param offset Channel offset from red.
    * @returns Multiplier from zero to one.
    */
   function component(offset: number) {
      const i = start + offset;
      const top = dx ? MathUtils.lerp(pixels[i], pixels[i + 4], dx) : pixels[i];
      if (!dy) return top / 255;
      const bottom = dx ? MathUtils.lerp(pixels[i + 64], pixels[i + 68], dx) : pixels[i + 64];
      return MathUtils.lerp(top, bottom, dy) / 255;
   }

   target.setRGB(component(0), component(1), component(2));
}

/**
 * Share a depth buffer and the atlas between projected quads of one image.
 * @param atlas Packed block sprites with their decoded texels.
 * @param image Transparent destination in screen pixels with an optional depth output.
 * @param pixelBudget Maximum number of candidate pixel tests, unlimited for the gallery.
 * @param composite Whether to preserve opaque geometry behind the nearest translucent surface.
 * @param near Positive near plane for perspective vertices in homogeneous screen coordinates.
 * @returns A painter with a final compositing step for three-dimensional previews.
 */
export function rasterizer(
   atlas: Sheet,
   image: Pixels,
   pixelBudget = Infinity,
   composite = false,
   near = 0
) {
   const { width, height } = image;
   const source = atlas.rgba;
   let overlay: { depth: Float32Array; data: Uint8ClampedArray } | undefined;
   const depth = (image.depth ?? new Float32Array(width * height)).fill(Infinity);
   const u = new Vector3();
   const v = new Vector3();
   const fourth = new Vector3();
   const edges: Vector3[] = [];
   const normal = new Vector3();

   /**
    * Paint a quad using its original surface coordinates for texture and light interpolation.
    * @param a First screen vertex. In perspective X and Y are multiplied by positive forward depth.
    * @param b Second vertex in the same frame.
    * @param d Fourth vertex in the same frame.
    * @param corners Four display-space color multipliers in quad order.
    * @param uv Normalized UV pairs in quad order.
    * @param offset First component of this quad in the UV buffer.
    * @returns False when the pixel budget is exceeded.
    */
   function draw(
      a: Vector3,
      b: Vector3,
      d: Vector3,
      corners: readonly [Color, Color, Color, Color],
      uv: ArrayLike<number>,
      offset = 0
   ) {
      u.subVectors(b, a);
      v.subVectors(d, a);
      const area = u.x * v.y - v.x * u.y;
      if ((near ? normal.crossVectors(u, v).dot(a) : area) >= -1e-6) return true;
      let left = width,
         right = 0,
         top = height,
         bottom = 0;
      if (near) {
         fourth.addVectors(b, d).sub(a);
         edges[0] = a;
         edges[1] = b;
         edges[2] = fourth;
         edges[3] = d;
         // Clip before dividing by depth so walls crossing the eye plane stay on screen.
         for (let i = 0; i < 4; i++) {
            const p = edges[i],
               q = edges[(i + 1) % 4];
            if (p.z >= near) {
               const x = p.x / p.z,
                  y = p.y / p.z;
               left = Math.min(left, x);
               right = Math.max(right, x);
               top = Math.min(top, y);
               bottom = Math.max(bottom, y);
            }
            const inFront = p.z >= near;
            if (inFront === q.z >= near) continue;
            const mix = (near - p.z) / (q.z - p.z);
            const x = MathUtils.lerp(p.x, q.x, mix) / near,
               y = MathUtils.lerp(p.y, q.y, mix) / near;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
         }
      } else {
         left = a.x + Math.min(0, u.x) + Math.min(0, v.x);
         right = a.x + Math.max(0, u.x) + Math.max(0, v.x);
         top = a.y + Math.min(0, u.y) + Math.min(0, v.y);
         bottom = a.y + Math.max(0, u.y) + Math.max(0, v.y);
      }
      left = Math.max(0, Math.floor(left));
      right = Math.min(width, Math.ceil(right));
      top = Math.max(0, Math.floor(top));
      bottom = Math.min(height, Math.ceil(bottom));
      if (left >= right || bottom <= top) return true;
      pixelBudget -= (right - left) * (bottom - top);
      if (pixelBudget < 0) return false;
      const tx = uv[offset];
      const ty = uv[offset + 1];
      const ux = uv[offset + 2] - tx;
      const uy = uv[offset + 3] - ty;
      const vx = uv[offset + 6] - tx;
      const vy = uv[offset + 7] - ty;
      for (let y = top; y < bottom; y++) {
         for (let x = left; x < right; x++) {
            const px = x + 0.5,
               py = y + 0.5;
            const dx = px * (near ? a.z : 1) - a.x;
            const dy = py * (near ? a.z : 1) - a.y;
            const ax = near ? u.x - px * u.z : u.x,
               ay = near ? u.y - py * u.z : u.y;
            const bx = near ? v.x - px * v.z : v.x,
               by = near ? v.y - py * v.z : v.y;
            const determinant = near ? ax * by - ay * bx : area;
            if (determinant >= -1e-6) continue;
            const s = (dx * by - dy * bx) / determinant;
            const t = (dy * ax - dx * ay) / determinant;
            if (s < 0 || t < 0 || s > 1 || t > 1) continue;
            const z = a.z + s * u.z + t * v.z;
            if (near && z < near) continue;
            const pixel = y * width + x;
            if (z >= depth[pixel]) continue;
            const column = Math.floor((tx + s * ux + t * vx) * atlas.side);
            const row = Math.floor((ty + s * uy + t * vy) * atlas.side);
            const texel = (row * atlas.side + column) * 4;
            if (!source[texel + 3]) continue;
            let target = image.data;
            if (composite && source[texel + 3] < 255) {
               overlay ??= {
                  depth: new Float32Array(width * height).fill(Infinity),
                  data: new Uint8ClampedArray(image.data.length),
               };
               if (z >= overlay.depth[pixel]) continue;
               overlay.depth[pixel] = z;
               target = overlay.data;
            } else depth[pixel] = z;
            const side = s > t ? corners[1] : corners[3];
            const first = 1 - Math.max(s, t);
            const middle = Math.abs(s - t);
            const last = Math.min(s, t);
            const start = corners[0];
            const end = corners[2];
            target[pixel * 4] = source[texel] * (start.r * first + side.r * middle + end.r * last);
            target[pixel * 4 + 1] =
               source[texel + 1] * (start.g * first + side.g * middle + end.g * last);
            target[pixel * 4 + 2] =
               source[texel + 2] * (start.b * first + side.b * middle + end.b * last);
            target[pixel * 4 + 3] = source[texel + 3];
         }
      }
      return true;
   }

   /** Blend visible glass and water once after the final chunk. No inputs.
    * @returns Nothing.
    */
   function finish() {
      if (!overlay) return;
      for (let i = 0; i < depth.length; i++) {
         if (overlay.depth[i] >= depth[i]) continue;
         const start = i * 4;
         const alpha = image.data[start + 3] ? overlay.data[start + 3] / 255 : 1;
         for (let j = start; j < start + 3; j++)
            image.data[j] += (overlay.data[j] - image.data[j]) * alpha;
         image.data[start + 3] ||= overlay.data[start + 3];
      }
   }
   return Object.assign(draw, { finish });
}

/**
 * Rasterize the same two shaded triangles per quad as the orthographic GPU preview.
 * @param world Renderable geometry and source atlas for a project or a single block.
 * @param camera Fitted isometric camera.
 * @param width Output image width in pixels.
 * @param height Output image height in pixels.
 * @returns Transparent canvas ready to encode at the requested dimensions.
 */
export function rasterPreview(
   world: Pick<World, 'atlas' | 'chunks'>,
   camera: OrthographicCamera,
   width: number,
   height: number
) {
   const canvas = document.createElement('canvas');
   canvas.width = width;
   canvas.height = height;
   const context = canvas.getContext('2d');
   if (!context) throw new Error('La vista previa necesita un lienzo compatible.');
   const image = context.createImageData(width, height);
   const meshes = world.chunks.root.children.filter((mesh) => mesh instanceof ChunkMesh);
   const pixels = world.chunks.unlit.value ? undefined : world.chunks.table.pixels;
   rasterize(meshes, camera, world.atlas, image, pixels, Infinity, world.chunks.blockLight.value);
   context.putImageData(image, 0, 0);
   return canvas;
}

/**
 * Draw shaded orthographic or perspective quads into a shared depth buffer.
 * @param meshes Visible geometry in draw order.
 * @param camera Camera fitted to the selection.
 * @param atlas Decoded texture sheet and its side length.
 * @param image Cleared RGBA output in screen pixels.
 * @param pixels Optional light table, omitted for unlit previews.
 * @param pixelBudget Limit on candidate pixel tests, unlimited for local gallery previews.
 * @param blockLight Whether to include block emission when sampling the light table.
 * @returns False if the budget was exceeded and the partial frame should be discarded.
 */
export function rasterize(
   meshes: Iterable<MeshData>,
   camera: OrthographicCamera | PerspectiveCamera,
   atlas: Sheet,
   image: Pixels,
   pixels?: Uint8Array,
   pixelBudget = Infinity,
   blockLight = true
) {
   const { width, height } = image;
   const perspective = camera instanceof PerspectiveCamera;
   const draw = rasterizer(atlas, image, pixelBudget, true, perspective ? camera.near : 0);
   const a = new Vector3();
   const u = new Vector3();
   const v = new Vector3();
   const corners = [new Color(), new Color(), new Color(), new Color()] as const;
   const tint = new Color();
   const light = new Color();

   /**
    * Project a vertex into top-left screen coordinates.
    * @param mesh Chunk holding world-space positions.
    * @param index Vertex index.
    * @param point Reused projection target.
    * @returns Nothing.
    */
   function project(mesh: MeshData, index: number, point: Vector3) {
      point.fromArray(mesh.positions, index * 3);
      if (mesh.transform) point.applyMatrix4(mesh.transform);
      if (perspective) {
         point.applyMatrix4(camera.matrixWorldInverse);
         const depth = -point.z;
         point.set(
            (point.x * camera.projectionMatrix.elements[0] + depth) * width * 0.5,
            (depth - point.y * camera.projectionMatrix.elements[5]) * height * 0.5,
            depth
         );
         return;
      }
      point.project(camera);
      point.x = (point.x + 1) * width * 0.5;
      point.y = (1 - point.y) * height * 0.5;
   }

   for (const mesh of meshes) {
      const uv = mesh.geometry.getAttribute('uv');
      const color = mesh.geometry.getAttribute('color');
      for (let i = 0; i < uv.count; i += 4) {
         project(mesh, i, a);
         project(mesh, i + 1, u);
         project(mesh, i + 3, v);
         tint.setRGB(color.getX(i), color.getY(i), color.getZ(i));
         for (let j = 0; j < 4; j++) {
            const corner = corners[j].copy(tint);
            if (!pixels) continue;
            const { lighting } = mesh;
            const index = i + j;
            sample(pixels, blockLight ? lighting.getX(index) : 0, lighting.getY(index), light);
            corner.multiply(light).multiplyScalar(lighting.getZ(index) / 255);
         }
         if (!draw(a, u, v, corners, uv.array, i * 2)) return false;
      }
   }
   draw.finish();
   return true;
}
