import {
   ArrowLeft,
   Box,
   Boxes,
   ChevronDown,
   ChevronRight,
   Maximize2,
   PanelLeftClose,
   PanelLeftOpen,
} from 'lucide-react';
import { type ReactNode, useContext, useId, useLayoutEffect, useRef } from 'react';

import type { Build, Point } from '../shared/types.ts';
import { blockLabel, BlockNames } from './blockNames.ts';
import { MaterialList } from './Materials.tsx';
import type { Inspection } from './scene/inspection.ts';
import type { Mode } from './scene/motion.ts';
import { Swatch } from './Swatch.tsx';
import { useBlockOption } from './useBlockOption.ts';
import './block-panel.css';

/** Keep block details visible independently of the sidebar.
 * @param props Inspection data.
 * @param props.build Current project or zone supplying block previews.
 * @param props.offset World displacement of the displayed coordinates.
 * @param props.block Current hit, or null when pointing at empty space.
 * @returns The block name and coordinates or an idle prompt.
 */
export function BlockInfo({
   build,
   block,
   offset,
}: {
   build: Build;
   block: Inspection | null;
   offset: Point;
}) {
   const titles = useContext(BlockNames);
   return (
      <div className="block-hit float">
         {block ? (
            <Swatch build={build} state={block.state} />
         ) : (
            <span className="swatch muted" aria-hidden="true">
               <Box size={28} />
            </span>
         )}
         <strong className="ellipsis" dir="auto">
            {block ? blockLabel(titles, block.state.split('[')[0]) : 'Apunta al modelo'}
         </strong>
         <div className="row">
            {['X', 'Y', 'Z'].map((axis, index) => (
               <span key={axis}>
                  <b>{axis}</b> {block ? block.position[index] + offset[index] : '—'}
               </span>
            ))}
         </div>
      </div>
   );
}

/** Show a docked or floating inventory.
 * @param props Inspection panel data.
 * @param props.build Project providing the block count and model palette.
 * @param props.sidebar Prefer a sidebar when the camera and map permit it.
 * @param props.mapAction Directory button for the sidebar menu.
 * @param props.inventoryOpen Whether materials are selected in the sidebar.
 * @param props.showInventory Select materials with true or return to the menu with false.
 * @param props.openMaterials Open the materials page without arguments.
 * @param props.minimized Temporarily collapse the inventory without changing the saved preference.
 * @param props.mode Camera mode controlling inventory and elevation visibility.
 * @param props.elevation Current feet or flight layer, absent before the first frame.
 * @returns A menu or inventory with a page launcher and a quantity switch in expanded layouts.
 */
export function BlockPanel({
   build,
   sidebar,
   mapAction,
   inventoryOpen,
   showInventory,
   openMaterials,
   minimized,
   mode,
   elevation,
}: {
   build: Build;
   sidebar: boolean;
   mapAction: ReactNode;
   inventoryOpen: boolean;
   showInventory: (open: boolean) => void;
   openMaterials: () => void;
   minimized: boolean;
   mode: Mode;
   elevation?: number;
}) {
   const immersive = mode !== 'orbit';
   const docked = sidebar && !immersive && !minimized;
   const [open, toggle] = useBlockOption('panel');
   const [wide, resize] = useBlockOption('wide', false);
   const [quantities, toggleQuantities] = useBlockOption('quantities');
   const id = useId();
   const label = open ? 'Ocultar materiales' : 'Mostrar materiales';
   const resizeLabel = wide ? 'Contraer barra de bloques' : 'Ampliar barra de bloques';
   const menu = docked && !inventoryOpen;
   const sectionButton = useRef<HTMLButtonElement>(null);
   const previous = useRef(inventoryOpen);
   useLayoutEffect(() => {
      if (docked && previous.current !== inventoryOpen) sectionButton.current?.focus();
      previous.current = inventoryOpen;
   }, [docked, inventoryOpen]);
   const compact = docked && !menu && !wide;
   const showList = docked ? inventoryOpen : !minimized && !immersive && open;
   const summary = (
      <>
         <Boxes size={18} aria-hidden="true" />
         <strong>Materiales</strong>
      </>
   );

   const materialsButton = (
      <button
         className="icon"
         aria-label="Ver materiales en página completa"
         title="Ver materiales en página completa"
         onClick={openMaterials}
      >
         <Maximize2 size={17} />
      </button>
   );

   return (
      <aside
         className={docked ? 'block-panel block-sidebar' : 'block-panel float'}
         data-compact={compact || undefined}
         data-immersive={immersive}
         data-menu={menu || undefined}
         aria-label={menu ? 'Menú lateral' : 'Información de bloques'}
      >
         {menu ? (
            <nav className="sidebar-menu" aria-label="Secciones">
               <h2>Menú</h2>
               <button
                  ref={sectionButton}
                  className="menu-entry"
                  onClick={() => showInventory(true)}
               >
                  <Boxes size={18} />
                  <span className="grow">Materiales</span>
                  <ChevronRight size={16} />
               </button>
               {mapAction}
            </nav>
         ) : docked ? (
            <div className="sidebar-heading">
               <button
                  ref={sectionButton}
                  className="icon"
                  title="Volver al menú"
                  aria-label="Volver al menú"
                  onClick={() => showInventory(false)}
               >
                  <ArrowLeft size={20} />
               </button>
               {wide && <strong className="grow ellipsis">Materiales</strong>}
               {wide && materialsButton}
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
            </div>
         ) : immersive ? (
            <div className="block-heading row">
               {summary}
               {elevation !== undefined && <span className="muted">Vuelo Y {elevation}</span>}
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
               {materialsButton}
            </div>
         )}
         <div className="block-details" id={id} hidden={!showList}>
            {showList && (
               <>
                  {!compact && (
                     <label
                        className="quantity-toggle row"
                        title={quantities ? 'Ocultar cantidades' : 'Mostrar cantidades'}
                     >
                        <span>Cantidades</span>
                        <input
                           className="switch"
                           type="checkbox"
                           role="switch"
                           aria-label="Mostrar cantidades"
                           checked={quantities}
                           onChange={toggleQuantities}
                        />
                     </label>
                  )}
                  <MaterialList build={build} compact={compact} quantities={quantities} />
               </>
            )}
         </div>
         {compact && <footer className="sidebar-actions">{materialsButton}</footer>}
      </aside>
   );
}
