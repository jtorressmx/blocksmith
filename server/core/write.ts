import { resources } from '../game/resources.ts';
import { formatState, parse, type State } from '../game/state.ts';
import { placement, type Grid } from './grid.ts';
import { UserError } from './limits.ts';

const counts = ['layers', 'flower_amount', 'segment_amount', 'candles', 'eggs', 'pickles'];

/**
 * Combine compatible items at the same location or retain source water on placement.
 * @param current Existing state with authored properties.
 * @param target Requested state with defaults applied.
 * @param stack Whether to add matching items instead of setting a count.
 * @param replace Whether an exact replacement was requested.
 * @returns The new authored instruction, or undefined for ordinary replacement.
 */
function combine(
   current: State,
   target: State,
   stack: boolean,
   replace: boolean
): string | undefined {
   const { id, fields, explicit, entry } = target;
   const same = current.id === id;
   if (stack && !same) throw new UserError('Para apilar, coloca el mismo material en la celda.');
   if (same && id.endsWith('_slab')) {
      const half = current.fields.type;
      const opposite =
         (half === 'top' && fields.type === 'bottom') ||
         (half === 'bottom' && fields.type === 'top');
      if (stack && (half === 'double' || fields.type === 'double'))
         throw new UserError('Solo caben dos losas en una celda.');
      if (stack || (!replace && opposite)) return formatState(entry.info.id, { type: 'double' });
   }
   if (stack) {
      const key = counts.find((name) => Object.hasOwn(fields, name));
      if (!key) throw new UserError('Este bloque no se puede apilar en la misma celda.');
      const amount = String(Number(current.fields[key]) + Number(fields[key]));
      if (!entry.info.properties[key].includes(amount))
         throw new UserError('La cantidad supera el máximo de ' + id + ' por celda.');
      return formatState(entry.info.id, { ...current.explicit, ...explicit, [key]: amount });
   }
   if (replace) return;
   if (
      id === 'water' &&
      fields.level === '0' &&
      current.fields.waterlogged === 'false' &&
      current.fields.type !== 'double'
   )
      return formatState(current.entry.info.id, { ...current.explicit, waterlogged: 'true' });
   if (
      fields.waterlogged === 'false' &&
      !explicit.waterlogged &&
      fields.type !== 'double' &&
      ((current.id === 'water' && current.fields.level === '0') ||
         current.fields.waterlogged === 'true')
   )
      return formatState(entry.info.id, { ...explicit, waterlogged: 'true' });
}

/**
 * Prepare a masked edit, memoizing combinations for repeated cells in large selections.
 * @param grid Private work area for this batch.
 * @param version Installed client ID.
 * @param input Requested block or air.
 * @param replace Optional exact state to match.
 * @param stack Whether to add to the current stack.
 * @returns A function accepting east, height and south coordinates and returning changed cell count.
 */
export function writer(
   grid: Grid,
   version: string,
   input: string,
   replace?: string,
   stack = false
) {
   const target = placement(version, input);
   const expected = replace === undefined ? undefined : placement(version, replace)[0];
   const assets = resources(version);
   const state = target[1] ? parse(assets, target[1]) : undefined;
   if (state?.fields.type === 'double' && state.fields.waterlogged === 'true')
      throw new UserError('Una losa doble ocupa toda la celda y no admite agua.');
   if (
      stack &&
      (!state ||
         (!state.id.endsWith('_slab') && !counts.some((key) => Object.hasOwn(state.fields, key))))
   )
      throw new UserError('Selecciona un bloque que se pueda apilar en la misma celda.');
   const combinations = new Map<string, [string, string]>();
   /**
    * Apply one instruction if the original state matches.
    * @param x Eastward position.
    * @param y Height.
    * @param z Southward position.
    * @returns Changed cell count.
    */
   return function write(x: number, y: number, z: number) {
      const cell = grid.at(x, y, z);
      if (expected !== undefined && expected !== (cell?.[3] ?? '')) return 0;
      let next = target;
      if (cell && state) {
         const previous = cell[4];
         let known = combinations.get(previous);
         if (!known) {
            const combined = combine(parse(assets, previous), state, stack, expected !== undefined);
            known = combined ? placement(version, combined) : target;
            combinations.set(previous, known);
         }
         next = known;
      }
      return Number(grid.place(x, y, z, ...next));
   };
}
