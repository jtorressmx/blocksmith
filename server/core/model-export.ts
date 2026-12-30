import { zipSync } from 'fflate';
import { PNG } from 'pngjs';

import { normals, type Side, sides } from '../../shared/faces.ts';
import type { Appearance, PublishedModel } from '../../shared/model-family.ts';
import type { Point } from '../../shared/types.ts';
import type { Edition } from '../../shared/versions.ts';
import { checkDesign, selectModel } from './model-schema.ts';

type Frame = ReturnType<typeof checkDesign>;
type Part = { at: Point; size: Point; key: string; visible: Side[] };

/** Merge adjacent pixels of one color into disjoint cuboids, dropping buried surfaces.
 * @param frame Final voxel grid with a one-cell empty border.
 * @returns Visible static parts in canvas coordinates.
 */
function* parts(frame: Frame): Generator<Part> {
   const [width, height, depth] = frame.size;
   const used = new Uint8Array(width * height * depth);

   /** Check a whole candidate row before extending a cuboid.
    * @param x First column.
    * @param y Layer height.
    * @param z First depth coordinate.
    * @param w Required run width.
    * @param d Required run depth.
    * @param key Palette symbol of the cuboid.
    * @returns Whether all candidate pixels are unclaimed and match the color.
    */
   function fits(x: number, y: number, z: number, w: number, d: number, key: string) {
      for (let k = z; k < z + d; k++)
         for (let i = x; i < x + w; i++)
            if (used[i + width * (k + depth * y)] || frame.at(i, y, k) !== key) return false;
      return true;
   }

   for (let y = 0; y < height; y++)
      for (let z = 0; z < depth; z++)
         for (let x = 0; x < width; x++) {
            const key = frame.at(x, y, z);
            if (!key || used[x + width * (z + depth * y)]) continue;
            let w = 1,
               h = 1,
               d = 1;
            while (x + w < width && fits(x + w, y, z, 1, 1, key)) w++;
            while (z + d < depth && fits(x, y, z + d, w, 1, key)) d++;
            while (y + h < height && fits(x, y + h, z, w, d, key)) h++;
            const visible = new Set<Side>();
            for (let j = y; j < y + h; j++)
               for (let k = z; k < z + d; k++)
                  for (let i = x; i < x + w; i++) {
                     used[i + width * (k + depth * j)] = 1;
                     for (const side of sides) {
                        const [dx, dy, dz] = normals[side];
                        if (!frame.at(i + dx, j + dy, k + dz)) visible.add(side);
                     }
                  }
            if (visible.size) yield { at: [x, y, z], size: [w, h, d], key, visible: [...visible] };
         }
}

/** Make an opaque atlas with a four-texel gutter around each face sample.
 * @param palette Up to 62 sRGB symbols used by the final model.
 * @returns A PNG and the top-left pixel of each inset square.
 */
function texture(palette: Frame['palette']) {
   const image = new PNG({ width: 128, height: 128 });
   const origins: Record<string, [number, number]> = {};
   const entries = Object.entries(palette);
   for (let index = 0; index < 64; index++) {
      const [key, hex] = entries[index % entries.length];
      const x = (index % 8) * 16;
      const y = Math.floor(index / 8) * 16;
      origins[key] ??= [x + 4, y + 4];
      const rgba = Number.parseInt(hex.slice(1) + 'ff', 16);
      for (let row = y; row < y + 16; row++)
         for (let column = x; column < x + 16; column++)
            image.data.writeUInt32BE(rgba, (row * image.width + column) * 4);
   }
   return { origins, png: PNG.sync.write(image) };
}

/** Package only an edition's static geometry and unshaded texture, without game registration.
 * @param model Reviewed public revision.
 * @param edition Java block/item model or Bedrock geometry.
 * @param selection Optional local appearance, defaulting to the original base resource.
 * @returns ZIP bytes, appearance IDs, resource paths, identifier and pixel scale.
 */
export function modelArchive(model: PublishedModel, edition: Edition, selection?: Appearance) {
   const { design, variant, state } = selectModel(model, selection);
   const frame = checkDesign(design);
   const { origins, png } = texture(frame.palette);
   const [width, height, depth] = frame.size;
   const java = edition === 'java';
   const scale = java ? Math.min(1, 16 / Math.max(width, height, depth)) : 1;
   const suffix =
      variant && state && !state.variantId
         ? '_pair_' + variant.id.length + '_' + variant.id + '_' + state.id
         : state
           ? '_state_' + state.id
           : variant
             ? '_variant_' + variant.id
             : '';
   const key = 'model_' + model.id.replaceAll('-', '') + suffix;
   const resource = 'blocksmith:block/' + key;
   const identifier = java ? resource : 'geometry.blocksmith.' + key;
   const geometryPath = java
      ? 'assets/blocksmith/models/block/' + key + '.json'
      : 'models/entity/' + key + '.geo.json';
   const texturePath = java
      ? 'assets/blocksmith/textures/block/' + key + '.png'
      : 'textures/entity/' + key + '.png';
   const elements = [];
   for (const {
      at: [x, y, z],
      size,
      key,
      visible,
   } of parts(frame)) {
      const [u, v] = origins[key];
      const face = java
         ? { texture: '#palette', uv: [u / 8, v / 8, u / 8 + 1, v / 8 + 1] }
         : { uv: [u, v], uv_size: [8, 8] };
      const faces: Partial<Record<Side, typeof face>> = {};
      for (const side of visible) faces[side] = face;
      const left = x - width / 2,
         back = z - depth / 2;
      if (java) {
         const [w, h, d] = size;
         elements.push({
            from: [8 + left * scale, y * scale, 8 + back * scale],
            to: [8 + (left + w) * scale, (y + h) * scale, 8 + (back + d) * scale],
            faces,
         });
      } else elements.push({ origin: [left, y, back], size, uv: faces });
   }
   const geometry = java
      ? { textures: { palette: resource, particle: resource }, elements }
      : {
           format_version: '1.12.0',
           'minecraft:geometry': [
              {
                 description: {
                    identifier,
                    texture_width: 128,
                    texture_height: 128,
                    visible_bounds_width: Math.ceil(Math.hypot(width, depth) / 16),
                    visible_bounds_height: Math.ceil(height / 16),
                    visible_bounds_offset: [0, height / 32, 0],
                 },
                 bones: [{ name: 'root', pivot: [0, 0, 0], cubes: elements }],
              },
           ],
        };
   const bytes = Buffer.from(
      zipSync({
         [geometryPath]: Buffer.from(JSON.stringify(geometry)),
         [texturePath]: png,
      })
   );
   return {
      bytes,
      geometryPath,
      texturePath,
      identifier,
      scale,
      variantId: variant?.id ?? 'base',
      stateId: state?.id,
   };
}
