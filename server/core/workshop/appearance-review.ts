import { PNG } from 'pngjs';

import { type Cuboid, surfacePaint } from '../../../shared/cuboids.ts';
import type { Sketch } from '../../../shared/model-plan.ts';
import type { VoxelDesign } from '../../../shared/voxels.ts';
import { UserError } from '../limits.ts';
import { type Sample, stamp, textureMetrics } from './material-review.ts';
import { checkDesign } from './model-schema.ts';

/** Extrude a 16px inventory sprite into textured one-pixel strips without filling transparent gaps.
 * @param art Original top-down rows and opaque colors. Dots are transparent.
 * @returns Ordinary editable Minecraft cuboids, at most eight runs per row.
 */
export function spriteDesign(art: Sketch): VoxelDesign {
   if (art.rows.length !== 16 || art.rows.some((r) => r.length !== 16))
      throw new UserError('Dibuja el objeto en 16 filas de 16 píxeles.');
   const cuboids: Cuboid[] = [];
   for (const [y, row] of art.rows.entries()) {
      for (const match of row.matchAll(/[^.]+/g)) {
         const line = match[0];
         cuboids.push({
            at: [match.index, 15 - y, 0],
            size: [line.length, 1, 1],
            color: line[0],
            faces: {
               south: [line],
               north: [[...line].reverse().join('')],
               up: [line],
               down: [line],
               east: [line[line.length - 1]],
            },
         });
      }
   }
   if (!cuboids.length) throw new UserError('El objeto debe tener píxeles visibles.');
   return { size: [16, 16, 1], palette: art.palette, cuboids };
}

/** Project front and right faces with paint in rest coordinates.
 * @param design Effective colored geometry for this selection.
 * @returns Native orthographic images plus occupied bounds and floor offset.
 */
export function projections(design: VoxelDesign) {
   const frame = checkDesign(design);
   const [w, h, d] = frame.size;
   const front = new PNG({ width: w, height: h }),
      right = new PNG({ width: d, height: h });
   const paint = surfacePaint(frame.cuboids ?? [], frame.size);
   let minX = w,
      minY = h,
      minZ = d,
      maxX = 0,
      maxY = 0,
      maxZ = 0;
   for (let y = 0; y < h; y++)
      for (let z = 0; z < d; z++)
         for (let x = 0; x < w; x++) {
            const base = frame.at(x, y, z);
            if (!base) continue;
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            minZ = Math.min(minZ, z);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
            maxZ = Math.max(maxZ, z);
            for (const side of ['south', 'east'] as const) {
               const code = paint(side, x, y, z);
               const color = frame.palette[code ? String.fromCharCode(code) : base];
               const target = side === 'south' ? front : right;
               const col = side === 'south' ? x : d - 1 - z;
               target.data.writeUInt32BE(
                  Number.parseInt(color.slice(1) + 'ff', 16),
                  4 * ((h - 1 - y) * target.width + col)
               );
            }
         }
   return {
      front,
      right,
      occupied: [maxX - minX + 1, maxY - minY + 1, maxZ - minZ + 1],
      extent: {
         x: Math.max(w / 2 - minX, maxX + 1 - w / 2),
         z: Math.max(d / 2 - minZ, maxZ + 1 - d / 2),
         top: maxY + 1,
      },
      floorGap: minY,
   };
}

/** Compare occupied pixels at equal height, ignoring palette, margins and absolute size.
 * @param a First projection at rest.
 * @param b Second projection at rest.
 * @returns Intersection over union in percent for each view.
 */
export function silhouetteOverlap(
   a: ReturnType<typeof projections>,
   b: ReturnType<typeof projections>
) {
   const span = Math.max(4, ...[a, b].map(({ occupied: [w, h, d] }) => Math.max(w, d) / h));
   const unit = span / 128;
   /** Sample the occupied rectangle with preserved aspect ratio and a shared baseline.
    * @param view Front or side projection.
    * @param height Occupied height in model pixels.
    * @param floorGap Empty rows below the lowest occupied pixel.
    * @returns Centered pixel positions at a common height of 32.
    */
   function mask(view: PNG, height: number, floorGap: number) {
      let left = view.width,
         right = 0;
      for (let i = 0; i < view.width * view.height; i++) {
         if (!view.data[4 * i + 3]) continue;
         left = Math.min(left, i % view.width);
         right = Math.max(right, i % view.width);
      }
      const width = right - left + 1;
      const pixels = new Set<number>();
      const half = Math.min(64, Math.ceil(width / (2 * height * unit)));
      for (let y = 0; y < 32; y++) {
         const row = view.height - floorGap - height + Math.floor(((y + 0.5) * height) / 32);
         for (let x = -half; x < half; x++) {
            const col = left + Math.floor(width / 2 + (x + 0.5) * height * unit);
            if (col >= left && col <= right && view.data[4 * (row * view.width + col) + 3])
               pixels.add(y * 128 + x);
         }
      }
      return pixels;
   }
   /** Compare one orthographic axis.
    * @param side Shared projection direction.
    * @returns Rounded overlap or zero for unsampled outlines.
    */
   function overlap(side: 'front' | 'right') {
      const first = mask(a[side], a.occupied[1], a.floorGap);
      const second = mask(b[side], b.occupied[1], b.floorGap);
      let common = 0;
      for (const pixel of first) if (second.has(pixel)) common++;
      return Math.round((100 * common) / Math.max(1, first.size + second.size - common));
   }
   return { front: overlap('front'), right: overlap('right') };
}

/** Fill a rectangular region on a review panel.
 * @param png Destination image.
 * @param x Left edge.
 * @param y Top edge.
 * @param width Rectangle width.
 * @param height Rectangle height.
 * @param rgba Packed opaque color.
 * @returns Nothing.
 */
function panel(png: PNG, x: number, y: number, width: number, height: number, rgba: number) {
   for (let v = y; v < y + height; v++)
      for (let u = x; u < x + width; u++) png.data.writeUInt32BE(rgba, 4 * (v * png.width + u));
}

/** Compare a single model against inventory sizes or a player-height reference.
 * @param sample Selected rest appearance.
 * @returns Panel labels, occupied size, optional collision comparison at rest and a pixel-aligned PNG.
 */
export function modelContext(sample: Sample) {
   const { name, design, family } = sample;
   const { front, right, occupied, extent, floorGap } = projections(design);
   const ppb = family.pixelsPerBlock ?? (family.style === 'minecraft' ? 16 : undefined);
   const { width, height } = family.mod?.kind === 'entity' ? family.mod.spec : {};
   const info = {
      name,
      occupied,
      floorGap,
      blocks: ppb ? occupied.map((n) => n / ppb) : undefined,
      collision:
         ppb && width && height
            ? {
                 width,
                 height,
                 overhangBlocks: {
                    x: Math.max(0, extent.x / ppb - width / 2),
                    z: Math.max(0, extent.z / ppb - width / 2),
                    top: Math.max(0, extent.top / ppb - height),
                 },
              }
            : undefined,
   };
   if (family.purpose?.category === 'item' && front.width === 16 && front.height === 16) {
      const sheet = new PNG({ width: 672, height: 288 });
      panel(sheet, 0, 0, 672, 288, 0x1b222cff);
      panel(sheet, 288, 0, 288, 288, 0xc6c6c6ff);
      stamp(sheet, front, 16, 16, 16);
      stamp(sheet, front, 304, 16, 16);
      for (const [i, s] of [1, 2, 4].entries()) {
         const inset = 48 - 8 * s;
         panel(sheet, 576 + inset - 3, 96 * i + inset - 3, 16 * s + 6, 16 * s + 6, 0x868686ff);
         stamp(sheet, front, 576 + inset, 96 * i + inset, s);
      }
      const planned = family.plan?.inventory;
      let different = 0;
      if (planned?.kind === 'item' && planned.icon.rows.length === 16) {
         for (let i = 0; i < 256; i++) {
            const key = planned.icon.rows[i >> 4][i % 16];
            const color =
               key === '.' ? 0 : Number.parseInt(planned.icon.palette[key].slice(1) + 'ff', 16);
            if (front.data.readUInt32BE(4 * i) !== color) different++;
         }
      }
      return {
         image: PNG.sync.write(sheet),
         report: {
            ...info,
            panels: ['dark', 'light', 'inventory 16 / 32 / 64'],
            metrics: textureMetrics(front),
            differentPixelsFromInventory:
               planned?.kind === 'item' && planned.icon.rows.length === 16 ? different : undefined,
         },
      };
   }
   const sheet = new PNG({ width: 900, height: 452 });
   const player = ppb && ppb >= 1 && ppb <= 200 ? Math.ceil(1.8 * ppb) : 0;
   const scale = Math.max(
      1,
      Math.min(10, Math.floor(360 / Math.max(front.height, player, front.width, right.width)))
   );
   panel(sheet, 0, 0, 900, 452, 0x253340ff);
   panel(sheet, 0, 420, 900, 32, 0x40505bff);
   if (player) {
      const step = Math.max(1, Math.round(ppb ?? 16)) * scale;
      for (let y = 420 - step; y >= 0; y -= step) panel(sheet, 0, y, 900, 1, 0x384957ff);
      const height = Math.round(1.8 * (ppb ?? 16) * scale);
      panel(
         sheet,
         450 - Math.round(height / 6),
         420 - height,
         2 * Math.round(height / 6),
         height,
         0x71899aff
      );
   }
   stamp(
      sheet,
      front,
      Math.floor(195 - (front.width * scale) / 2),
      420 - front.height * scale,
      scale
   );
   stamp(
      sheet,
      right,
      Math.floor(705 - (right.width * scale) / 2),
      420 - right.height * scale,
      scale
   );
   return {
      image: PNG.sync.write(sheet),
      report: {
         ...info,
         panels: ['front', player ? 'player 0.6 × 1.8 blocks' : 'unscaled', 'right'],
         pixelsPerVoxel: scale,
      },
   };
}
