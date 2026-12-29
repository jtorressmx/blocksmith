import { Boxes, ChevronLeft, ChevronRight, Layers, List } from 'lucide-react';
import { memo, useLayoutEffect, useRef } from 'react';

import type { Build } from '../shared/types.ts';
import { inventory, type InventoryScope } from './inventory.ts';
import { MaterialList } from './Materials.tsx';
import { inventoryCount, number } from './workspace.ts';

/** Switch between the complete inventory, a height directory and a single layer's materials.
 * @param props Inventory view and display options.
 * @param props.build Current project or zone snapshot.
 * @param props.scope Selected height, layer directory or full inventory.
 * @param props.change Receives the new inventory scope and updates the viewport cutoff.
 * @param props.compact Use the narrow rail layout.
 * @param props.quantities Show quantities beside materials.
 * @param props.showStacks Include stack equivalents in the larger dialog.
 * @returns Scope controls, occupied heights or the corresponding material list.
 */
export const BlockInventory = memo(function BlockInventory({
   build,
   scope,
   change,
   compact = false,
   quantities = true,
   showStacks = false,
}: {
   build: Build;
   scope: InventoryScope;
   change: (scope: InventoryScope) => void;
   compact?: boolean;
   quantities?: boolean;
   showStacks?: boolean;
}) {
   const { heights, layers } = inventory(build);
   const height = typeof scope === 'number' ? scope : undefined;
   const previous = height === undefined ? undefined : heights.findLast((y) => y < height);
   const next = height === undefined ? undefined : heights.find((y) => y > height);
   const directory = useRef<HTMLOListElement>(null);
   const lastHeight = useRef<number>(undefined);
   useLayoutEffect(
      /** Restore the last inspected row after browsing a layer's materials. No inputs.
       * @returns Nothing. Missing or empty heights leave the list at its default position.
       */
      function restoreHeight() {
         if (scope !== 'layers') {
            lastHeight.current = scope;
            return;
         }
         const list = directory.current;
         if (!list || lastHeight.current === undefined) return;
         const index = heights.indexOf(lastHeight.current);
         list.children[index]?.scrollIntoView({ block: 'center' });
      },
      [scope, heights]
   );
   return (
      <>
         <div className="inventory-tabs" role="group" aria-label="Ver bloques">
            <button
               aria-pressed={scope === undefined}
               title="Todos los bloques"
               onClick={() => change(undefined)}
            >
               <Boxes size={17} aria-hidden="true" />
               Todos
            </button>
            <button
               aria-pressed={scope !== undefined}
               title="Ver bloques por capa"
               onClick={() => change('layers')}
            >
               <Layers size={17} aria-hidden="true" />
               Capas
            </button>
         </div>
         {scope === 'layers' ? (
            <ol ref={directory} className="inventory-layers" aria-label="Bloques por capa">
               {heights.map((y) => {
                  const count = layers.get(y)?.count ?? 0;
                  const total = number(count) + (count === 1 ? ' bloque' : ' bloques');
                  return (
                     <li key={y}>
                        <button
                           aria-label={'Capa Y ' + y + ', ' + total}
                           title={compact ? total : undefined}
                           onClick={() => change(y)}
                        >
                           <strong>Y {y}</strong>
                           <span>{compact ? inventoryCount(count) : total}</span>
                           {!compact && <ChevronRight size={16} aria-hidden="true" />}
                        </button>
                     </li>
                  );
               })}
            </ol>
         ) : (
            <>
               {height !== undefined && (
                  <div className="inventory-step">
                     <button
                        title="Capa anterior"
                        aria-label="Capa anterior"
                        disabled={previous === undefined}
                        onClick={() => change(previous)}
                     >
                        <ChevronLeft size={18} />
                     </button>
                     <button
                        title="Volver a la lista de capas"
                        aria-label={'Capa Y ' + height + ', volver a la lista de capas'}
                        onClick={() => change('layers')}
                     >
                        {!compact && <List size={16} aria-hidden="true" />}
                        {compact ? 'Y ' : 'Capa Y '}
                        {height}
                     </button>
                     <button
                        title="Capa siguiente"
                        aria-label="Capa siguiente"
                        disabled={next === undefined}
                        onClick={() => change(next)}
                     >
                        <ChevronRight size={18} />
                     </button>
                  </div>
               )}
               <MaterialList
                  key={height ?? 'all'}
                  build={build}
                  height={height}
                  compact={compact}
                  quantities={quantities}
                  showStacks={showStacks}
               />
            </>
         )}
      </>
   );
});
