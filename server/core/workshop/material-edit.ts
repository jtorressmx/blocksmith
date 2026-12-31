import { z } from 'zod';

import { surface } from '../../../shared/cuboids.ts';
import { sides } from '../../../shared/faces.ts';
import type { VoxelDesign } from '../../../shared/voxels.ts';
import { UserError } from '../limits.ts';
import { faceRows, modelTarget, palette, selection, selectModel } from './model-schema.ts';
import { readModelSnapshot } from './models.ts';

const index = z.int().min(0).max(127).describe('Zero-based cuboid index.');
const source = modelTarget.extend({
   selection: selection.optional(),
   cuboid: index,
   face: z.enum(sides),
});
export const materialEdit = z.strictObject({
   material: z.union([z.strictObject({ palette, rows: faceRows }), source]),
   cuboids: z.array(index).min(1).max(128),
   faces: z.array(z.enum(sides)).min(1).max(6),
   offset: z
      .tuple([z.int().min(0).max(127), z.int().min(0).max(127)])
      .optional()
      .describe('Tile pixel at the top left of each outward face. Default [0,0].'),
});

/** Sample one published surface without retaining an external dependency.
 * @param input Revision, optional appearance, cuboid and face to copy.
 * @returns Effective palette and opaque pixel rows.
 */
function materialFace(input: z.infer<typeof source>) {
   const { family } = readModelSnapshot(input.id, input.revision);
   const { design } = selectModel(family, input.selection);
   const box = 'cuboids' in design && design.cuboids[input.cuboid];
   if (!box) throw new UserError('El prisma de origen no existe.');
   const { rows, width, height } = surface(box, input.face);
   return {
      palette: design.palette,
      rows: rows ?? Array<string>(height).fill(box.color.repeat(width)),
   };
}

/** Tile a custom material onto a copy of the base geometry, preserving fill and palette keys.
 * @param design Current draft at rest.
 * @param edit Material placement.
 * @param edit.material Opaque tile or published surface.
 * @param edit.cuboids Target indices in the base design.
 * @param edit.faces Outward faces on every target.
 * @param edit.offset Horizontal and vertical phase in tile pixels.
 * @returns A design for full family validation by prepareModel.
 */
export function paintMaterial(
   design: VoxelDesign,
   edit: z.infer<typeof materialEdit>
): VoxelDesign {
   if (!('cuboids' in design)) throw new UserError('Los materiales requieren prismas pintados.');
   const { material, cuboids, faces, offset: [u, v] = [0, 0] } = edit;
   const tile = 'rows' in material ? material : materialFace(material);
   const width = tile.rows[0].length;
   if (tile.rows.some((row) => row.length !== width))
      throw new UserError('Todas las filas del material deben tener el mismo ancho.');
   const result = structuredClone(design);
   const keys = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
   const mapping = new Map<string, string>();
   const used = new Set(tile.rows.join(''));
   for (const key of used) {
      const color = tile.palette[key]?.toUpperCase();
      if (!color) throw new UserError('Falta el color «' + key + '» en el material.');
      const target =
         !result.palette[key] || result.palette[key].toUpperCase() === color
            ? key
            : (Object.keys(result.palette).find((k) => result.palette[k].toUpperCase() === color) ??
              [...keys].find((k) => !result.palette[k] && !used.has(k)));
      if (!target)
         throw new UserError(
            'No quedan claves libres en la paleta. Reduce los colores del material.'
         );
      result.palette[target] ??= color;
      mapping.set(key, target);
   }
   const rows = tile.rows.map((row) => [...row].map((key) => mapping.get(key)).join(''));
   for (const i of new Set(cuboids)) {
      const box = result.cuboids[i];
      if (!box) throw new UserError('No existe el prisma de destino con índice ' + i + '.');
      box.faces ??= {};
      for (const side of new Set(faces)) {
         const size = surface(box, side);
         box.faces[side] = Array.from({ length: size.height }, (_, y) =>
            rows[(v + y) % rows.length]
               .repeat(Math.ceil((u + size.width) / width))
               .slice(u, u + size.width)
         );
      }
   }
   return result;
}
