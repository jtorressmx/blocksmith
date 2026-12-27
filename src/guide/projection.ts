import type { sections } from './levels.ts';

export type Grid = ReturnType<typeof sections>;
export type Cell = { x: number; z: number };
export type Frame = { width: number; height: number };
export type Camera = Cell & { zoom: number };
export type View = ReturnType<typeof project>;

/** Center the camera on the entire rectangular floor plan.
 * @param grid World bounds of the project.
 * @returns The fit-to-window camera in block units.
 */
export function fit(grid: Grid): Camera {
   return { x: grid.left + grid.width / 2, z: grid.top + grid.depth / 2, zoom: 1 };
}

/** Project block boundaries onto a north-up canvas and clamp to occupied extents.
 * @param grid Indexed build with signed coordinates.
 * @param frame Available CSS pixels.
 * @param camera Center in world units and magnification relative to fit.
 * @returns Pixel origin, cell size, clipped rectangle and half-open visible block ranges.
 */
export function project(grid: Grid, frame: Frame, camera: Camera) {
   const left = 58,
      top = 30;
   const width = Math.max(1, frame.width - left - 46);
   const height = Math.max(1, frame.height - top - 28);
   const base = Math.min(64, width / grid.width, height / grid.depth);
   const maxZoom = 160 / base;
   const zoom = Math.max(0.5, Math.min(camera.zoom, maxZoom));
   const unit = base * zoom;
   const ox = left + width / 2 - camera.x * unit;
   const oz = top + height / 2 - camera.z * unit;
   const x0 = Math.max(grid.left, Math.floor((left - ox) / unit));
   const z0 = Math.max(grid.top, Math.floor((top - oz) / unit));
   const x1 = Math.min(grid.left + grid.width, Math.ceil((left + width - ox) / unit));
   const z1 = Math.min(grid.top + grid.depth, Math.ceil((top + height - oz) / unit));
   return { left, top, width, height, zoom, maxZoom, unit, ox, oz, x0, z0, x1, z1 };
}

/** Resolve a click without snapping outside clicks to the edge of the structure.
 * @param view Current plan projection.
 * @param x Local horizontal offset in CSS pixels.
 * @param y Local vertical offset in CSS pixels.
 * @returns The selected cell or undefined outside the plan.
 */
export function hit(view: View, x: number, y: number): Cell | undefined {
   const { left, top, width, height, unit, ox, oz, x0, z0, x1, z1 } = view;
   if (x < left || x >= left + width || y < top || y >= top + height) return;
   const column = Math.floor((x - ox) / unit),
      row = Math.floor((y - oz) / unit);
   if (column >= x0 && column < x1 && row >= z0 && row < z1) return { x: column, z: row };
}
