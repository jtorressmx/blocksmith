import { AppearanceError } from './model-family.ts';
import type { Point } from './types.ts';
import type { voxelFrame } from './voxels.ts';

type Channel = { kind: 'rotation' | 'translation' | 'scale'; axis: 'x' | 'y' | 'z' };
export type Motion = Channel & { min: number; max: number };
export type Pose = Array<Channel & { partId: string; value: number }>;
export type ModelPart = {
   id: string;
   name: string;
   description?: string;
   role?: string;
   parentId?: string;
   regions?: { at: Point; size: Point; keys?: string }[];
   rest?: { position?: Point; rotation?: Point; scale?: Point };
   pivot?: Point;
   motion?: Motion[];
   anchors?: { id: string; name: string; position: Point }[];
};
export type Structure = { parts: ModelPart[] };
export type Grid = Pick<ReturnType<typeof voxelFrame>, 'at' | 'size' | 'palette' | 'cuboids'>;

/** Reject duplicate keys instead of letting a later definition silently win.
 * @param values Identifiers in the same namespace.
 * @returns Nothing.
 */
export function unique(values: string[]): void {
   if (new Set(values).size !== values.length)
      throw new AppearanceError('Hay identificadores o referencias repetidos.');
}

/** Order parent nodes before their descendants and check joint contracts.
 * @param structure Arbitrary forest of rigid parts.
 * @returns Stable hierarchy order with a depth for each part.
 */
export function hierarchy(structure: Structure) {
   const { parts } = structure;
   unique(parts.map((p) => p.id));
   unique(parts.flatMap((p) => p.anchors?.map((a) => a.id) ?? []));
   const order: { part: ModelPart; depth: number }[] = [];
   /** Visit a subtree after its parent.
    * @param parentId Parent key, absent at the forest root.
    * @param depth Number of ancestors.
    * @returns Nothing.
    */
   function visit(parentId: string | undefined, depth: number) {
      for (const part of parts) {
         if (part.parentId !== parentId) continue;
         if (depth >= 32) throw new AppearanceError('La jerarquía supera los 32 niveles.');
         unique(part.motion?.map((m) => m.kind + m.axis) ?? []);
         for (const { kind, min, max } of part.motion ?? []) {
            const origin = kind === 'scale' ? 1 : 0;
            if (
               min >= max ||
               min > origin ||
               max < origin ||
               (kind === 'scale' && (min < 0.01 || max > 100))
            )
               throw new AppearanceError(
                  'Los límites de «' +
                     part.name +
                     '» deben incluir el reposo y permitir movimiento.'
               );
         }
         order.push({ part, depth });
         visit(part.id, depth + 1);
      }
   }
   visit(undefined, 0);
   if (order.length !== parts.length)
      throw new AppearanceError('La jerarquía contiene un ciclo o una parte superior inexistente.');
   return order;
}

/** Assign occupied cells in model space. Unclaimed voxels remain fixed.
 * @param grid Final geometry before any pose.
 * @param structure Optional regions, independent of internal painting order.
 * @returns Lookup of rigid owners, per-part counts and the exposed surface budget.
 */
export function partition(grid: Grid, structure?: Structure) {
   const {
      at,
      size: [w, h, d],
   } = grid;
   const parts = structure?.parts ?? [];
   const owners = new Uint8Array(w * h * d);
   const counts = new Map<string, number>();
   let budget = 4000000;
   for (const [i, part] of parts.entries()) {
      let count = 0;
      for (const {
         at: [x, y, z],
         size: [dx, dy, dz],
         keys,
      } of part.regions ?? []) {
         if (x + dx > w || y + dy > h || z + dz > d)
            throw new AppearanceError('La selección de «' + part.name + '» sale del modelo.');
         if (keys && [...keys].some((k) => !Object.hasOwn(grid.palette, k)))
            throw new AppearanceError('Color desconocido en la selección de «' + part.name + '».');
         budget -= dx * dy * dz;
         if (budget < 0)
            throw new AppearanceError('Reduce el volumen de las selecciones superpuestas.');
         let found = false;
         for (let b = y; b < y + dy; b++)
            for (let c = z; c < z + dz; c++)
               for (let a = x; a < x + dx; a++) {
                  const key = at(a, b, c);
                  if (!key || (keys && !keys.includes(key))) continue;
                  const index = a + w * (c + d * b);
                  found = true;
                  if (owners[index] === i + 1) continue;
                  if (owners[index])
                     throw new AppearanceError(
                        'Un vóxel pertenece a «' +
                           parts[owners[index] - 1].name +
                           '» y «' +
                           part.name +
                           '».'
                     );
                  owners[index] = i + 1;
                  count++;
               }
         if (!found)
            throw new AppearanceError('Una selección de «' + part.name + '» no contiene vóxeles.');
      }
      counts.set(part.id, count);
   }
   /** Read the owner of an occupied voxel in the padded neighborhood.
    * @param x Horizontal cell.
    * @param y Vertical cell.
    * @param z Depth cell.
    * @returns Stable key, or an empty string for static volume and air.
    */
   function owner(x: number, y: number, z: number) {
      if (x < 0 || y < 0 || z < 0 || x >= w || y >= h || z >= d) return '';
      return parts[owners[x + w * (z + d * y)] - 1]?.id ?? '';
   }
   let contacts = 0;
   if (parts.length)
      for (let y = 0; y < h; y++)
         for (let z = 0; z < d; z++)
            for (let x = 0; x < w; x++) {
               if (!at(x, y, z)) continue;
               const key = owner(x, y, z);
               if (at(x + 1, y, z) && owner(x + 1, y, z) !== key) contacts++;
               if (at(x, y + 1, z) && owner(x, y + 1, z) !== key) contacts++;
               if (at(x, y, z + 1) && owner(x, y, z + 1) !== key) contacts++;
            }
   if (contacts > 50000)
      throw new AppearanceError('La separación de piezas genera demasiadas caras internas.');
   return { owner, counts, contacts };
}

/** Check the rigid ownership invariant once per cuboid and return its joint key.
 * @param grid Validated model frame with final occupancy and painted boxes.
 * @param structure Joint selection regions for this appearance.
 * @returns One owner ID per cuboid, with an empty ID for static geometry.
 */
export function cuboidOwners(grid: Grid, structure: Structure) {
   const { owner } = partition(grid, structure);
   return (grid.cuboids ?? []).map(({ at: [x, y, z], size: [w, h, d] }) => {
      const piece = owner(x, y, z);
      for (let j = y; j < y + h; j++)
         for (let k = z; k < z + d; k++)
            for (let i = x; i < x + w; i++)
               if (owner(i, j, k) !== piece)
                  throw new AppearanceError(
                     'Cada prisma debe moverse como una sola pieza. Revisa sus regiones.'
                  );
      return piece;
   });
}
