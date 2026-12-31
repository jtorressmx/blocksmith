import { stackProperties } from '../../../shared/materials.ts';
import type { Point } from '../../../shared/types.ts';
import { index } from '../../game/resources/catalog.ts';
import { companion } from '../../game/states/pairs.ts';
import { resources } from '../../game/resources/resources.ts';
import { formatState, parse, type State } from '../../game/states/state.ts';
import type { Blueprint } from '../geometry.ts';
import { Grid, placement } from '../grid.ts';
import { MAX_COORD, MIN_COORD, UserError } from '../limits.ts';

/**
 * Compose installed item variants, combine stacks or extinguish waterlogged flames on placement.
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
      const key = stackProperties.find((name) => Object.hasOwn(fields, name));
      if (!key) throw new UserError('Este bloque no se puede apilar en la misma celda.');
      const amount = String(Number(current.fields[key]) + Number(fields[key]));
      if (!entry.info.properties[key].includes(amount))
         throw new UserError('La cantidad supera el máximo de ' + id + ' por celda.');
      return formatState(entry.info.id, { ...current.explicit, ...explicit, [key]: amount });
   }
   if (replace) return;
   if (current.id === 'flower_pot') {
      const pot = 'potted_' + (id.endsWith('azalea') ? id + '_bush' : id);
      if (index(entry.assets).has(pot)) return pot;
   }
   if (current.id === 'cake' && current.fields.bites === '0' && fields.candles === '1') {
      const cake = index(entry.assets).get(id + '_cake');
      if (cake) return formatState(cake.info.id, explicit.lit ? { lit: explicit.lit } : {});
   }
   if (
      id === 'water' &&
      fields.level === '0' &&
      current.fields.waterlogged !== undefined &&
      current.fields.type !== 'double'
   )
      return formatState(
         current.entry.info.id,
         current.fields.waterlogged === 'true'
            ? current.explicit
            : {
                 ...current.explicit,
                 waterlogged: 'true',
                 ...(current.fields.lit && { lit: 'false' }),
              }
      );
   if (
      fields.waterlogged === 'false' &&
      !explicit.waterlogged &&
      fields.type !== 'double' &&
      ((current.id === 'water' && current.fields.level === '0') ||
         current.fields.waterlogged === 'true')
   )
      return formatState(entry.info.id, {
         ...explicit,
         waterlogged: 'true',
         ...(fields.lit && { lit: 'false' }),
      });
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
   const target = placement(version, input, grid.workshop);
   const expected =
      replace === undefined ? undefined : placement(version, replace, grid.workshop)[0];
   const assets = resources(version);
   const state = target[1] ? parse(assets, target[1], grid.workshop) : undefined;
   if (state?.fields.type === 'double' && state.fields.waterlogged === 'true')
      throw new UserError('Una losa doble ocupa toda la celda y no admite agua.');
   if (
      stack &&
      (!state ||
         (!state.id.endsWith('_slab') &&
            !stackProperties.some((key) => Object.hasOwn(state.fields, key))))
   )
      throw new UserError('Selecciona un bloque que se pueda apilar en la misma celda.');
   const combinations = new Map<string, [string, string]>();
   const pairs = new Map<string, ReturnType<typeof companion>>();
   /**
    * Reuse companion metadata for repeated placements in this operation.
    * @param key Normalized placement, empty for removal.
    * @returns Paired item metadata when required by the installation.
    */
   function pair(key: string) {
      if (!key) return;
      if (!pairs.has(key)) pairs.set(key, companion(parse(assets, key, grid.workshop)));
      return pairs.get(key);
   }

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
            const combined = combine(
               parse(assets, previous, grid.workshop),
               state,
               stack,
               expected !== undefined
            );
            known = combined ? placement(version, combined) : target;
            combinations.set(previous, known);
         }
         next = known;
      }
      if (cell?.[4] === next[1]) return 0;
      let writes = 0;
      const previous = cell && pair(cell[4]);
      const after = pair(next[1]);
      if (
         after?.automatic &&
         previous &&
         !previous.automatic &&
         previous.key === after.key &&
         previous.part !== after.part
      )
         throw new UserError('La posición corresponde a la segunda parte de otro bloque.');
      const samePair =
         previous &&
         after &&
         cell?.[4].split('[')[0] === next[1].split('[')[0] &&
         previous.delta.every((value, i) => value === after.delta[i]);
      if (cell && previous && !samePair) {
         const [dx, dy, dz] = previous.delta;
         const at: Point = [x + dx, y + dy, z + dz];
         if (at.every((n) => n >= MIN_COORD && n <= MAX_COORD)) {
            const other = grid.at(...at);
            const partner = other && pair(other[4]);
            if (
               (partner?.automatic && partner.input === cell[4]) ||
               (previous.automatic && other?.[4] === previous.input)
            )
               writes += Number(grid.place(...at, '', ''));
         }
      }
      if (after?.automatic) {
         const [dx, dy, dz] = after.delta;
         const at: Point = [x + dx, y + dy, z + dz];
         const other = grid.at(...at);
         if (
            other &&
            !(samePair && other[4] === previous.input) &&
            other[4] !== after.input &&
            !(other[3].startsWith('minecraft:water[') && state?.id === 'tall_seagrass')
         )
            throw new UserError(
               'La segunda parte de ' +
                  next[1].split('[')[0] +
                  ' necesita espacio en [' +
                  at.join(', ') +
                  '].'
            );
         writes += Number(grid.place(...at, ...placement(version, after.input)));
      }
      return writes + Number(grid.place(x, y, z, ...next));
   };
}

/**
 * Complete implicit pairs in a project seed without changing explicit half placements.
 * @param version Exact installation used for placement.
 * @param seed Template or initial sparse block layout.
 * @returns Validated author instructions, including the generated cells.
 */
export function initial(version: string, seed: Blueprint): Blueprint {
   const grid = new Grid(seed, version);
   const build = grid.compact(true);
   const assets = resources(version);
   const pairs = build.palette.map((input) => {
      const partner = companion(parse(assets, input));
      if (partner?.automatic) return partner;
   });
   if (!pairs.some(Boolean)) return build;
   for (const [x, y, z, index] of build.blocks) {
      const partner = pairs[index];
      if (!partner) continue;
      const [dx, dy, dz] = partner.delta;
      const at: Point = [x + dx, y + dy, z + dz];
      const other = grid.at(...at);
      if (other && other[4] !== partner.input)
         throw new UserError('La posición [' + at.join(', ') + '] ya está ocupada.');
      grid.place(...at, ...placement(version, partner.input));
   }
   return grid.compact(true);
}
