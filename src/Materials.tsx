import { memo, useContext, useState } from 'react';

import type { Build } from '../shared/types.ts';
import { blockLabel, BlockNames } from './blockNames.ts';
import { SearchBox } from './Controls.tsx';
import { inventory } from './inventory.ts';
import { Swatch } from './Swatch.tsx';
import { fold, number } from './workspace.ts';

/** Filter the full inventory by localized name or block identifier.
 * @param props Inventory options.
 * @param props.build Project snapshot.
 * @param props.showStacks Include stack capacity and occupied slots in the materials page.
 * @param props.compact Show a column of previews with names in tooltips instead of the filter.
 * @param props.quantities Show item counts in expanded inventory rows.
 * @returns A search field and material rows ordered by usage.
 */
export const MaterialList = memo(function MaterialList({
   build,
   showStacks = false,
   compact = false,
   quantities = true,
}: {
   build: Build;
   showStacks?: boolean;
   compact?: boolean;
   quantities?: boolean;
}) {
   const [query, search] = useState('');
   const titles = useContext(BlockNames);
   const term = compact ? '' : fold(query);
   const identifier = term.replaceAll(' ', '_');
   const totals = inventory(build);
   const matches = term
      ? totals.filter(
           ([id]) => id.includes(identifier) || fold(blockLabel(titles, id)).includes(term)
        )
      : totals;
   const filter = !compact && (
      <SearchBox label="Buscar materiales..." value={query} change={search} />
   );
   const label = 'Materiales del proyecto';
   const empty = term ? 'Sin resultados' : 'Sin materiales adicionales';
   if (showStacks) {
      return (
         <>
            {filter}
            <div
               className="inventory-scroll"
               role="region"
               aria-label="Lista de materiales"
               tabIndex={0}
            >
               <div className="inventory-table">
                  <table aria-label={label}>
                     <thead>
                        <tr>
                           <th scope="col">Material</th>
                           <th scope="col">Cantidad</th>
                           <th scope="col" className="stack-size">
                              Por stack
                           </th>
                           <th scope="col">Stacks</th>
                        </tr>
                     </thead>
                     <tbody>
                        {matches.map(([id, qty]) => {
                           const size = build.stackSizes?.[id];
                           return (
                              <tr key={id}>
                                 <th scope="row">
                                    <div className="row">
                                       <Swatch build={build} state={id} />
                                       <bdi>{blockLabel(titles, id)}</bdi>
                                    </div>
                                 </th>
                                 <td>
                                    <strong>{number(qty)}</strong>
                                 </td>
                                 <td className="stack-size">{size || '—'}</td>
                                 <td>{size ? number(Math.ceil(qty / size)) : '—'}</td>
                              </tr>
                           );
                        })}
                     </tbody>
                  </table>
                  {!matches.length && (
                     <p className="muted" role="status">
                        {empty}
                     </p>
                  )}
               </div>
            </div>
         </>
      );
   }
   return (
      <>
         {filter}
         <ul className="material-list" aria-label={label}>
            {!matches.length && (
               <li className="muted" role="status">
                  {empty}
               </li>
            )}
            {matches.map(([id, qty]) => {
               const name = blockLabel(titles, id);
               return (
                  <li key={id} className="row" aria-label={compact ? name : undefined}>
                     <Swatch build={build} state={id} />
                     {!compact && (
                        <div className="grow material-name">
                           <bdi>{name}</bdi>
                        </div>
                     )}
                     {!compact && quantities && (
                        <div className="material-total">
                           <strong>{number(qty)}</strong>
                        </div>
                     )}
                  </li>
               );
            })}
         </ul>
      </>
   );
});
