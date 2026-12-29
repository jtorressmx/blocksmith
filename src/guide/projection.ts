import type { Point } from '../../shared/types.ts';
import { position, type sections } from './levels.ts';
import type { Direction } from './placement.ts';

export type Grid = ReturnType<typeof sections> & {
   context?: ReturnType<typeof sections>;
   offset: Point;
   direction?: Direction;
};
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

/** Fit the occupied area of one layer with a block of context on each side.
 * @param grid Project or active zone containing the layer.
 * @param view Current canvas projection.
 * @param height World Y of the active layer.
 * @returns A centered camera, never farther out than the complete plan.
 */
export function fitLayer(grid: Grid, view: View, height: number): Camera {
   const layer = grid.levels.get(height);
   if (!layer?.cells.size) return fit(grid);
   let left = Infinity,
      right = -Infinity,
      top = Infinity,
      bottom = -Infinity;
   for (const key of layer.cells.keys()) {
      const { x, z } = position(key);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, z);
      bottom = Math.max(bottom, z);
   }
   const scale = Math.min(view.width / (right - left + 3), view.height / (bottom - top + 3), 64);
   const zoom = (view.zoom * scale) / view.unit;
   if (zoom <= 1) return fit(grid);
   return { x: (left + right + 1) / 2, z: (top + bottom + 1) / 2, zoom };
}

/** Keep the camera center inside the boundary cells while panning.
 * @param grid World bounds of the project.
 * @param x Proposed center in block units along X.
 * @param z Proposed center in block units along Z.
 * @param zoom Magnification relative to fit.
 * @returns A bounded camera position with the requested zoom.
 */
export function focus(grid: Grid, x: number, z: number, zoom: number): Camera {
   return {
      x: Math.max(grid.left + 0.5, Math.min(grid.left + grid.width - 0.5, x)),
      z: Math.max(grid.top + 0.5, Math.min(grid.top + grid.depth - 0.5, z)),
      zoom,
   };
}

/** Zoom relative to the viewport center or a pointer anchor.
 * @param grid World bounds of the project.
 * @param frame Available CSS pixels.
 * @param camera Current world center and zoom.
 * @param factor Positive multiplicative change in scale.
 * @param x Optional local pointer X in CSS pixels.
 * @param y Optional local pointer Y in CSS pixels.
 * @returns A camera preserving the anchored world coordinate within the build bounds.
 */
export function magnify(
   grid: Grid,
   frame: Frame,
   camera: Camera,
   factor: number,
   x?: number,
   y?: number
): Camera {
   const view = project(grid, frame, camera);
   const zoom = Math.max(0.5, Math.min(view.maxZoom, view.zoom * factor));
   const delta = (1 - view.zoom / zoom) / view.unit;
   const dx = x === undefined ? 0 : x - view.left - view.width / 2;
   const dz = y === undefined ? 0 : y - view.top - view.height / 2;
   return focus(grid, camera.x + dx * delta, camera.z + dz * delta, zoom);
}

/** Project block boundaries onto a north-up canvas and clamp to occupied extents.
 * @param grid Indexed build with signed coordinates.
 * @param frame Available CSS pixels.
 * @param camera Center in world units and magnification relative to fit.
 * @returns Pixel origin, cell size, clipped rectangle and half-open visible block ranges.
 */
export function project(grid: Grid, frame: Frame, camera: Camera) {
   const bounds = grid.context ?? grid;
   const z = bounds.top + grid.offset[2];
   const x = bounds.left + grid.offset[0];
   const zDigits = Math.max(String(z).length, String(z + bounds.depth - 1).length);
   const xDigits = Math.max(String(x).length, String(x + bounds.width - 1).length);
   const left = Math.max(58, 14 + zDigits * 8);
   const right = Math.max(46, 27 + xDigits * 4);
   const top = 30;
   const width = Math.max(1, frame.width - left - right);
   const height = Math.max(1, frame.height - top - 28);
   const margin = grid.context ? 1.35 : 1;
   const base = Math.min(64, width / (grid.width * margin), height / (grid.depth * margin));
   const maxZoom = 160 / base;
   const zoom = Math.max(0.5, Math.min(camera.zoom, maxZoom));
   const unit = base * zoom;
   const ox = left + width / 2 - camera.x * unit;
   const oz = top + height / 2 - camera.z * unit;
   const x0 = Math.max(bounds.left, Math.floor((left - ox) / unit));
   const z0 = Math.max(bounds.top, Math.floor((top - oz) / unit));
   const x1 = Math.min(bounds.left + bounds.width, Math.ceil((left + width - ox) / unit));
   const z1 = Math.min(bounds.top + bounds.depth, Math.ceil((top + height - oz) / unit));
   const east = grid.direction?.endsWith('e');
   const south = grid.direction?.startsWith('s');
   const anchor = grid.direction && {
      x: ox + (grid.left + (east ? 0 : grid.width)) * unit,
      z: oz + (grid.top + (south ? 0 : grid.depth)) * unit,
      dx: east ? 1 : -1,
      dz: south ? 1 : -1,
   };
   return {
      anchor,
      left,
      top,
      width,
      height,
      zoom,
      maxZoom,
      unit,
      ox,
      oz,
      x0,
      z0,
      x1,
      z1,
      offset: grid.offset,
      right,
   };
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
