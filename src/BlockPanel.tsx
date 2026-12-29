import {
   Box,
   Boxes,
   ChevronDown,
   Maximize2,
   PanelLeftClose,
   PanelLeftOpen,
   SlidersHorizontal,
} from 'lucide-react';
import { useContext, useId, useState } from 'react';

import type { Build } from '../shared/types.ts';
import { BlockInventory } from './BlockInventory.tsx';
import { blockLabel, BlockNames } from './blockNames.ts';
import { Dialog } from './Controls.tsx';
import type { LayerSelection } from './LayerTools.tsx';
import type { Inspection } from './scene/inspection.ts';
import type { Mode } from './scene/motion.ts';
import { Swatch } from './Swatch.tsx';
import { useBlockOption } from './useBlockOption.ts';
import './block-panel.css';

/** Show a docked or floating inventory and the block under the pointer.
 * @param props Inspection panel data.
 * @param props.build Project providing the block count and model palette.
 * @param props.block Current hit, or null when pointing at empty space.
 * @param props.sidebar Prefer a sidebar when the camera and map permit it.
 * @param props.layers Height limits and selection shared with the viewer.
 * @param props.minimized Temporarily collapse the inventory without changing the saved preference.
 * @param props.mode Camera mode controlling inventory and elevation visibility.
 * @param props.elevation Current feet or flight layer, absent before the first frame.
 * @returns Block details, inventory controls and optional expanded materials dialog.
 */
export function BlockPanel({
   build,
   block,
   sidebar,
   layers,
   minimized,
   mode,
   elevation,
}: {
   build: Build;
   block: Inspection | null;
   sidebar: boolean;
   layers: LayerSelection;
   minimized: boolean;
   mode: Mode;
   elevation?: number;
}) {
   const immersive = mode !== 'orbit';
   const docked = sidebar && !immersive && !minimized;
   const [open, toggle] = useBlockOption('panel');
   const [wide, resize] = useBlockOption('wide', false);
   const [quantities, toggleQuantities] = useBlockOption('quantities');
   const [inspection, toggleInspection] = useBlockOption('inspection');
   const [coordinates, toggleCoordinates] = useBlockOption('coordinates');
   const [expanded, setExpanded] = useState(false);
   const titles = useContext(BlockNames);
   const id = useId();
   const options = useId();
   const label = open ? 'Ocultar materiales' : 'Mostrar materiales';
   const resizeLabel = wide ? 'Contraer barra de bloques' : 'Ampliar barra de bloques';
   const compact = docked && !wide;
   const showList = docked || (!minimized && !immersive && open);
   const summary = (
      <>
         <Boxes size={18} aria-hidden="true" />
         <strong>Materiales</strong>
      </>
   );

   const maximize = (
      <button
         className="icon"
         aria-label="Ampliar materiales"
         title="Ampliar materiales"
         aria-haspopup="dialog"
         onClick={() => setExpanded(true)}
      >
         <Maximize2 size={17} />
      </button>
   );

   return (
      <>
         <aside
            className={docked ? 'block-panel block-sidebar' : 'block-panel float'}
            data-compact={compact || undefined}
            data-immersive={immersive}
            aria-label="Información de bloques"
         >
            {docked ? (
               <div className="sidebar-heading">
                  <button
                     className="icon"
                     aria-label={resizeLabel}
                     title={resizeLabel}
                     aria-expanded={wide}
                     aria-controls={id}
                     onClick={resize}
                  >
                     {wide ? (
                        <PanelLeftClose size={19} aria-hidden="true" />
                     ) : (
                        <PanelLeftOpen size={19} aria-hidden="true" />
                     )}
                  </button>
                  {wide && <strong>Materiales</strong>}
               </div>
            ) : immersive ? (
               <div className="block-heading row">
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
                     <div className="block-heading row grow">{summary}</div>
                  ) : (
                     <button
                        type="button"
                        className="block-heading row grow"
                        aria-expanded={open}
                        aria-controls={id}
                        aria-label={label}
                        title={label}
                        onClick={toggle}
                     >
                        {summary}
                        <ChevronDown size={18} />
                     </button>
                  )}
                  {maximize}
               </div>
            )}
            <div className="block-details" id={id} hidden={!showList}>
               {showList && (
                  <BlockInventory
                     build={build}
                     {...layers}
                     compact={compact}
                     quantities={!docked || quantities}
                  />
               )}
            </div>
            {(!docked || (inspection && (!compact || block))) && (
               <div className={compact ? 'block-hit float' : 'block-hit'}>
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
                  {(!docked || coordinates) && (
                     <div className="row">
                        {['X', 'Y', 'Z'].map((axis, index) => (
                           <span key={axis}>
                              <b>{axis}</b> {block?.position[index] ?? '—'}
                           </span>
                        ))}
                     </div>
                  )}
               </div>
            )}
            {docked && (
               <footer className="sidebar-actions">
                  <button
                     className="icon"
                     aria-label="Ajustes de bloques"
                     title="Ajustes de bloques"
                     popoverTarget={options}
                  >
                     <SlidersHorizontal size={18} />
                     {wide && <span>Ajustes de bloques</span>}
                  </button>
                  <div
                     id={options}
                     popover="auto"
                     className="block-options float"
                     role="group"
                     aria-label="Ajustes de bloques"
                  >
                     <strong>Ajustes de bloques</strong>
                     <label className="row">
                        Cantidades
                        <input
                           className="switch"
                           type="checkbox"
                           checked={quantities}
                           onChange={toggleQuantities}
                        />
                     </label>
                     <label className="row">
                        Información al apuntar
                        <input
                           className="switch"
                           type="checkbox"
                           checked={inspection}
                           onChange={toggleInspection}
                        />
                     </label>
                     <label className="row">
                        Coordenadas
                        <input
                           className="switch"
                           type="checkbox"
                           checked={coordinates}
                           disabled={!inspection}
                           onChange={toggleCoordinates}
                        />
                     </label>
                  </div>
                  {maximize}
               </footer>
            )}
         </aside>
         {expanded && (
            <Dialog title="Materiales" close={() => setExpanded(false)}>
               <div className="inventory-expanded stack">
                  <BlockInventory build={build} {...layers} showStacks />
               </div>
            </Dialog>
         )}
      </>
   );
}
