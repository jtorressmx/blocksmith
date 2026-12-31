import { type Behavior, pixels } from '../../../shared/behavior.ts';
import { blockLevels } from '../../../shared/block-mod.ts';
import type { Cuboid } from '../../../shared/cuboids.ts';
import { sides, type Side } from '../../../shared/faces.ts';
import type { Structure } from '../../../shared/model-parts.ts';
import type { Point } from '../../../shared/types.ts';
import { entityMesh } from './entity-mesh.ts';
import { json } from './pack.ts';

type Fragment = {
   from: Point;
   to: Point;
   faces: Partial<Record<Side, { texture: string; uv: number[] }>>;
};

/** Split painted cuboids at cell boundaries without creating artificial cut faces.
 * @param size Original model canvas.
 * @param boxes Validated geometry in pixels relative to the base.
 * @param palette Effective appearance colors.
 * @param program State and face switches.
 * @param structure Resolved part selections.
 * @returns Shared atlas, native cell models and a scaled inventory view.
 */
export function blockMesh(
   size: Point,
   boxes: Cuboid[],
   palette: Record<string, string>,
   program: Behavior,
   structure?: Structure
) {
   const mesh = entityMesh(size, boxes, palette, program);
   const levels = blockLevels(boxes);
   const sections = Array.from({ length: levels }, () => Array<Fragment>());
   const item: Fragment[] = [];
   const unit = 16 / mesh.atlas;
   const scale = Math.min(1, 16 / size[1]);
   for (const {
      at: [x, y, z],
      size: [w, h, d],
      faces,
   } of mesh.boxes) {
      /** Crop UV rows to the fragment's height, retaining outward face orientation.
       * @param bottom First included pixel above the base.
       * @param top Exclusive upper pixel boundary above the base.
       * @returns Original atlas rectangles for the visible part of each face.
       */
      function clipped(bottom: number, top: number) {
         const result: Fragment['faces'] = {};
         for (const side of sides) {
            if ((side === 'up' && top !== y + h) || (side === 'down' && bottom !== y)) continue;
            const { u, v, width, height } = faces[side];
            const vertical = side !== 'up' && side !== 'down';
            const first = v + (vertical ? y + h - top : 0);
            const last = v + height - (vertical ? bottom - y : 0);
            result[side] = {
               texture: '#palette',
               uv: [u * unit, first * unit, (u + width) * unit, last * unit],
            };
         }
         return result;
      }
      item.push({
         from: [8 + (x - 8) * scale, y * scale, 8 + (z - 8) * scale],
         to: [8 + (x + w - 8) * scale, (y + h) * scale, 8 + (z + d - 8) * scale],
         faces: clipped(y, y + h),
      });
      for (let i = Math.floor(y / 16); i * 16 < y + h; i++) {
         const base = i * 16,
            bottom = Math.max(y, base),
            top = Math.min(y + h, base + 16);
         sections[i].push({
            from: [x, bottom - base, z],
            to: [x + w, top - base, z + d],
            faces: clipped(bottom, top),
         });
      }
   }
   return { mesh, sections, item, boxes, structure };
}

export type BlockMesh = ReturnType<typeof blockMesh>;

/** Package one model per level with matching texture variants and an inventory overview.
 * @param shape Geometry used by the collision generator.
 * @param namespace Registry namespace.
 * @param path Block path.
 * @param program Validated texture switches for this block.
 * @returns Blockstate variants, model JSON and a non-destructive manual test function.
 */
export function columnModels(shape: BlockMesh, namespace: string, path: string, program: Behavior) {
   const assets = 'assets/' + namespace + '/';
   const root = namespace + ':block/' + path;
   const files: Record<string, Uint8Array> = {};
   const variants: Record<string, { model: string }> = {};
   const count = 1 << pixels(program).length;
   for (const [index, elements] of shape.sections.entries()) {
      const part = shape.sections.length > 1 ? '_level_' + index : '';
      for (let mask = 0; mask < count; mask++) {
         const suffix = mask ? '_' + mask : '';
         const palette = root + suffix;
         const key = [
            ...(part ? ['section=' + index] : []),
            ...(count > 1 ? ['paint=' + mask] : []),
         ].join(',');
         variants[key] = { model: root + part + suffix };
         files[assets + 'models/block/' + path + part + suffix + '.json'] = json(
            mask
               ? { parent: root + part, textures: { palette, particle: palette } }
               : { textures: { palette, particle: palette }, elements }
         );
      }
   }
   files[assets + 'blockstates/' + path + '.json'] = json({ variants });
   files[assets + 'models/item/' + path + '.json'] = json({
      parent: 'minecraft:block/block',
      textures: { palette: root, particle: root },
      elements: shape.item,
   });
   files[assets + 'textures/block/' + path + '.png'] = shape.mesh.png;
   files['data/' + namespace + '/function/test.mcfunction'] = Buffer.from(
      'give @s ' + namespace + ':' + path + '\n'
   );
   return files;
}
