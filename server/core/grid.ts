import { normalize } from '../game/index.ts';
import type { Blueprint } from './geometry.ts';
import { MAX_BLOCKS, position, UserError } from './limits.ts';

/**
 * Normalize block defaults and map explicit air to empty cells.
 * @param version Installed Java version.
 * @param state Block state string or air.
 * @returns Canonical state or an empty string for removal.
 */
export function canonical(version: string, state: string): string {
   if (/^(?:minecraft:)?(?:air|void_air|cave_air)$/.test(state.trim())) return '';
   return normalize(version, state);
}

/** An editable sparse grid with one block per position. */
export class Grid {
   private readonly cells = new Map<number, [number, number, number, string]>();

   /**
    * Load a project, resolving referenced palette entries once.
    * @param source Build to load, with later placements winning overlaps.
    * @param version Installation to validate against, omitted only for stored snapshots.
    * @returns A mutable copy.
    */
   constructor(source: Blueprint, version?: string) {
      const cache = new Map<number, string>();
      for (const [x, y, z, index] of source.blocks) {
         if (!Number.isInteger(index) || index < 0 || index >= source.palette.length)
            throw new UserError('El índice del bloque no existe en la paleta.');
         let state = cache.get(index);
         if (state === undefined) {
            const raw = source.palette[index];
            state = version ? canonical(version, raw) : raw;
            cache.set(index, state);
         }
         this.place(x, y, z, state);
      }
   }

   /**
    * Set or clear one position.
    * @param x Eastward position.
    * @param y Height.
    * @param z Southward position.
    * @param state Canonical state, empty for removal.
    * @param expected Optional exact state to match, empty for air.
    * @returns Whether this instruction changed the cell.
    */
   place(x: number, y: number, z: number, state: string, expected?: string): boolean {
      const key = position(x, y, z);
      const current = this.cells.get(key)?.[3] ?? '';
      if (expected !== undefined && expected !== current) return false;
      if (!state) return this.cells.delete(key);
      if (current === state) return false;
      this.cells.set(key, [x, y, z, state]);
      if (this.cells.size > MAX_BLOCKS)
         throw new UserError('Cada proyecto admite hasta 250 000 bloques.');
      return true;
   }

   /**
    * Reindex active states, dropping unused and duplicate palette entries. No inputs.
    * @returns The current sparse block list.
    */
   compact(): Blueprint {
      const states = new Map<string, number>();
      const blocks: Blueprint['blocks'] = [];
      for (const [x, y, z, state] of this.cells.values()) {
         let index = states.get(state);
         if (index === undefined) {
            index = states.size;
            states.set(state, index);
         }
         blocks.push([x, y, z, index]);
      }
      return { palette: [...states.keys()], blocks };
   }
}
