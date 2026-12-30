import type { Point } from './types.ts';

type Brush =
   | { at: Point; color: string; size?: Point }
   | { at: Point; rows: string[]; plane?: 'xy' | 'xz' | 'zy'; depth?: number };

export type VoxelDesign = {
   size: Point;
   palette: Record<string, string>;
   steps: { label: string; paint: Brush[] }[];
};

export type ModelSummary = {
   id: string;
   name: string;
   stage: 'sketch' | 'final';
   revision: number;
   updated: number;
   size: Point;
   count: number;
   stepCount: number;
   integration: 'unverified';
};

export type PublishedModel = ModelSummary & { design: VoxelDesign };

export class VoxelError extends Error {}

/** Replay a bounded sequence of colored boxes and pixel stamps from the origin.
 * @param design Structurally validated canvas, symbols and ordered steps.
 * @param step One-based last step to include, defaulting to the complete design.
 * @returns Occupancy, exposed face count, symbol lookup and bounds painted across the replay.
 */
export function voxelFrame(design: VoxelDesign, step = design.steps.length) {
   const { size, palette, steps } = design;
   const [width, height, depth] = size;
   if (width * height * depth > 262144)
      throw new VoxelError('El lienzo admite hasta 262 144 posiciones.');
   if (!Number.isInteger(step) || step < 1 || step > steps.length)
      throw new VoxelError('El paso no existe en este modelo.');
   const stride = width + 2;
   const layer = stride * (depth + 2);
   const cells = new Uint8Array(layer * (height + 2));
   const neighbors = [-1, 1, -stride, stride, -layer, layer];
   const min: Point = [width, height, depth];
   const max: Point = [0, 0, 0];
   let count = 0;
   let faces = 0;
   let budget = 2_000_000;

   /** Index an XYZ coordinate including a one-cell border of empty space.
    * @param x Column to the right.
    * @param y Height above the base.
    * @param z Depth toward the front.
    * @returns Linear offset in the padded grid.
    */
   function index(x: number, y: number, z: number) {
      return x + 1 + (z + 1) * stride + (y + 1) * layer;
   }

   /** Update a cell and extend the camera bounds when painting new volume.
    * @param x In-bounds column.
    * @param y In-bounds height.
    * @param z In-bounds depth.
    * @param symbol Valid palette key, a transparent dot or an eraser dash.
    * @returns Nothing.
    */
   function write(x: number, y: number, z: number, symbol: string) {
      if (symbol === '.') return;
      if (symbol !== '-' && !Object.hasOwn(palette, symbol))
         throw new VoxelError('Falta el color «' + symbol + '» en la paleta.');
      const offset = index(x, y, z);
      const value = symbol === '-' ? 0 : symbol.charCodeAt(0);
      const change = Number(!!value) - Number(!!cells[offset]);
      cells[offset] = value;
      if (!change) return;
      if (change > 0) {
         min[0] = Math.min(min[0], x);
         min[1] = Math.min(min[1], y);
         min[2] = Math.min(min[2], z);
         max[0] = Math.max(max[0], x + 1);
         max[1] = Math.max(max[1], y + 1);
         max[2] = Math.max(max[2], z + 1);
      }
      count += change;
      for (const delta of neighbors) faces += cells[offset + delta] ? -change : change;
   }

   for (let i = 0; i < step; i++) {
      for (const brush of steps[i].paint) {
         const [x, y, z] = brush.at;
         let [w, h, d] = 'color' in brush ? (brush.size ?? [1, 1, 1]) : [1, 1, 1];
         if ('rows' in brush) {
            const columns = brush.rows[0].length;
            const rows = brush.rows.length;
            const layers = brush.depth ?? 1;
            for (const row of brush.rows)
               if (row.length !== columns)
                  throw new VoxelError('Las filas de píxeles deben tener el mismo ancho.');
            if (brush.plane === 'xz') [w, h, d] = [columns, layers, rows];
            else if (brush.plane === 'zy') [w, h, d] = [layers, rows, columns];
            else [w, h, d] = [columns, rows, layers];
         }
         if (x + w > width || y + h > height || z + d > depth)
            throw new VoxelError('Hay píxeles fuera del lienzo en el paso ' + (i + 1) + '.');
         budget -= w * h * d;
         if (budget < 0) throw new VoxelError('Reduce la cantidad de píxeles superpuestos.');
         for (let v = 0; v < h; v++)
            for (let t = 0; t < d; t++)
               for (let u = 0; u < w; u++) {
                  const symbol =
                     'color' in brush
                        ? brush.color
                        : brush.rows[brush.plane === 'xz' ? t : h - 1 - v][
                             brush.plane === 'zy' ? t : u
                          ];
                  write(x + u, y + v, z + t, symbol);
               }
      }
      if (!count) throw new VoxelError('El paso ' + (i + 1) + ' deja el modelo vacío.');
      if (faces > 100_000) throw new VoxelError('El modelo supera las 100 000 caras visibles.');
   }

   /** Read a pixel or its immediate neighbor.
    * @param x Column including the one-cell border.
    * @param y Height including the one-cell border.
    * @param z Depth including the one-cell border.
    * @returns A palette key or an empty string for air.
    */
   function at(x: number, y: number, z: number) {
      const code = cells[index(x, y, z)];
      return code ? String.fromCharCode(code) : '';
   }
   return { at, count, faces, size, palette, min, max };
}
