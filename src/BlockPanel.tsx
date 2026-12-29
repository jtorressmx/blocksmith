import { Box, Boxes, ChevronDown, Maximize2 } from 'lucide-react';
import { useContext, useId, useState } from 'react';

import type { Build } from '../shared/types.ts';
import { BlockInventory } from './BlockInventory.tsx';
import { blockLabel, BlockNames } from './blockNames.ts';
import { Dialog } from './Controls.tsx';
import { inventory, type InventoryScope } from './inventory.ts';
import type { Inspection } from './scene/inspection.ts';
import type { Mode } from './scene/motion.ts';
import { Swatch } from './Swatch.tsx';
import { number } from './workspace.ts';
import './block-panel.css';

/** Restore the most recent panel state for this window. No inputs.
 * @returns True by default, including when session storage is not available.
 */
function panelVisible() {
   try {
      return sessionStorage.getItem('block-panel') !== 'hidden';
   } catch {
      return true;
   }
}

/** Keep the inspected block visible independently of the collapsible inventory.
 * @param props Inspection panel data.
 * @param props.build Project providing the block count and model palette.
 * @param props.block Current hit, or null when pointing at empty space.
 * @param props.scope Full inventory, layer directory or selected height.
 * @param props.change Receives the new inventory scope and synchronizes the model.
 * @param props.minimized Temporarily collapse the inventory without changing the saved preference.
 * @param props.mode Camera mode controlling inventory and elevation visibility.
 * @param props.elevation Current feet or flight layer, absent before the first frame.
 * @returns A collapsible inventory, expanded materials dialog and persistent inspection area.
 */
export function BlockPanel({
   build,
   block,
   scope,
   change,
   minimized,
   mode,
   elevation,
}: {
   build: Build;
   block: Inspection | null;
   scope: InventoryScope;
   change: (scope: InventoryScope) => void;
   minimized: boolean;
   mode: Mode;
   elevation?: number;
}) {
   const immersive = mode !== 'orbit';
   const [open, setOpen] = useState(panelVisible);
   const [expanded, setExpanded] = useState(false);
   const titles = useContext(BlockNames);
   const id = useId();
   const label = open ? 'Ocultar materiales' : 'Mostrar materiales';
   const directory = !immersive && scope === 'layers';
   const count =
      immersive || scope === undefined
         ? build.count
         : scope === 'layers'
           ? inventory(build).heights.length
           : (inventory(build).layers.get(scope)?.count ?? 0);
   const unit = (directory ? 'capa' : 'bloque') + (count === 1 ? '' : 's');
   const total = number(count) + ' ' + unit;
   const summary = (
      <>
         <Boxes size={18} />
         <strong>{total}</strong>
      </>
   );

   /** Toggle only the material list, even if storage is unavailable. No inputs.
    * @returns Nothing.
    */
   function toggle() {
      setOpen(!open);
      try {
         sessionStorage.setItem('block-panel', open ? 'hidden' : 'visible');
      } catch {
         return;
      }
   }

   return (
      <>
         <aside
            className="block-panel float"
            data-immersive={immersive}
            aria-label="Información de bloques"
         >
            {immersive ? (
               <div className="block-count row">
                  {summary}
                  {elevation !== undefined && (
                     <span className="muted">
                        {mode === 'walk' ? 'Pies' : 'Vuelo'} Y {elevation}
                     </span>
                  )}
               </div>
            ) : (
               <div className="row inventory-heading">
                  {minimized ? (
                     <div className="block-count row grow">{summary}</div>
                  ) : (
                     <button
                        type="button"
                        className="block-count row grow"
                        aria-expanded={open}
                        aria-controls={id}
                        aria-label={total + ', ' + label}
                        title={label}
                        onClick={toggle}
                     >
                        {summary}
                        <ChevronDown size={18} />
                     </button>
                  )}
                  <button
                     className="icon"
                     aria-label="Ampliar materiales"
                     title="Ampliar materiales"
                     aria-haspopup="dialog"
                     onClick={() => setExpanded(true)}
                  >
                     <Maximize2 size={17} />
                  </button>
               </div>
            )}
            <div className="block-details" id={id} hidden={minimized || !open}>
               {open && !immersive && (
                  <BlockInventory build={build} scope={scope} change={change} />
               )}
            </div>
            <div className="block-hit">
               {block ? (
                  <Swatch build={build} state={block.state} />
               ) : (
                  <span className="swatch muted" aria-hidden="true">
                     <Box size={28} />
                  </span>
               )}
               <strong dir="auto">
                  {block ? blockLabel(titles, block.state.split('[')[0]) : 'Apunta al modelo'}
               </strong>
               <div className="row">
                  {['X', 'Y', 'Z'].map((axis, index) => (
                     <span key={axis}>
                        <b>{axis}</b> {block?.position[index] ?? '—'}
                     </span>
                  ))}
               </div>
            </div>
         </aside>
         {expanded && (
            <Dialog title={'Materiales · ' + total} close={() => setExpanded(false)}>
               <div className="inventory-expanded stack">
                  <BlockInventory build={build} scope={scope} change={change} showStacks />
               </div>
            </Dialog>
         )}
      </>
   );
}
