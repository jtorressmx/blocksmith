import { memo, useContext, useMemo, useState } from 'react';

import type { Build } from '../shared/types.ts';
import { blockLabel, BlockNames } from './blockNames.ts';
import { SearchBox } from './Controls.tsx';
import { inventory } from './inventory.ts';
import { Swatch } from './Swatch.tsx';
import { fold, inventoryCount, number } from './workspace.ts';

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
 * @param props.bottom Y coordinate corresponding to layer one.
 * @param props.height Exact Y coordinate to inspect, omitted for the complete inventory.
 * @param props.showStacks Include stack capacity and occupied slots in the expanded view.
 * @param props.compact Show a column of previews with names in tooltips instead of the filter.
 * @param props.quantities Show the required item counts beside each preview.
 * @returns A search field and material rows ordered by usage.
 */
export const MaterialList = memo(function MaterialList({
   build,
   bottom,
   height,
   showStacks = false,
   compact = false,
   quantities = true,
}: {
   build: Build;
   bottom: number;
   height?: number;
   showStacks?: boolean;
   compact?: boolean;
   quantities?: boolean;
}) {
   const [query, search] = useState('');
   const titles = useContext(BlockNames);
   const term = compact ? '' : fold(query);
   const identifier = term.replaceAll(' ', '_');
   const totals = useMemo(() => {
      const { items, layers } = inventory(build);
      const source = height === undefined ? items : layers.get(height);
      return source ? [...source].sort((a, b) => b[1] - a[1]) : [];
   }, [build, height]);
   const matches = term
      ? totals.filter(
           ([id]) => id.includes(identifier) || fold(blockLabel(titles, id)).includes(term)
        )
      : totals;
   return (
      <>
         {!compact && <SearchBox label="Buscar materiales..." value={query} change={search} />}
         <ul
            className="material-list"
            aria-label={
               height === undefined
                  ? 'Materiales del proyecto'
                  : 'Materiales de la capa ' + (height - bottom + 1)
            }
         >
            {!matches.length && (
               <li className="muted" role="status">
                  {totals.length
                     ? 'Sin resultados'
                     : height === undefined
                       ? 'Sin materiales adicionales'
                       : 'Capa vacía'}
               </li>
            )}
            {matches.map(([id, qty]) => {
               const size = showStacks && qty ? build.stackSizes?.[id] : undefined;
               const name = blockLabel(titles, id);
               const total = qty ? number(qty) : 'Incluido';
               const hint = compact ? name + ' · ' + total : undefined;
               return (
                  <li key={id} className="row" aria-label={hint}>
                     <Swatch build={build} state={id} />
                     {!compact && (
                        <div className="grow material-name">
                           <bdi>{name}</bdi>
                           {showStacks && qty > 0 && (
                              <div className="stack-count muted">
                                 {size ? `${size} por stack` : 'Sin equivalencia de stack'}
                              </div>
                           )}
                        </div>
                     )}
                     {quantities && (
                        <div className="material-total">
                           <strong>{compact && qty ? inventoryCount(qty) : total}</strong>
                           {size && <span className="muted"> · {stackLabel(qty, size)}</span>}
                        </div>
                     )}
                  </li>
               );
            })}
         </ul>
      </>
   );
});
