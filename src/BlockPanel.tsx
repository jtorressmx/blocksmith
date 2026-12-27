import { Boxes, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useContext, useId, useState } from 'react';

import { BlockNames } from './blockNames.ts';
import type { Inspection } from './scene/inspection.ts';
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
 * @param props.count Number of occupied cells in the complete project.
 * @param props.block Current hit, or null when pointing at empty space.
 * @param props.immersive Whether the camera holds the pointer for movement.
 * @returns A collapsible overlay that lets the pointer pass through its readout.
 */
export function BlockPanel({
   count,
   block,
   immersive,
}: {
   count: number;
   block: Inspection | null;
   immersive: boolean;
}) {
   const [open, setOpen] = useState(panelVisible);
   const titles = useContext(BlockNames);
   const blockId = block?.state.split('[')[0];
   const name = blockId && titles.get(blockId);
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
                  {name && <strong>{name}</strong>}
                  <code className="muted">{blockId}</code>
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
