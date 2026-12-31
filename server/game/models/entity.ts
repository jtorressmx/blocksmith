import type { Entity, Model, Point } from '../../../shared/types.ts';
import { UserError } from '../../core/limits.ts';
import { corners, mapping } from './faces.ts';
import { resources } from '../resources/resources.ts';
import { displayedItem } from './items.ts';
import { shape, sides, type Side } from './shapes.ts';
import { skins, villagerLayer, woolLayers } from '../resources/skins.ts';
import { pixels, resolveKey } from '../resources/texture.ts';

/** Build a stationary, south-facing figure in block units using the local skin layout.
 * @param version Java or Bedrock project release selecting local artwork and stand arms.
 * @param id Supported decorative species or Java frame.
 * @param item Bare identifier of the item displayed in a frame.
 * @returns Textured parts relative to the feet, without voxel occupancy.
 */
export function entityModel(version: string, id: Entity['id'], item?: string): Model {
   const assets = resources(version);
   const model: Model = { faces: [], collision: [], opaque: false, emission: 0, filter: 0 };
   if (id === 'item_frame' || id === 'glow_item_frame') {
      if (assets.bedrock) throw new UserError('Los marcos de entidad requieren la edición Java.');
      const source = shape(assets, 'block/' + id);
      for (const element of source.elements) {
         for (const side of sides) {
            const surface = element.faces[side];
            if (!surface) continue;
            const sprite = resolveKey(assets, source.textures, surface.texture);
            if (!sprite) continue;
            const points = corners(side, element.from, element.to);
            model.faces.push({
               vertices: points.map(([x, y, z]): Point => [
                  (8 - x) / 16,
                  (y - 8) / 16,
                  (15.5 - z) / 16,
               ]),
               uv: mapping(surface, side, points).map(([u, v]) => [u / 16, v / 16]),
               texture: sprite,
               ambientOcclusion: false,
               light: id === 'glow_item_frame' ? 15 : 0,
            });
         }
      }
      if (!model.faces.length) throw new UserError('El marco no está disponible en esta versión.');
      if (item) model.faces.push(...displayedItem(assets, item, id === 'glow_item_frame'));
      return model;
   }
   if (item) throw new UserError('Solo puedes mostrar objetos en marcos.');

   const skin = skins[id].map((name) => 'entity/' + name).find((name) => pixels(assets, name));
   const sheet = skin && pixels(assets, skin);
   const header =
      sheet && sheet.length >= 24
         ? new DataView(sheet.buffer, sheet.byteOffset, sheet.byteLength)
         : undefined;
   const width = id === 'iron_golem' ? 128 : id === 'fox' ? 48 : 64;
   const height =
      header && header.getUint32(16) && header.getUint32(20)
         ? (width * header.getUint32(20)) / header.getUint32(16)
         : width;
   const fallback =
      id === 'minecart' || id === 'iron_golem'
         ? 'iron_block'
         : id === 'bee'
           ? 'yellow_wool'
           : id === 'horse' || id === 'rabbit'
             ? 'brown_wool'
             : id === 'fox'
               ? 'orange_wool'
               : 'white_wool';

   /** Unwrap an upright or horizontal cuboid from the standard Java skin net.
    * @param center Part center in sixteenths relative to the feet.
    * @param size Skin dimensions before rotating a horizontal body.
    * @param u Left edge of the unfolded part in pixels.
    * @param v Top edge of the unfolded part in pixels.
    * @param horizontal Rotate the body so its top points toward the head.
    * @param inflate Expand all six faces without stretching the source rectangle.
    * @param texture Alternate skin layer, defaulting to the species skin.
    * @returns Nothing.
    */
   function part(
      center: Point,
      size: Point,
      u: number,
      v: number,
      horizontal = false,
      inflate = 0,
      texture = skin
   ) {
      const [w, h, d] = size;
      const from: Point = [-w / 2 - inflate, -h / 2 - inflate, -d / 2 - inflate];
      const to: Point = [-from[0], -from[1], -from[2]];
      const rects: Record<Side, [number, number, number, number]> = {
         south: [d, d, w, h],
         north: [2 * d + w, d, w, h],
         west: [0, d, d, h],
         east: [d + w, d, d, h],
         up: [d, 0, w, d],
         down: [d + w, 0, w, d],
      };
      for (const side of sides) {
         const vertices = corners(side, from, to).map(([x, y, z]): Point => [
            (center[0] + x) / 16,
            (center[1] + (horizontal ? -z : y)) / 16,
            (center[2] + (horizontal ? y : z)) / 16,
         ]);
         const [a, b, span, depth] = rects[side];
         const l = (a + u) / width,
            r = (a + u + span) / width,
            t = (b + v) / height,
            bottom = (b + v + depth) / height;
         model.faces.push({
            vertices,
            texture:
               texture ??
               (id === 'armor_stand' ? (w === 12 ? 'smooth_stone' : 'oak_planks') : fallback),
            uv: texture?.startsWith('entity/')
               ? [
                    [l, t],
                    [l, bottom],
                    [r, bottom],
                    [r, t],
                 ]
               : [
                    [0, 0],
                    [0, 1],
                    [1, 1],
                    [1, 0],
                 ],
            ambientOcclusion: false,
         });
      }
   }

   if (id === 'armor_stand') {
      part([0, 0.5, 0], [12, 1, 12], 0, 32);
      part([0, 12, 0], [8, 2, 2], 0, 48);
      part([0, 22.5, 0], [12, 3, 3], 0, 26);
      part([0, 27.5, 0], [2, 7, 2], 0, 0);
      for (const s of [-1, 1]) {
         part([2 * s, 6, 0], [2, 11, 2], s < 0 ? 8 : 40, s < 0 ? 0 : 16);
         part([2 * s, 17.5, 0], [2, 7, 2], s < 0 ? 16 : 48, s < 0 ? 0 : 16);
         if (assets.bedrock) part([6 * s, 18, 0], [2, 12, 2], s < 0 ? 24 : 32, s < 0 ? 0 : 16);
      }
   } else if (id === 'minecart') {
      part([0, 1, 0], [16, 12, 2], 0, 10, true);
      for (const s of [-1, 1]) {
         part([0, 5, 6 * s], [16, 8, 2], 0, 18);
         part([8 * s, 5, 0], [2, 8, 12], 0, 0);
      }
   } else if (id === 'iron_golem') {
      part([0, 38, 2], [8, 10, 8], 0, 0);
      part([0, 35, 7], [2, 4, 2], 24, 0);
      part([0, 28, 0], [18, 12, 11], 0, 40);
      part([0, 20, 0], [9, 5, 6], 0, 70);
      for (const s of [-1, 1]) {
         part([4 * s, 9, 0], [6, 18, 5], s < 0 ? 60 : 37, 0);
         part([10 * s, 19, 0], [4, 30, 6], 60, s < 0 ? 21 : 58);
      }
   } else if (id === 'bee') {
      part([0, 5, 0], [7, 7, 10], 0, 0);
      for (const s of [-1, 1]) {
         part([2 * s, 9, 4], [1, 3, 1], 0, 10);
         part([5 * s, 8, 0], [8, 0.25, 5], 0, 18);
         for (const z of [-3, 0, 3]) part([2 * s, 1, z], [1, 2, 1], 0, 14);
      }
   } else if (id === 'snow_golem') {
      part([0, 6, 0], [12, 12, 12], 0, 36);
      part([0, 16, 0], [10, 10, 10], 0, 16);
      part(
         [0, 25, 0],
         [10, 10, 10],
         0,
         0,
         false,
         0,
         pixels(assets, 'pumpkin_side') ? 'pumpkin_side' : 'pumpkin'
      );
      const front = model.faces.findLast((face) => face.vertices.every((p) => p[2] === 5 / 16));
      if (front && pixels(assets, 'carved_pumpkin')) front.texture = 'carved_pumpkin';
      for (const s of [-1, 1]) part([9 * s, 17, 0], [9, 1, 1], 0, 0, false, 0, 'spruce_planks');
   } else if (id === 'horse') {
      part([0, 17, 0], [10, 10, 22], 0, 32);
      part([0, 23, 9], [4, 12, 7], 0, 35);
      part([0, 28, 12], [6, 5, 7], 0, 13);
      part([0, 25.5, 16], [4, 5, 5], 0, 25);
      part([0, 15, -13], [3, 13, 4], 42, 36);
      for (const s of [-1, 1]) {
         part([2 * s, 31, 11], [2, 3, 1], 19, 16);
         for (const z of [-8, 8]) part([3 * s, 6, z], [4, 12, 4], 48, 21);
      }
   } else if (id === 'goat') {
      part([0, 11, 0], [9, 11, 16], 1, 1);
      part([0, 16, 8], [5, 7, 6], 38, 50);
      part([0, 14, 12], [4, 3, 4], 41, 52);
      for (const s of [-1, 1]) {
         part([2 * s, 21, 7], [2, 6, 2], 12, 55);
         for (const z of [-5, 5]) part([3 * s, 4, z], [3, 8, 3], 49, 2);
      }
   } else if (id === 'rabbit' && height === 64) {
      part([0, 5, 0], [8, 6, 10], 0, 0);
      part([0, 8, 5], [5, 5, 5], 0, 16);
      part([0, 5, -5], [3, 3, 3], 22, 18);
      for (const s of [-1, 1]) {
         part([1.5 * s, 13, 5], [2, 5, 1], s < 0 ? 26 : 32, 0);
         part([2 * s, 2, 3], [2, 4, 2], s < 0 ? 36 : 44, 18);
         part([3 * s, 3, -3], [4, 4, 4], 20, 16);
         part([3 * s, 0.5, -2], [2, 1, 6], s < 0 ? 20 : 36, 24);
      }
   } else if (id === 'rabbit') {
      part([0, 4, 0], [6, 5, 10], 0, 0);
      part([0, 8, 5], [5, 4, 5], 32, 0);
      part([0, 4, -6], [3, 3, 3], 52, 6);
      for (const s of [-1, 1]) {
         part([1.5 * s, 12, 5], [2, 5, 1], 52, 0);
         part([2 * s, 2, 3], [2, 4, 2], 8, 15);
         part([2 * s, 2, -3], [2, 4, 5], 30, 15);
      }
   } else if (id === 'fox') {
      part([0, 8, 0], [6, 11, 6], 24, 15, true);
      part([0, 11, 7], [8, 6, 6], 1, 5);
      part([0, 9, 11], [4, 2, 3], 6, 18);
      part([0, 8, -9], [4, 9, 5], 30, 0, true);
      for (const s of [-1, 1]) {
         part([3 * s, 15, 6], [2, 2, 1], s < 0 ? 8 : 15, 1);
         for (const z of [-4, 4]) part([2 * s, 3, z], [2, 6, 2], 4, 24);
      }
   } else if (id === 'wolf') {
      part([0, 10, -1], [6, 9, 6], 18, 14, true);
      part([0, 10, 4], [8, 6, 7], 21, 0, true);
      part([0, 13, 8], [6, 6, 4], 0, 0);
      part([0, 12, 12], [3, 3, 4], 0, 10);
      part([0, 8, -7], [2, 8, 2], 9, 18);
      for (const s of [-1, 1]) {
         part([2 * s, 17, 8], [2, 2, 1], 16, 14);
         for (const z of [-4, 5]) part([2 * s, 4, z], [2, 8, 2], 0, 18);
      }
   } else if (id === 'villager') {
      part([0, 29, 0], [8, 10, 8], 0, 0);
      part([0, 26, 5], [2, 4, 2], 24, 0);
      part([0, 18, 0], [8, 12, 6], 16, 20);
      const robe = 'entity/' + villagerLayer;
      if (pixels(assets, robe)) part([0, 15, 0], [8, 18, 6], 0, 38, false, 0.45, robe);
      for (const s of [-1, 1]) {
         part([2 * s, 6, 0], [4, 12, 4], 0, 22);
         part([6 * s, 18, 2], [4, 8, 4], 44, 22);
      }
      part([0, 16, 5], [8, 4, 4], 40, 38);
   } else if (id === 'chicken') {
      part([0, 9, 0], [6, 8, 6], 0, 9, true);
      part([0, 14, 4], [4, 6, 3], 0, 0);
      part([0, 13, 6.5], [4, 2, 2], 14, 0);
      part([0, 11, 6], [2, 2, 2], 14, 4);
      for (const s of [-1, 1]) {
         part([4 * s, 9, 0], [2, 4, 6], 24, 13);
         part([1.5 * s, 2.5, 0.5], [1, 5, 1], 30, 16);
         part([1.5 * s, 0.5, 1.5], [3, 1, 3], 26, 19);
      }
   } else if (id === 'cat') {
      part([0, 7, 0], [4, 16, 6], 20, 0, true);
      part([0, 10, 8], [5, 4, 5], 0, 0);
      part([0, 9, 11], [3, 2, 2], 0, 24);
      for (const s of [-1, 1]) {
         part([1.5 * s, 12, 7], [1, 1, 2], 0, 10);
         part([1.2 * s, 4, 5], [2, 8, 2], 40, 0);
         part([1.2 * s, 5, -5], [2, 10, 2], 8, 13);
      }
      part([0, 11, -8], [1, 8, 1], 0, 15);
      part([0, 18, -8], [1, 8, 1], 4, 15);
   } else {
      const pig = id === 'pig',
         cow = id === 'cow';
      const leg = pig ? 6 : 12;
      const body: Point = cow ? [12, 18, 10] : pig ? [10, 16, 8] : [8, 16, 6];
      const wool =
         id === 'sheep'
            ? woolLayers.map((name) => 'entity/' + name).find((name) => pixels(assets, name))
            : undefined;
      part([0, leg + 3, 0], body, cow ? 18 : 28, cow ? 4 : 8, true);
      if (wool) part([0, leg + 3, 0], body, 28, 8, true, 1.75, wool);
      if (cow) {
         part([0, 19, 11], [8, 8, 6], 0, 0);
         for (const s of [-1, 1]) part([4.5 * s, 23, 10], [1, 3, 1], 22, 0);
         part([0, 9.5, -5], [4, 6, 1], 52, 0, true);
      } else if (pig) {
         part([0, 10, 10], [8, 8, 8], 0, 0);
         part([0, 9, 14.5], [4, 3, 1], 16, 16);
      } else {
         part([0, 18, 10], [6, 6, 8], 0, 0);
         if (wool) part([0, 18, 8.5], [6, 6, 6], 0, 0, false, 0.6, wool);
      }
      for (const x of [-3, 3])
         for (const z of [-5, 5]) {
            part([x, leg / 2, z], [4, leg, 4], 0, 16);
            if (wool) part([x, 9, z], [4, 6, 4], 0, 16, false, 0.5, wool);
         }
   }
   return model;
}
