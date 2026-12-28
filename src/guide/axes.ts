import type { Cell, View } from './projection.ts';

/** Pick 1, 2 or 5 ticks per decade while preserving space for signed labels.
 * @param unit CSS pixels per block.
 * @param spacing Minimum distance in pixels between labels.
 * @returns An integral interval in blocks.
 */
function interval(unit: number, spacing: number) {
   const needed = Math.max(1, spacing / unit);
   const base = 10 ** Math.floor(Math.log10(needed));
   if (needed <= base) return base;
   if (needed <= 2 * base) return 2 * base;
   if (needed <= 5 * base) return 5 * base;
   return 10 * base;
}

/** Place north-up X and Z rulers on the edges of the visible map.
 * @param ctx Unclipped canvas context in CSS pixels.
 * @param view Current pixel projection and signed world limits.
 * @param cursor Optional selected block whose axis labels take priority.
 * @param theme Resolved color tokens for the plan.
 * @returns Nothing.
 */
export function axes(
   ctx: CanvasRenderingContext2D,
   view: View,
   cursor: Cell | undefined,
   theme: CSSStyleDeclaration
) {
   const { ox, oz, x0, x1, z0, z1, unit } = view;
   const left = Math.max(view.left, ox + x0 * unit);
   const top = Math.max(view.top, oz + z0 * unit);
   const right = Math.min(view.left + view.width, ox + x1 * unit);
   const bottom = Math.min(view.top + view.height, oz + z1 * unit);
   const accent = theme.getPropertyValue('--green');
   const muted = theme.getPropertyValue('--muted');
   const ink = theme.getPropertyValue('--ink');
   ctx.save();
   ctx.font = '600 13px Inter, sans-serif';
   ctx.textBaseline = 'middle';
   ctx.textAlign = 'center';
   ctx.fillStyle = ink;
   ctx.fillText('X →', right + 31, top - 16);
   ctx.fillText('Z ↓', left - 18, bottom + 15);
   ctx.strokeStyle = theme.getPropertyValue('--line');
   ctx.strokeRect(left, top, right - left, bottom - top);
   ctx.fillStyle = accent;
   ctx.globalAlpha = 0.5;
   if (ox >= left && ox < right) ctx.fillRect(Math.round(ox), top, 1.5, bottom - top);
   if (oz >= top && oz < bottom) ctx.fillRect(left, Math.round(oz), right - left, 1.5);
   ctx.globalAlpha = 1;
   ctx.font = '12px Consolas, monospace';

   /** Label one axis, leaving room for the selected cell even between regular ticks.
    * @param horizontal Whether to use the eastward X scale or the southward Z scale.
    * @returns Nothing.
    */
   function ruler(horizontal: boolean) {
      const start = horizontal ? x0 : z0;
      const end = horizontal ? x1 : z1;
      const origin = horizontal ? ox : oz;
      const selected = horizontal ? cursor?.x : cursor?.z;
      const min = horizontal ? left : top;
      const max = horizontal ? right : bottom;
      const digits = Math.max(String(start).length, String(end - 1).length);
      const spacing = horizontal ? digits * 7 + 8 : 18;
      const step = interval(unit, spacing);
      const active = selected === undefined ? -Infinity : origin + (selected + 0.5) * unit;
      const visible = active >= min && active < max;
      ctx.textAlign = horizontal ? 'center' : 'right';
      /** Draw the number nearest the center of the indexed block and a tick at its edge.
       * @param value Real world coordinate.
       * @param at Screen position of the block center in CSS pixels.
       * @returns Nothing.
       */
      function label(value: number, at: number) {
         ctx.fillStyle = value === selected ? accent : value === 0 ? ink : muted;
         if (horizontal) {
            ctx.fillText(String(value), at, top - 16);
            ctx.fillRect(Math.round(at), top - 6, 1, 4);
         } else {
            ctx.fillText(String(value), left - 10, at);
            ctx.fillRect(left - 6, Math.round(at), 4, 1);
         }
      }
      for (let value = Math.ceil(start / step) * step; value < end; value += step) {
         const at = origin + (value + 0.5) * unit;
         if (at < min || at >= max || (visible && Math.abs(at - active) < spacing)) continue;
         label(value, at);
      }
      if (visible && selected !== undefined) label(selected, active);
   }

   ruler(true);
   ruler(false);
   ctx.restore();
}
