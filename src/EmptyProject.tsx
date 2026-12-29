import {
   ChevronRight,
   Copy,
   Hourglass,
   Map,
   Navigation,
   PlugZap,
   Radio,
   Waves,
} from 'lucide-react';
import { useState } from 'react';

import type { LibraryProject } from '../shared/api.ts';
import { SEA_LEVEL } from '../shared/layers.ts';
import type { Zone } from '../shared/types.ts';
import island from './art/build-island.svg';
import { constructionStatus, settingsLink, type Workspace } from './workspace.ts';
import './empty-project.css';

/** Offer the next step for an empty project without starting a live preview.
 * @param props Empty viewer context.
 * @param props.project Library entry and current MCP activity.
 * @param props.zone Isolated zone, absent for the full project.
 * @param props.canEditZone Whether the user can adjust the zone boundaries.
 * @param props.fly Enters free flight without arguments.
 * @param props.leaveZone Restores the full map without arguments.
 * @param props.notify Receives a confirmation after copying the project identifier.
 * @returns The project status, flight and setup actions, and an illustrated sea level reference.
 */
export function EmptyProject({
   project,
   zone,
   canEditZone,
   fly,
   leaveZone,
   notify,
}: {
   project: LibraryProject;
   zone?: Zone;
   canEditZone: boolean;
   fly: () => void;
   leaveZone: () => void;
   notify: Workspace['notify'];
}) {
   const [manual, setManual] = useState(false);
   const status = constructionStatus(project.mcpStatus);
   const StatusIcon = project.mcpStatus ? Radio : Hourglass;

   /** Copy the exact project ID or expose it for manual selection. No inputs.
    * @returns Completion once the clipboard result has been reported.
    */
   async function copyId() {
      try {
         await navigator.clipboard.writeText(project.id);
         setManual(false);
         notify('ID del proyecto copiado.');
      } catch {
         setManual(true);
      }
   }

   return (
      <section className="empty-project" aria-labelledby="empty-title">
         <div className="empty-layout">
            <div className="empty-intro">
               <div role="status" aria-atomic="true">
                  <p className="row empty-activity">
                     <StatusIcon size={18} aria-hidden="true" />
                     {status.detail}
                  </p>
                  <h2 id="empty-title">{zone ? 'Zona sin bloques' : status.title}</h2>
                  <p className="empty-description">
                     {zone ? (
                        <>
                           Pide a tu agente que construya en «{zone.name}»
                           {canEditZone && ' o ajusta sus esquinas en Zonas y puntos'}.
                        </>
                     ) : project.mcpStatus === 'drafting' ? (
                        'Sigue el avance en vuelo libre. Los primeros bloques aparecerán aquí cuando tu agente los guarde.'
                     ) : project.mcpStatus === 'connected' ? (
                        'Describe a tu agente qué quieres construir. Podrás ver los primeros bloques en vuelo libre.'
                     ) : (
                        'Dile a tu agente de IA qué quieres construir y comparte el nombre o el ID de este proyecto.'
                     )}
                  </p>
               </div>
               <div className="row empty-actions">
                  <button className="btn primary" onClick={fly}>
                     <Navigation size={18} aria-hidden="true" />
                     Vuelo libre
                  </button>
                  {zone ? (
                     <button className="btn" onClick={leaveZone}>
                        <Map size={18} aria-hidden="true" />
                        Ver mapa completo
                     </button>
                  ) : (
                     <button
                        className="btn"
                        aria-label="Copiar ID del proyecto"
                        title={project.id}
                        onClick={copyId}
                     >
                        <Copy size={18} aria-hidden="true" />
                        Copiar ID
                     </button>
                  )}
               </div>
               {manual && !zone && (
                  <div className="empty-manual" role="alert">
                     <label htmlFor="empty-project-id">
                        No se pudo copiar el ID. Selecciónalo y cópialo manualmente.
                     </label>
                     <input id="empty-project-id" readOnly value={project.id} />
                  </div>
               )}
               <a className="empty-connect" href={settingsLink(project.id, 'ia')}>
                  <PlugZap size={18} aria-hidden="true" />
                  Configurar MCP
                  <ChevronRight size={16} aria-hidden="true" />
               </a>
            </div>
            <div className="empty-landscape">
               <img src={island} alt="" width="560" height="510" />
               {!zone && !project.canUndo && (
                  <p className="row" title="Puedes construir sótanos y cimientos por debajo.">
                     <Waves size={18} aria-hidden="true" />
                     Nivel del mar <strong>Y {SEA_LEVEL}</strong>
                  </p>
               )}
            </div>
         </div>
      </section>
   );
}
