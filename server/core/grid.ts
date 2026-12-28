import type { Layers } from '../../shared/layers.ts';
import { box, inside } from '../../shared/map.ts';
import type { Zone } from '../../shared/types.ts';
import { resources } from '../game/resources.ts';
import { formatState, parse } from '../game/state.ts';
import type { Blueprint } from './geometry.ts';
import { MAX_BLOCKS, position, UserError } from './limits.ts';

/**
 * Normalize block defaults and map explicit air to empty cells.
 * @param version Installed Java version.
 * @param state Block state string or air.
 * @returns Full and author-specified states, both empty for removal.
 */
export function placement(version: string, state: string): [string, string] {
   if (/^(?:minecraft:)?(?:air|void_air|cave_air)$/.test(state.trim())) return ['', ''];
   const block = parse(resources(version), state);
   return [block.canonical, formatState(block.entry.info.id, block.explicit)];
}

/** An editable sparse grid with one block per position. */
export class Grid {
   private readonly cells = new Map<number, [number, number, number, string, string]>();
   private readonly layers?: Layers;
   private readonly area?: ReturnType<typeof box>;

   /**
    * Load a project with its optional Overworld limits, resolving palette entries once.
    * @param source Build to load, with later placements winning overlaps and legacy coordinates preserved.
    * @param version Installation to validate against, omitted only for stored snapshots.
    * @param zone Optional restriction on subsequent writes including paired blocks.
    * @returns A mutable copy.
    */
   constructor(source: Blueprint, version?: string, zone?: Zone) {
      this.layers = source.layers;
      const cache = new Map<number, [string, string]>();
      for (const [x, y, z, index] of source.blocks) {
         if (!Number.isInteger(index) || index < 0 || index >= source.palette.length)
            throw new UserError('El índice del bloque no existe en la paleta.');
         let state = cache.get(index);
         if (state === undefined) {
            const raw = source.palette[index];
            state = version ? placement(version, raw) : [raw, source.inputs?.[index] ?? raw];
            cache.set(index, state);
         }
         this.place(x, y, z, ...state);
      }
      if (zone) this.area = box(zone.from, zone.to);
   }

   /** Check an absolute layer without constraining relative offsets or legacy schematics.
    * @param y Block height after translation.
    * @returns Nothing. Throws a user error for a layer outside this world's build range.
    */
   checkLayer(y: number): void {
      if (this.layers && (y < this.layers.minY || y > this.layers.maxY))
         throw new UserError(
            `La capa Y ${y} está fuera del mundo. Usa una altura entre Y ${this.layers.minY} y Y ${this.layers.maxY}.`
         );
   }

   /**
    * Inspect one occupied position without changing the grid.
    * @param x Eastward position.
    * @param y Height.
    * @param z Southward position.
    * @returns The current cell including its placement input, absent for air.
    */
   at(x: number, y: number, z: number) {
      return this.cells.get(position(x, y, z));
   }

   /**
    * Set or clear one position, checking layer and zone limits for generated companion blocks as well as direct writes.
    * @param x Eastward position.
    * @param y Height.
    * @param z Southward position.
    * @param state Canonical state, empty for removal.
    * @param input Normalized placement including only explicit overrides.
    * @returns Whether this instruction changed the cell.
    */
   place(x: number, y: number, z: number, state: string, input: string): boolean {
      this.checkLayer(y);
      if (this.area && !inside(this.area, x, y, z))
         throw new UserError('La edición sale de la zona en [' + [x, y, z].join(', ') + '].');
      const key = position(x, y, z);
      const current = this.cells.get(key);
      if (!state) return this.cells.delete(key);
      if (current?.[4] === input) return false;
      this.cells.set(key, [x, y, z, state, input]);
      if (this.cells.size > MAX_BLOCKS)
         throw new UserError('Cada proyecto admite hasta 250 000 bloques.');
      return true;
   }

   /**
    * Reindex active states, dropping unused and duplicate palette entries.
    * @param instructions Return authored instructions instead of current effective states.
    * @returns The current sparse block list.
    */
   compact(instructions = false): Blueprint {
      const states = new Map<string, number>();
      const blocks: Blueprint['blocks'] = [];
      for (const [x, y, z, state, input] of this.cells.values()) {
         const key = instructions ? input : state;
         let index = states.get(key);
         if (index === undefined) {
            index = states.size;
            states.set(key, index);
         }
         blocks.push([x, y, z, index]);
      }
      return { palette: [...states.keys()], blocks };
   }
}
