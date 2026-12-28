import { Color, type OrthographicCamera, Vector3 } from 'three';

import type { Atlas } from './atlas.ts';
import { ChunkMesh } from './chunks.ts';
import type { World } from './world.ts';

/**
 * Share a depth buffer and the atlas between projected quads of one image.
 * @param atlas Packed block sprites with their decoded texels.
 * @param image Transparent destination in screen pixels.
 * @returns A painter for projected corners, color and interleaved atlas UVs.
 */
export function rasterizer(atlas: Atlas, image: ImageData) {
   const { width, height } = image;
   const source = atlas.rgba;
   const texture = atlas.texture.image;
   const depth = new Float32Array(width * height).fill(Infinity);
   const u = new Vector3();
   const v = new Vector3();

   /**
    * Paint an orthographic parallelogram while skipping hidden and transparent texels.
    * @param a First vertex in pixels with depth increasing away from the viewer.
    * @param b Second vertex in the same frame.
    * @param d Fourth vertex in the same frame.
    * @param tint Color multiplier in sRGB.
    * @param uv Normalized UV pairs in quad order.
    * @param offset First component of this quad in the UV buffer.
    * @returns Nothing.
    */
   return function draw(
      a: Vector3,
      b: Vector3,
      d: Vector3,
      tint: Color,
      uv: ArrayLike<number>,
      offset = 0
   ) {
      u.subVectors(b, a);
      v.subVectors(d, a);
      const area = u.x * v.y - v.x * u.y;
      if (area >= -1e-6) return;
      const left = Math.max(0, Math.floor(a.x + Math.min(0, u.x) + Math.min(0, v.x)));
      const right = Math.min(width, Math.ceil(a.x + Math.max(0, u.x) + Math.max(0, v.x)));
      const top = Math.max(0, Math.floor(a.y + Math.min(0, u.y) + Math.min(0, v.y)));
      const bottom = Math.min(height, Math.ceil(a.y + Math.max(0, u.y) + Math.max(0, v.y)));
      const tx = uv[offset];
      const ty = uv[offset + 1];
      const ux = uv[offset + 2] - tx;
      const uy = uv[offset + 3] - ty;
      const vx = uv[offset + 6] - tx;
      const vy = uv[offset + 7] - ty;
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
            const column = Math.floor((tx + s * ux + t * vx) * texture.width);
            const row = Math.floor((ty + s * uy + t * vy) * texture.height);
            const texel = (row * texture.width + column) * 4;
            if (!source[texel + 3]) continue;
            depth[pixel] = z;
            image.data[pixel * 4] = source[texel] * tint.r;
            image.data[pixel * 4 + 1] = source[texel + 1] * tint.g;
            image.data[pixel * 4 + 2] = source[texel + 2] * tint.b;
            image.data[pixel * 4 + 3] = source[texel + 3];
         }
      }
   };
}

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
   if (!context) throw new Error('La vista previa necesita un lienzo compatible.');
   const image = context.createImageData(width, height);
   const draw = rasterizer(world.atlas, image);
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
   function project(mesh: ChunkMesh, index: number, point: Vector3) {
      point.fromArray(mesh.positions, index * 3).project(camera);
      point.x = (point.x + 1) * width * 0.5;
      point.y = (1 - point.y) * height * 0.5;
   }

   for (const mesh of world.chunks.root.children) {
      if (!(mesh instanceof ChunkMesh)) continue;
      const uv = mesh.geometry.getAttribute('uv');
      const normal = mesh.geometry.getAttribute('normal');
      const color = mesh.geometry.getAttribute('color');
      for (let i = 0; i < uv.count; i += 4) {
         project(mesh, i, a);
         project(mesh, i + 1, u);
         project(mesh, i + 3, v);
         tint.setRGB(color.getX(i), color.getY(i), color.getZ(i)).convertLinearToSRGB();
         if (normal) tint.multiplyScalar(0.8 + 0.25 * normal.getY(i) + 0.13 * normal.getZ(i));
         draw(a, u, v, tint, uv.array, i * 2);
      }
   }
   context.putImageData(image, 0, 0);
   return canvas.toDataURL('image/png');
}
