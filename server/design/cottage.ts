import { SEA_LEVEL } from '../../shared/layers.ts';
import { Draft } from './draft.ts';
import { meadow, pine } from './garden.ts';

/** Build a walkable half-timbered lodge with a working door and an audible hearth. No inputs.
 * @returns The completed palette, block positions, resident cat and construction stages.
 */
export function cottage() {
   const d = new Draft();
   meadow(d, 12, 10);
   pine(d, -9, 1, 13);
   pine(d, -8, 6, 8);
   pine(d, 9, -5, 11);
   d.box([-5, 1, -5], [5, 1, 5], 'cobblestone');
   d.box([-5, 2, -5], [5, 6, 5], 'stripped_birch_log');
   d.box([-4, 2, -4], [4, 6, 4], '');
   for (const s of [-1, 1]) {
      for (const p of [-5, 0, 5]) d.box([s * 5, 2, p], [s * 5, 6, p], 'dark_oak_log');
      for (const p of [-5, -2, 2, 5]) d.box([p, 2, s * 5], [p, 7, s * 5], 'dark_oak_log');
      for (const y of [2, 6]) {
         d.box([-5, y, s * 5], [5, y, s * 5], 'spruce_log[axis=x]');
         d.box([s * 5, y, -5], [s * 5, y, 5], 'spruce_log[axis=z]');
      }
      for (let i = 0; i < 5; i++)
         d.box([-4 + i, 7 + i, s * 5], [4 - i, 7 + i, s * 5], 'oak_planks');
      for (const p of [-3, 3]) {
         d.box([s * 5, 3, p - 1], [s * 5, 4, p + 1], 'light_blue_stained_glass');
         d.box([s * 6, 2, p - 1], [s * 6, 2, p + 1], 'spruce_slab[type=top]');
         d.box([p - 1, 3, s * 5], [p, 4, s * 5], 'light_blue_stained_glass');
      }
      for (let i = 0; i < 7; i++) {
         const x = s * (7 - i),
            y = 5 + i;
         d.box([x, y, -7], [x, y, 7], 'spruce_stairs[facing=' + (s > 0 ? 'west' : 'east') + ']');
         d.box([x, y - 1, -6], [x, y - 1, 6], 'spruce_planks');
         for (const end of [-7, 7]) d.put(x, y - 1, end, 'dark_oak_log[axis=z]');
      }
      d.box([s * 4, 2, 6], [s * 4, 2, 6], 'spruce_planks');
      d.put(s * 4, 3, 6, 'oak_leaves[persistent=true]');
      d.box([s * 2, 2, 7], [s * 2, 5, 7], 'spruce_fence');
      d.put(s * 3, 5, 6, 'lantern[hanging=true]');
      d.box([s, 7, 5], [s, 9, 5], 'dark_oak_log');
   }
   d.box([0, 12, -7], [0, 12, 7], 'dark_oak_log[axis=z]');
   d.box([0, 8, 5], [0, 9, 5], 'yellow_stained_glass');
   d.box([-2, 1, 6], [2, 1, 7], 'spruce_planks');
   d.box([-1, 1, 8], [1, 1, 8], 'spruce_stairs[facing=north]');
   d.box([-3, 6, 6], [3, 6, 8], 'dark_oak_slab');
   d.box([0, 2, 5], [0, 3, 5], '');
   d.put(0, 4, 5, 'spruce_planks');
   d.put(0, 2, 5, 'spruce_door[facing=north]');
   d.put(0, 2, 6, 'spruce_pressure_plate');
   d.put(0, 2, 4, 'spruce_pressure_plate');
   d.put(-3, 2, 3, 'chest[facing=east]');
   d.put(-3, 2, 4, 'chest[facing=east]');
   d.put(3, 2, 3, 'barrel[facing=up]');
   d.box([3, 2, -4], [4, 12, -3], 'bricks');
   d.box([3, 13, -4], [4, 13, -3], 'brick_slab');
   d.put(3, 1, -2, 'bricks');
   d.put(3, 2, -2, 'campfire[facing=west,lit=true]');
   d.box([-4, 6, -4], [4, 6, 2], 'spruce_planks');
   d.box([-4, 2, -4], [-3, 2, -2], 'bookshelf');
   d.box([-3, 2, -1], [-2, 2, 1], 'red_carpet');
   const seed = d.finish([{ id: 'cat', position: [1.5, 2, 6.5], yaw: 30 }]);
   seed.map = {
      format: 'blocksmith.map',
      version: 1,
      zones: [
         {
            id: 'base',
            name: 'Cimientos y acceso',
            from: [-5, SEA_LEVEL + 1, -5],
            to: [5, SEA_LEVEL + 1, 8],
            note: 'Forma la base de 11 × 11. En el lado sur, prolonga el porche con tablones y coloca los tres escalones.',
         },
         {
            id: 'planta',
            name: 'Planta baja',
            from: [-7, SEA_LEVEL + 2, -7],
            to: [7, SEA_LEVEL + 6, 8],
            note: 'Levanta los postes de roble oscuro y deja el hueco de la puerta al centro del muro sur. Instala los cofres y la chimenea antes de cerrar el techo.',
         },
         {
            id: 'tejado',
            name: 'Tejado y chimenea',
            from: [-7, SEA_LEVEL + 7, -7],
            to: [7, SEA_LEVEL + 13, 7],
            note: 'Sube los dos faldones con escaleras de abeto. Une las vertientes con troncos en la cumbrera y remata la chimenea con losas de ladrillo.',
         },
      ],
      points: [
         { id: 'entrada', name: 'Entrada del porche', at: [0, SEA_LEVEL + 2, 7] },
         { id: 'cofres', name: 'Almacén', at: [-2, SEA_LEVEL + 2, 3] },
         { id: 'hogar', name: 'Junto a la chimenea', at: [2, SEA_LEVEL + 2, -2] },
      ],
   };
   return seed;
}
