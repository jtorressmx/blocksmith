import { BookOpen, Box, Check, ChevronDown, Eye, Info, PanelLeft, X } from 'lucide-react';
import { useId } from 'react';

import type { Project } from '../shared/types.ts';
import { SettingsLink } from './Header.tsx';
import { number } from './workspace.ts';
import './viewer-navigation.css';

const date = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium' });
const views = [
   { guide: true, label: 'Guía de capas', Icon: BookOpen },
   { guide: false, label: 'Vista 3D', Icon: Box },
];

/** Show the saved project totals even when the camera is focused on a single zone.
 * @param props Information panel context.
 * @param props.project Library summary for the complete build.
 * @returns A disclosure button and its dismissible project details.
 */
function ProjectInfo({ project }: { project: Project }) {
   const id = useId();
   return (
      <>
         <button
            popoverTarget={id}
            aria-haspopup="dialog"
            aria-label="Información"
            title="Información"
         >
            <Info size={19} aria-hidden="true" />
            <span>Información</span>
            <ChevronDown size={16} aria-hidden="true" />
         </button>
         <section
            id={id}
            popover="auto"
            className="project-info"
            role="dialog"
            aria-label="Información del proyecto"
         >
            <div className="row">
               <h2 className="grow">{project.name}</h2>
               <button
                  className="icon"
                  aria-label="Cerrar información"
                  popoverTarget={id}
                  popoverTargetAction="hide"
               >
                  <X size={18} />
               </button>
            </div>
            <dl>
               <dt>Minecraft Java</dt>
               <dd>{project.version}</dd>
               <dt>Bloques</dt>
               <dd>{number(project.count)}</dd>
               <dt>Dimensiones</dt>
               <dd>{project.size.map(number).join(' × ')}</dd>
               <dt>Creación</dt>
               <dd>{date.format(project.created)}</dd>
               <dt>Último cambio</dt>
               <dd>{date.format(project.updated)}</dd>
            </dl>
         </section>
      </>
   );
}

/** Link to application settings and offer project details and view switching.
 * @param props Project and viewer controls.
 * @param props.project Summary of the saved project.
 * @param props.guide Whether the layer guide is active.
 * @param props.follow Receives true for the guide and false for the 3D view.
 * @param props.sidebar Whether the block inventory is docked in orbit mode.
 * @param props.toggleSidebar Switch between docked and floating blocks. No inputs.
 * @param props.canSwitch Whether a nonempty model is ready and the map is closed.
 * @returns The settings shortcut and two disclosure controls.
 */
export function ViewerNavigation({
   project,
   guide,
   follow,
   sidebar,
   toggleSidebar,
   canSwitch,
}: {
   project: Project;
   guide: boolean;
   follow: (guide: boolean) => void;
   sidebar: boolean;
   toggleSidebar: () => void;
   canSwitch: boolean;
}) {
   const view = useId();
   return (
      <nav className="viewer-nav" aria-label="Simulador">
         <SettingsLink projectId={project.id} />
         <button popoverTarget={view} aria-label="Vista" title="Vista" disabled={!canSwitch}>
            <Eye size={19} aria-hidden="true" />
            <span>Vista</span>
            <ChevronDown size={16} aria-hidden="true" />
         </button>
         <div id={view} popover="auto" className="nav-list" role="group" aria-label="Vista">
            {views.map(({ guide: next, Icon, label }) => (
               <button
                  key={label}
                  popoverTarget={view}
                  popoverTargetAction="hide"
                  disabled={!canSwitch}
                  aria-pressed={guide === next}
                  onClick={() => follow(next)}
               >
                  <Icon size={17} aria-hidden="true" />
                  <span className="grow">{label}</span>
                  {guide === next && <Check size={17} aria-hidden="true" />}
               </button>
            ))}
            {!guide && (
               <>
                  <hr />
                  <button
                     popoverTarget={view}
                     popoverTargetAction="hide"
                     aria-pressed={sidebar}
                     onClick={toggleSidebar}
                  >
                     <PanelLeft size={17} aria-hidden="true" />
                     <span className="grow">Barra de bloques</span>
                     {sidebar && <Check size={17} aria-hidden="true" />}
                  </button>
               </>
            )}
         </div>
         <ProjectInfo project={project} />
      </nav>
   );
}
