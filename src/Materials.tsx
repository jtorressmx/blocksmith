import { memo, useContext, useState } from 'react';

import { quantity } from '../shared/materials.ts';
import type { Build } from '../shared/types.ts';
import { blockLabel, BlockNames } from './blockNames.ts';
import { SearchBox } from './Controls.tsx';
import { Swatch } from './Swatch.tsx';
import { fold, number } from './workspace.ts';

const inventories = new WeakMap<Build, [string, number][]>();

/** Aggregate required items by base ID once per snapshot across panel toggles.
 * @param build Immutable project snapshot.
 * @returns Shared material totals, highest usage first.
 */
function counts(build: Build) {
   const cached = inventories.get(build);
   if (cached) return cached;
   const totals = new Map<string, number>();
   const names = build.palette.map((s) => s.split('[')[0]);
   const items = build.palette.map(quantity);
   for (const [, , , index] of build.blocks) {
      if (!items[index]) continue;
      const name = names[index];
      totals.set(name, (totals.get(name) ?? 0) + items[index]);
   }
   const sorted = [...totals].sort((a, b) => b[1] - a[1]);
   inventories.set(build, sorted);
   return sorted;
}

/** Count occupied stacks, rounding partial stacks up.
 * @param qty Total placement items.
 * @param size Maximum items per stack.
 * @returns Localized whole stack count.
 */
function stackLabel(qty: number, size: number) {
   const stacks = Math.ceil(qty / size);
   return stacks === 1 ? '1 stack' : number(stacks) + ' stacks';
}

/** Filter the panel inventory by localized name or block identifier.
 * @param props Inventory options.
 * @param props.build Project snapshot.
 * @param props.showStacks Include stack capacity and occupied slots in the expanded view.
 * @returns A search field and material rows ordered by usage.
 */
export const MaterialList = memo(function MaterialList({
   build,
   showStacks = false,
}: {
   build: Build;
   showStacks?: boolean;
}) {
   const [query, search] = useState('');
   const titles = useContext(BlockNames);
   const term = fold(query);
   const identifier = term.replaceAll(' ', '_');
   const totals = counts(build);
   const matches = term
      ? totals.filter(
           ([id]) => id.includes(identifier) || fold(blockLabel(titles, id)).includes(term)
        )
      : totals;
   return (
      <>
         <SearchBox label="Buscar materiales..." value={query} change={search} />
         <ul className="material-list" aria-label="Materiales del proyecto">
            {!matches.length && (
               <li className="muted" role="status">
                  {totals.length ? 'Sin resultados' : 'Sin materiales adicionales'}
               </li>
            )}
            {matches.map(([id, qty]) => {
               const size = showStacks ? build.stackSizes?.[id] : undefined;
               return (
                  <li key={id} className="row">
                     <Swatch build={build} state={id} />
                     <div className="grow material-name">
                        <bdi>{blockLabel(titles, id)}</bdi>
                        {showStacks && (
                           <div className="stack-count muted">
                              {size ? `${size} por stack` : 'Sin equivalencia de stack'}
                           </div>
                        )}
                     </div>
                     <div className="material-total">
                        <strong>{number(qty)}</strong>
                        {size && <span className="muted"> · {stackLabel(qty, size)}</span>}
                     </div>
                  </li>
               );
            })}
         </ul>
      </>
   );
});
