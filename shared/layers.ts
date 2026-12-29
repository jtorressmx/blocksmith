import type { Build, Installation } from './types.ts';

export const SEA_LEVEL = 64;
export const JAVA_118 = 2860;

export type Layers = { minY: number; seaLevel: number; maxY: number };

/** Select inclusive Overworld block limits for a Java release.
 * @param dataVersion World data version from the installed client.
 * @returns The construction range and Blocksmith's standard terrain layer.
 */
export function overworld(dataVersion: number): Layers {
   return dataVersion >= JAVA_118
      ? { minY: -64, seaLevel: SEA_LEVEL, maxY: 319 }
      : { minY: 0, seaLevel: SEA_LEVEL, maxY: 255 };
}

/** Use modern Overworld bounds for supported Bedrock releases (1.18 and later).
 * @param installation Selected game registry.
 * @returns Inclusive build limits and the project's terrain reference.
 */
export function worldLayers(installation: Installation): Layers {
   return installation.edition === 'java'
      ? overworld(installation.dataVersion)
      : { minY: -64, seaLevel: SEA_LEVEL, maxY: 319 };
}

/** Index only columns that extend below the walking surface, leaving the plan untouched.
 * @param blocks Occupied cells of the complete project.
 * @param bottom Lowest occupied layer or sea level for an empty project.
 * @param layers Optional Overworld reference. Local schematics retain their original base.
 * @returns The reference plane, excavated rows and the safety floor beneath each column.
 */
export function terrain(blocks: Build['blocks'], bottom: number, layers?: Layers) {
   const surface = layers?.seaLevel ?? bottom;
   const rows = new Map<number, Map<number, number>>();
   if (bottom < surface) {
      for (const [x, y, z] of blocks) {
         if (y >= surface) continue;
         let row = rows.get(z);
         if (!row) {
            row = new Map();
            rows.set(z, row);
         }
         if (y < (row.get(x) ?? surface)) row.set(x, y);
      }
   }

   /** Expose a basement for inspection when the cut removes the surface.
    * @param ceiling Highest visible layer, or Infinity for the whole model.
    * @returns The reference height outside the construction.
    */
   function level(ceiling: number) {
      return Math.min(surface, ceiling + 1);
   }

   /** Locate the fallback support below the actual blocks of a column.
    * @param x Integer east coordinate.
    * @param z Integer south coordinate.
    * @param ceiling Inclusive layer cutoff, defaulting to the full project.
    * @returns Height supporting the feet when no block collision stops the descent.
    */
   function floor(x: number, z: number, ceiling = Infinity) {
      return Math.min(rows.get(z)?.get(x) ?? surface, ceiling + 1);
   }

   return { surface, rows, level, floor };
}
