import { Boxes, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useContext, useId, useState } from 'react';

import type { Build } from '../shared/types.ts';
import { blockLabel, BlockNames } from './blockNames.ts';
import type { Inspection } from './scene/inspection.ts';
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

/** Show the build total and live block under the pointer or reticle.
 * @param props Inspection panel data.
 * @param props.build Project providing the block count and model palette.
 * @param props.block Current hit, or null when pointing at empty space.
 * @param props.immersive Whether the camera holds the pointer for movement.
 * @returns A collapsible overlay that lets the pointer pass through its readout.
 */
export function BlockPanel({
   build,
   block,
   immersive,
}: {
   build: Build;
   block: Inspection | null;
   immersive: boolean;
}) {
   const [open, setOpen] = useState(panelVisible);
   const { count } = build;
   const titles = useContext(BlockNames);
   const id = useId();
   const label = open ? 'Ocultar información de bloques' : 'Mostrar información de bloques';

   /** Toggle the panel for this window even if storage is unavailable. No inputs.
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

   if (immersive && !open) return null;
   return (
      <aside
         className="block-panel float"
         data-immersive={immersive}
         aria-label="Información de bloques"
      >
         {!immersive && (
            <button
               aria-expanded={open}
               aria-controls={id}
               aria-label={label}
               title={label}
               onClick={toggle}
            >
               {open ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
            </button>
         )}
         <div id={id} hidden={!open}>
            <div className="block-count row">
               <Boxes size={18} />
               <strong>
                  {number(count)} {count === 1 ? 'bloque' : 'bloques'}
               </strong>
            </div>
            {block && (
               <div className="block-hit">
                  <Swatch build={build} state={block.state} />
                  <strong dir="auto">{blockLabel(titles, block.state.split('[')[0])}</strong>
                  <div className="row">
                     {['X', 'Y', 'Z'].map((axis, index) => (
                        <span key={axis}>
                           <b>{axis}</b> {block.position[index]}
                        </span>
                     ))}
                  </div>
               </div>
            )}
         </div>
      </aside>
   );
}
