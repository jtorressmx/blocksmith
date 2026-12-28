import { axes } from './axes.ts';
import { address, type Level } from './levels.ts';
import type { Cell, View } from './projection.ts';
import type { sprites } from './sprites.ts';

type Tiles = Awaited<ReturnType<typeof sprites>>;

/** Draw the visible part of one layer at the canvas's actual pixel density.
 * @param canvas Destination surface sized in CSS pixels.
 * @param view World-to-screen projection and clipping bounds.
 * @param cells Active layer indexed by packed coordinate.
 * @param names Base block IDs indexed by state.
 * @param images North-up state projections or undefined while loading.
 * @param highlight Optional base ID to isolate.
 * @param active Occupied cells of the selected zone, absent on the whole map.
 * @param cursor Selected block, absent when navigating to an area.
 * @returns Nothing.
 */
export function paint(
   canvas: HTMLCanvasElement,
   view: View,
   cells: Level['cells'],
   names: string[],
   images: Tiles | undefined,
   highlight: string,
   cursor: Cell | undefined,
   active?: Level['cells']
) {
   const ctx = canvas.getContext('2d');
   if (!ctx) return;
   const { left, top, width, height, unit, ox, oz, x0, z0, x1, z1 } = view;
   const pixel = Math.min(
      2,
      window.devicePixelRatio,
      Math.sqrt(4_000_000 / (canvas.clientWidth * canvas.clientHeight))
   );
   const w = Math.round(canvas.clientWidth * pixel),
      h = Math.round(canvas.clientHeight * pixel);
   if (canvas.width !== w) canvas.width = w;
   if (canvas.height !== h) canvas.height = h;
   ctx.setTransform(pixel, 0, 0, pixel, 0, 0);
   ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
   ctx.imageSmoothingEnabled = false;
   const theme = getComputedStyle(canvas);
   ctx.save();
   ctx.beginPath();
   ctx.rect(left, top, width, height);
   ctx.clip();
   ctx.fillStyle = theme.getPropertyValue('--panel');
   ctx.fillRect(ox + x0 * unit, oz + z0 * unit, (x1 - x0) * unit, (z1 - z0) * unit);
   const gap = unit >= 8 ? 1 : 0;
   if (gap) {
      ctx.fillStyle = theme.getPropertyValue('--line');
      for (let x = x0; x <= x1; x++)
         ctx.fillRect(Math.round(ox + x * unit), oz + z0 * unit, 1, (z1 - z0) * unit);
      for (let z = z0; z <= z1; z++)
         ctx.fillRect(ox + x0 * unit, Math.round(oz + z * unit), (x1 - x0) * unit, 1);
   }
   ctx.fillStyle = theme.getPropertyValue('--muted');

   /** Draw a single occupied cell using consistently rounded shared edges.
    * @param x World column.
    * @param z World row.
    * @param at Palette index.
    * @returns Nothing.
    */
   const tile = (x: number, z: number, at: number) => {
      const px = Math.round(ox + x * unit),
         py = Math.round(oz + z * unit);
      const dx = Math.max(1, Math.round(ox + (x + 1) * unit) - px - gap);
      const dy = Math.max(1, Math.round(oz + (z + 1) * unit) - py - gap);
      const image = images?.tiles[at];
      ctx.globalAlpha =
         (active && !active.has(address(x, z))) || (highlight && names[at] !== highlight)
            ? 0.17
            : 1;
      if (image && images)
         ctx.drawImage(
            images.sheet,
            image.x,
            image.y,
            images.side,
            images.side,
            px + gap,
            py + gap,
            dx,
            dy
         );
      else ctx.fillRect(px + gap, py + gap, dx, dy);
   };

   if ((x1 - x0) * (z1 - z0) <= cells.size) {
      for (let z = z0; z < z1; z++)
         for (let x = x0; x < x1; x++) {
            const at = cells.get(address(x, z));
            if (at !== undefined) tile(x, z, at);
         }
   } else {
      for (const [key, at] of cells) {
         const x = (key << 16) >> 16,
            z = (key - x) / 65536;
         if (x >= x0 && x < x1 && z >= z0 && z < z1) tile(x, z, at);
      }
   }
   ctx.globalAlpha = 1;
   if (cursor) {
      ctx.strokeStyle = theme.getPropertyValue('--green');
      ctx.lineWidth = 2;
      const marker = Math.max(4, unit - 2);
      ctx.strokeRect(
         ox + (cursor.x + 0.5) * unit - marker / 2,
         oz + (cursor.z + 0.5) * unit - marker / 2,
         marker,
         marker
      );
   }
   ctx.restore();
   axes(ctx, view, cursor, theme);
}
