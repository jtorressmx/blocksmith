import { useContext, useMemo, useState } from 'react';

import type { Build } from '../shared/types.ts';
import { BlockNames } from './blockNames.ts';
import { Dialog, SearchBox } from './Controls.tsx';
import { Swatch } from './Swatch.tsx';
import { fold, number } from './workspace.ts';

/** Count exact state placements and aggregate them by base ID.
 * @param build Project snapshot.
 * @returns Highest usage first.
 */
function counts(build: Build) {
   const totals = new Map<string, number>();
   const names = build.palette.map((s) => s.split('[')[0]);
   for (const block of build.blocks) {
      const name = names[block[3]];
      totals.set(name, (totals.get(name) ?? 0) + 1);
   }
   return [...totals].sort((a, b) => b[1] - a[1]);
}

/** List block counts for construction planning.
 * @param props Dialog data.
 * @param props.build Project geometry.
 * @param props.close Dismiss callback without inputs.
 * @returns Filterable inventory.
 */
export function Materials({ build, close }: { build: Build; close: () => void }) {
   const totals = useMemo(() => counts(build), [build]);
   const [query, search] = useState('');
   const titles = useContext(BlockNames);
   const term = fold(query);
   const identifier = term.replaceAll(' ', '_');
   return (
      <Dialog title="Materiales" close={close}>
         <p className="muted">
            {number(build.count)} posiciones ocupadas · {number(totals.length)} tipos de bloque ·
            Java {build.version}
         </p>
         <SearchBox label="Buscar por nombre o ID..." value={query} change={search} />
         {totals
            .filter(([id]) => id.includes(identifier) || fold(titles.get(id) ?? '').includes(term))
            .map(([id, qty]) => (
               <div key={id} className="row">
                  <Swatch version={build.version} id={id} />
                  <span className="grow">
                     <bdi>{titles.get(id)}</bdi>
                     <code className="material-id muted">{id}</code>
                  </span>
                  <strong>{number(qty)}</strong>
               </div>
            ))}
      </Dialog>
   );
}
