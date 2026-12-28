import type { Build, Point } from '../../shared/types.ts';

export type Seed = Pick<Build, 'blocks' | 'palette' | 'entities' | 'map'>;

export class Draft {
   private cells = new Map<string, [Point, string]>();
   /** Place or clear a single cell, overwriting earlier layers.
    * @param x East position.
    * @param y Elevation.
    * @param z South position.
    * @param state Vanilla state, or an empty string to carve.
    * @returns Nothing.
    */
   put(x: number, y: number, z: number, state: string) {
      const key = [x, y, z].join(',');
      if (state) this.cells.set(key, [[x, y, z], state]);
      else this.cells.delete(key);
   }
   /** Fill a cuboid between inclusive corners.
    * @param from Smallest coordinates.
    * @param to Largest coordinates.
    * @param state Material or empty string.
    * @returns Nothing.
    */
   box(from: Point, to: Point, state: string) {
      for (let y = from[1]; y <= to[1]; y++)
         for (let z = from[2]; z <= to[2]; z++)
            for (let x = from[0]; x <= to[0]; x++) this.put(x, y, z, state);
   }
   /** Compact occupied cells into a palette.
    * @param entities Optional stationary figures for newly created projects.
    * @returns A new project seed.
    */
   finish(entities?: Seed['entities']): Seed {
      const palette: string[] = [],
         blocks: Build['blocks'] = [];
      for (const [[x, y, z], state] of this.cells.values()) {
         let index = palette.indexOf(state);
         if (index < 0) index = palette.push(state) - 1;
         blocks.push([x, y, z, index]);
      }
      return { palette, blocks, entities };
   }
}
