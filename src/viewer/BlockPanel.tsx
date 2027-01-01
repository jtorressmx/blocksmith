import {
   ArrowLeft,
   Box,
   Boxes,
   ChevronDown,
   ChevronRight,
   Layers,
   Maximize2,
   PanelLeftClose,
   PanelLeftOpen,
} from 'lucide-react';
import { type ReactNode, useContext, useId, useLayoutEffect, useRef } from 'react';

import type { Build, Point } from '@shared/types.ts';
import { blockLabel, BlockNames } from '@/blocks/blockNames.ts';
import { MaterialList } from '@/blocks/Materials.tsx';
import type { Inspection } from '@/scene/inspection.ts';
import { Swatch } from '@/blocks/Swatch.tsx';
import { useBlockOption } from '@/viewer/useBlockOption.ts';
import './block-panel.css';

export type SidebarSection = 'menu' | 'materials' | 'layers';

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

/** Show the viewer menu, layer controls or material inventory.
 * @param props Inspection panel data.
 * @param props.build Project providing the block count and model palette.
 * @param props.sidebar Prefer a sidebar when the camera and map permit it.
 * @param props.mapAction Directory button for the sidebar menu.
 * @param props.section Current sidebar section.
 * @param props.openSection Receives the requested section.
 * @param props.layers Visible layer selector and reset action.
 * @param props.openMaterials Open the materials page without arguments.
 * @param props.minimized Temporarily collapse the inventory without changing the saved preference.
 * @returns The current section or the minimized inventory while using the map.
 */
export function BlockPanel({
   build,
   sidebar,
   mapAction,
   section,
   openSection,
   layers,
   openMaterials,
   minimized,
}: {
   build: Build;
   sidebar: boolean;
   mapAction: ReactNode;
   section: SidebarSection;
   openSection: (section: SidebarSection) => void;
   layers: ReactNode;
   openMaterials: () => void;
   minimized: boolean;
}) {
   const docked = sidebar && !minimized;
   const [open, toggle] = useBlockOption('panel');
   const [wide, resize] = useBlockOption('wide', false);
   const [quantities, toggleQuantities] = useBlockOption('quantities');
   const id = useId();
   const label = open ? 'Ocultar materiales' : 'Mostrar materiales';
   const resizeLabel = wide ? 'Contraer barra de bloques' : 'Ampliar barra de bloques';
   const menu = docked && section === 'menu';
   const slicing = docked && section === 'layers';
   const sectionButton = useRef<HTMLButtonElement>(null);
   const layerButton = useRef<HTMLButtonElement>(null);
   const previous = useRef(section);
   useLayoutEffect(() => {
      if (docked && previous.current !== section) {
         const button = menu && previous.current === 'layers' ? layerButton : sectionButton;
         button.current?.focus();
      }
      previous.current = section;
   }, [docked, menu, section]);
   const compact = docked && section === 'materials' && !wide;
   const showList = docked ? section === 'materials' : !minimized && open;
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
         data-menu={menu || slicing || undefined}
         aria-label={menu ? 'Menú lateral' : slicing ? 'Capas' : 'Información de bloques'}
      >
         {menu ? (
            <nav className="sidebar-menu" aria-label="Secciones">
               <h2>Menú</h2>
               <button
                  ref={sectionButton}
                  className="menu-entry"
                  onClick={() => openSection('materials')}
               >
                  <Boxes size={18} />
                  <span className="grow">Materiales</span>
                  <ChevronRight size={16} />
               </button>
               <button
                  ref={layerButton}
                  className="menu-entry"
                  onClick={() => openSection('layers')}
               >
                  <Layers size={18} />
                  <span className="grow">Capas</span>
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
                  onClick={() => openSection('menu')}
               >
                  <ArrowLeft size={20} />
               </button>
               {!compact && (
                  <strong className="grow ellipsis">{slicing ? 'Capas' : 'Materiales'}</strong>
               )}
               {!slicing && wide && materialsButton}
               {!slicing && (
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
               {materialsButton}
            </div>
         )}
         {slicing && layers}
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
