import type { Cuboid } from './cuboids.ts';
import type { Point } from './types.ts';

export type Brush =
   | { at: Point; color: string; size?: Point }
   | { at: Point; rows: string[]; plane?: 'xy' | 'xz' | 'zy'; depth?: number };

export type VoxelDesign = {
   size: Point;
   palette: Record<string, string>;
} & ({ steps: { label: string; paint: Brush[] }[] } | { cuboids: Cuboid[] });

export const modelStyles = { minecraft: 'Minecraft', free: 'Libre' };

export type ModelSummary = {
   id: string;
   name: string;
   style: keyof typeof modelStyles;
   stage: 'sketch' | 'final';
   revision: number;
   updated: number;
   size: Point;
   count: number;
   activity?: number;
   temporary?: boolean;
   animationCount?: number;
   soundCount?: number;
   effectCount?: number;
};

export class VoxelError extends Error {}

/** Resolve disjoint textured boxes or ordered paint operations into one grid.
 * @param design Structurally validated canvas, symbols and ordered paint groups.
 * @returns Occupancy, exposed face count, symbol lookup, palette and optional surface textures.
 */
export function voxelFrame(design: VoxelDesign) {
   const { size, palette } = design;
   const cuboids = 'cuboids' in design ? design.cuboids : undefined;
   const steps = 'steps' in design ? design.steps : [{ paint: design.cuboids }];
   const [width, height, depth] = size;
   if (width * height * depth > 262144)
      throw new VoxelError('El lienzo admite hasta 262 144 posiciones.');
   const stride = width + 2;
   const layer = stride * (depth + 2);
   const cells = new Uint8Array(layer * (height + 2));
   const neighbors = [-1, 1, -stride, stride, -layer, layer];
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

   /** Update one cell and the running count of exposed faces.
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
      if (cuboids && cells[offset])
         throw new VoxelError('Los prismas se superponen en ' + [x, y, z].join(', ') + '.');
      const value = symbol === '-' ? 0 : symbol.charCodeAt(0);
      const change = Number(!!value) - Number(!!cells[offset]);
      cells[offset] = value;
      if (!change) return;
      count += change;
      for (const delta of neighbors) faces += cells[offset + delta] ? -change : change;
   }

   for (let i = 0; i < steps.length; i++) {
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
   return { at, count, faces, size, palette, cuboids };
}
