import { zipSync } from 'fflate';
import { PNG } from 'pngjs';

import { type Cuboid, surface } from '../../../shared/cuboids.ts';
import { normals, type Side, sides } from '../../../shared/faces.ts';
import type { Appearance, PublishedModel } from '../../../shared/model-family.ts';
import type { Point } from '../../../shared/types.ts';
import type { Edition } from '../../../shared/versions.ts';
import { checkDesign, selectModel } from './model-schema.ts';

type Frame = ReturnType<typeof checkDesign>;
type Rect = { u: number; v: number; width: number; height: number };
type Part = { at: Point; size: Point; regions: Partial<Record<Side, Rect>> };

/** Merge adjacent pixels of one color into disjoint cuboids, dropping buried surfaces.
 * @param frame Final voxel grid with a one-cell empty border.
 * @param origins Inset sample locations on the palette atlas.
 * @returns Visible static parts in canvas coordinates.
 */
function* parts(frame: Frame, origins: Record<string, [number, number]>): Generator<Part> {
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
            if (!visible.size) continue;
            const [u, v] = origins[key];
            const regions: Part['regions'] = {};
            for (const side of visible) regions[side] = { u, v, width: 8, height: 8 };
            yield { at: [x, y, z], size: [w, h, d], regions };
         }
}

/** Pack distinct surface paintings into a square atlas without subdividing the cuboids.
 * @param boxes Disjoint boxes with a solid fill and optional independent faces.
 * @param palette Effective palette after appearance selection.
 * @returns One static part per box with face rectangles in native texels.
 */
function paintedTexture(boxes: Cuboid[], palette: Frame['palette']) {
   const tiles = new Map<string, Rect & { rows: string[] }>();
   const elements: Part[] = [];
   let area = 0,
      longest = 1;
   for (const box of boxes) {
      const regions: Part['regions'] = {};
      for (const side of sides) {
         const { width, height, rows } = surface(box, side);
         const pixels = rows ?? Array<string>(height).fill(box.color.repeat(width));
         const key = pixels.join('\n');
         let tile = tiles.get(key);
         if (!tile) {
            tile = { u: 0, v: 0, width, height, rows: pixels };
            tiles.set(key, tile);
            area += width * height;
            longest = Math.max(longest, width, height);
         }
         regions[side] = tile;
      }
      elements.push({ at: box.at, size: box.size, regions });
   }
   const ordered = [...tiles.values()].sort((a, b) => b.height - a.height);
   let size = 2 ** Math.ceil(Math.log2(Math.max(16, longest, Math.sqrt(area))));
   for (;;) {
      let x = 0,
         y = 0,
         line = 0;
      for (const tile of ordered) {
         if (x + tile.width > size) {
            x = 0;
            y += line;
            line = 0;
         }
         tile.u = x;
         tile.v = y;
         x += tile.width;
         line = Math.max(line, tile.height);
      }
      if (y + line <= size) break;
      size *= 2;
   }
   const image = new PNG({ width: size, height: size });
   for (const { u, v, rows } of ordered)
      for (const [y, row] of rows.entries())
         for (let x = 0; x < row.length; x++)
            image.data.writeUInt32BE(
               Number.parseInt(palette[row[x]].slice(1) + 'ff', 16),
               ((v + y) * size + u + x) * 4
            );
   return { elements, size, png: PNG.sync.write(image) };
}

/** Use painted faces when present, otherwise sample an inset square per voxel color.
 * @param frame Validated rest grid and effective palette.
 * @returns Texture bytes, atlas dimension and matching static parts.
 */
function texture(frame: Frame) {
   if (frame.cuboids) return paintedTexture(frame.cuboids, frame.palette);
   const { palette } = frame;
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
   return { elements: parts(frame, origins), size: image.width, png: PNG.sync.write(image) };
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
   const { elements: boxes, size: atlas, png } = texture(frame);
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
      regions,
   } of boxes) {
      const faces: Partial<Record<Side, { uv: number[]; texture?: string; uv_size?: number[] }>> =
         {};
      for (const side of sides) {
         const rect = regions[side];
         if (!rect) continue;
         const { u, v, width: w, height: h } = rect;
         const unit = 16 / atlas;
         faces[side] = java
            ? { texture: '#palette', uv: [u * unit, v * unit, (u + w) * unit, (v + h) * unit] }
            : { uv: [u, v], uv_size: [w, h] };
      }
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
                    texture_width: atlas,
                    texture_height: atlas,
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
