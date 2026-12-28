import { Color, type OrthographicCamera, Vector3 } from 'three';

import { ChunkMesh } from './chunks.ts';
import type { World } from './world.ts';

type MeshData = Pick<ChunkMesh, 'positions' | 'geometry'>;

/**
 * Rasterize orthographic quads with depth testing, shading only geometry with normals.
 * @param world Renderable geometry and source atlas for a project or a single block.
 * @param camera Fitted isometric camera.
 * @param width Output image width in pixels.
 * @param height Output image height in pixels.
 * @returns Transparent PNG data URL.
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
   const atlas = world.atlas.texture.image;
   if (!context) throw new Error('La vista previa necesita un lienzo compatible.');
   const image = context.createImageData(width, height);
   const meshes = world.chunks.root.children.filter((mesh) => mesh instanceof ChunkMesh);
   rasterize(meshes, camera, atlas, world.atlas.rgba, image);
   context.putImageData(image, 0, 0);
   return canvas.toDataURL('image/png');
}

/**
 * Draw orthographic quads, compositing the nearest translucent surface over opaque geometry.
 * @param meshes Visible geometry in draw order, consumed one region at a time.
 * @param camera Fitted orthographic camera.
 * @param atlas Texture sheet dimensions.
 * @param atlas.width Sheet width in pixels.
 * @param atlas.height Sheet height in pixels.
 * @param source Packed texture sheet in RGBA order.
 * @param image Destination surface.
 * @param image.width Output width in pixels.
 * @param image.height Output height in pixels.
 * @param image.data Cleared row-major RGBA bytes.
 * @param pixelBudget Maximum candidate pixel tests, unlimited for local gallery previews.
 * @returns False if the budget was exceeded and the partial frame should be discarded.
 */
export function rasterize(
   meshes: Iterable<MeshData>,
   camera: OrthographicCamera,
   atlas: { width: number; height: number },
   source: Uint8ClampedArray,
   image: { width: number; height: number; data: Uint8ClampedArray },
   pixelBudget = Infinity
): boolean {
   const { width, height } = image;
   const depth = new Float32Array(width * height).fill(Infinity);
   let overlay: { depth: Float32Array; data: Uint8ClampedArray } | undefined;
   const a = new Vector3();
   const u = new Vector3();
   const v = new Vector3();
   const tint = new Color();

   /**
    * Project a vertex into top-left screen coordinates.
    * @param mesh Chunk holding world-space positions.
    * @param index Vertex index.
    * @param point Reused projection target.
    * @returns Nothing.
    */
   function project(mesh: MeshData, index: number, point: Vector3) {
      point.fromArray(mesh.positions, index * 3).project(camera);
      point.x = (point.x + 1) * width * 0.5;
      point.y = (1 - point.y) * height * 0.5;
   }

   for (const mesh of meshes) {
      const uv = mesh.geometry.getAttribute('uv');
      const normal = mesh.geometry.getAttribute('normal');
      const color = mesh.geometry.getAttribute('color');
      for (let i = 0; i < uv.count; i += 4) {
         project(mesh, i, a);
         project(mesh, i + 1, u);
         project(mesh, i + 3, v);
         u.sub(a);
         v.sub(a);
         const area = u.x * v.y - v.x * u.y;
         if (area >= -1e-6) continue;
         const left = Math.max(0, Math.floor(a.x + Math.min(0, u.x) + Math.min(0, v.x)));
         const right = Math.min(width, Math.ceil(a.x + Math.max(0, u.x) + Math.max(0, v.x)));
         const top = Math.max(0, Math.floor(a.y + Math.min(0, u.y) + Math.min(0, v.y)));
         const bottom = Math.min(height, Math.ceil(a.y + Math.max(0, u.y) + Math.max(0, v.y)));
         if (left >= right || top >= bottom) continue;
         pixelBudget -= (right - left) * (bottom - top);
         if (pixelBudget < 0) return false;
         tint.setRGB(color.getX(i), color.getY(i), color.getZ(i)).convertLinearToSRGB();
         if (normal) tint.multiplyScalar(0.8 + 0.25 * normal.getY(i) + 0.13 * normal.getZ(i));
         const tx = uv.getX(i);
         const ty = uv.getY(i);
         const ux = uv.getX(i + 1) - tx;
         const uy = uv.getY(i + 1) - ty;
         const vx = uv.getX(i + 3) - tx;
         const vy = uv.getY(i + 3) - ty;
         for (let y = top; y < bottom; y++) {
            for (let x = left; x < right; x++) {
               const dx = x + 0.5 - a.x;
               const dy = y + 0.5 - a.y;
               const s = (dx * v.y - dy * v.x) / area;
               const t = (dy * u.x - dx * u.y) / area;
               if (s < 0 || t < 0 || s > 1 || t > 1) continue;
               const z = a.z + s * u.z + t * v.z;
               const pixel = y * width + x;
               if (z >= depth[pixel]) continue;
               const column = Math.floor((tx + s * ux + t * vx) * atlas.width);
               const row = Math.floor((ty + s * uy + t * vy) * atlas.height);
               const texel = (row * atlas.width + column) * 4;
               const alpha = source[texel + 3];
               if (!alpha) continue;
               let target = image.data;
               if (alpha < 255) {
                  overlay ??= {
                     depth: new Float32Array(width * height).fill(Infinity),
                     data: new Uint8ClampedArray(image.data.length),
                  };
                  if (z >= overlay.depth[pixel]) continue;
                  overlay.depth[pixel] = z;
                  target = overlay.data;
               } else depth[pixel] = z;
               target[pixel * 4] = source[texel] * tint.r;
               target[pixel * 4 + 1] = source[texel + 1] * tint.g;
               target[pixel * 4 + 2] = source[texel + 2] * tint.b;
               target[pixel * 4 + 3] = alpha;
            }
         }
      }
   }
   if (overlay) {
      for (let i = 0; i < depth.length; i++) {
         if (overlay.depth[i] >= depth[i]) continue;
         const start = i * 4;
         const alpha = image.data[start + 3] ? overlay.data[start + 3] / 255 : 1;
         for (let j = start; j < start + 3; j++)
            image.data[j] += (overlay.data[j] - image.data[j]) * alpha;
         image.data[start + 3] ||= overlay.data[start + 3];
      }
   }
   return true;
}
