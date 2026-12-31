import { PNG } from 'pngjs';

import { type Behavior, pixels } from '../../../shared/behavior.ts';
import { type Cuboid, surface } from '../../../shared/cuboids.ts';
import { type Side, sides } from '../../../shared/faces.ts';
import type { Point } from '../../../shared/types.ts';
import type { GameMotion } from './entity-motion.ts';

type Rect = { u: number; v: number; width: number; height: number };
type Element = { at: Point; size: Point; regions: Partial<Record<Side, Rect>> };

/** Convert a painted prism to Java block model coordinates and normalized atlas UVs.
 * @param box Prism with visible face rectangles.
 * @param canvas Workshop canvas centered on X and Z.
 * @param atlas Square atlas dimension in pixels.
 * @param scale Uniform multiplier for static exports larger than one block.
 * @returns Block model element referencing the palette texture.
 */
export function javaElement(box: Element, canvas: Point, atlas: number, scale = 1) {
   const [x, y, z] = box.at;
   const [w, h, d] = box.size;
   const left = x - canvas[0] / 2,
      back = z - canvas[2] / 2;
   const unit = 16 / atlas;
   const faces: Partial<Record<Side, { texture: string; uv: number[] }>> = {};
   for (const side of sides) {
      const rect = box.regions[side];
      if (!rect) continue;
      const { u, v, width, height } = rect;
      faces[side] = {
         texture: '#palette',
         uv: [u * unit, v * unit, (u + width) * unit, (v + height) * unit],
      };
   }
   return {
      from: [8 + left * scale, y * scale, 8 + back * scale],
      to: [8 + (left + w) * scale, (y + h) * scale, 8 + (back + d) * scale],
      faces,
   };
}
export type EntityMesh = {
   size: Point;
   atlas: number;
   motion?: GameMotion;
   png: Uint8Array;
   boxes: { at: Point; size: Point; faces: Record<Side, Rect> }[];
};

/** Pack distinct surface paintings into a square atlas without subdividing the cuboids.
 * @param boxes Disjoint boxes with a solid fill and optional independent faces.
 * @param palette Effective palette after appearance selection.
 * @param program Separate mutable regions even when their initial colors coincide.
 * @returns One static part per box with face rectangles in native texels.
 */
export function paintedTexture(
   boxes: Cuboid[],
   palette: Record<string, string>,
   program?: Behavior
) {
   const mutable = pixels(program);
   const tiles = new Map<string, Rect & { rows: string[] }>();
   const elements: { at: Point; size: Point; regions: Record<Side, Rect> }[] = [];
   let area = 0,
      longest = 1;
   for (const box of boxes) {
      /** Deduplicate identical face artwork in the atlas.
       * @param side Outward direction for this cuboid.
       * @returns Shared rectangle positioned by the packing pass.
       */
      function region(side: Side): Rect {
         const { width, height, rows } = surface(box, side);
         const pixels = rows ?? Array<string>(height).fill(box.color.repeat(width));
         const key = mutable.some((p) => p.face === side && p.at.every((n, i) => n === box.at[i]))
            ? box.at.join(',') + ':' + side
            : pixels.join('\n');
         let tile = tiles.get(key);
         if (!tile) {
            tile = { u: 0, v: 0, width, height, rows: pixels };
            tiles.set(key, tile);
            area += width * height;
            longest = Math.max(longest, width, height);
         }
         return tile;
      }
      elements.push({
         at: box.at,
         size: box.size,
         regions: {
            north: region('north'),
            south: region('south'),
            up: region('up'),
            down: region('down'),
            east: region('east'),
            west: region('west'),
         },
      });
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

/** Convert a painted creature into rigid parts shared by the runtime adapters.
 * @param size Full canvas dimensions including empty margins.
 * @param boxes Non-overlapping painted cuboids.
 * @param palette Resolved appearance colors.
 * @param program Optional behavior with independently mutable face colors.
 * @returns Atlas and the six native UV rectangles of each part.
 */
export function entityMesh(
   size: Point,
   boxes: Cuboid[],
   palette: Record<string, string>,
   program?: Behavior
): EntityMesh {
   const texture = paintedTexture(boxes, palette, program);
   return {
      size,
      atlas: texture.size,
      png: texture.png,
      boxes: texture.elements.map(({ at, size, regions }) => ({ at, size, faces: regions })),
   };
}
