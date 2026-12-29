import { ChevronRight, Hourglass, Navigation, PlugZap, Radio } from 'lucide-react';

import type { LibraryProject } from '../shared/api.ts';
import island from './art/build-island.svg';
import { CopyProjectId } from './ProjectActions.tsx';
import { constructionStatus, settingsLink, type Workspace } from './workspace.ts';
import './empty-project.css';

/** Offer the next step for an empty project without starting a live preview.
 * @param props Empty viewer context.
 * @param props.project Project reference and current MCP activity.
 * @param props.project.id Identifier for copying and returning from settings.
 * @param props.project.mcpStatus Optional state of the agent session.
 * @param props.fly Enters free flight without arguments.
 * @param props.copyId Receives the UUID and handles clipboard feedback.
 * @returns An illustrated MCP start screen without model details.
 */
export function EmptyProject({
   project,
   fly,
   copyId,
}: {
   project: Pick<LibraryProject, 'id' | 'mcpStatus'>;
   fly: () => void;
   copyId: Workspace['copyId'];
}) {
   const status = constructionStatus(project.mcpStatus);
   const StatusIcon = project.mcpStatus ? Radio : Hourglass;

   return (
      <section className="empty-project" aria-labelledby="empty-title">
         <div className="empty-layout">
            <div className="empty-intro">
               <div role="status" aria-atomic="true">
                  <p className="row empty-activity">
                     <StatusIcon size={18} aria-hidden="true" />
                     {status.detail}
                  </p>
                  <h1 id="empty-title">{status.title}</h1>
                  <p className="empty-description">
                     {project.mcpStatus === 'drafting'
                        ? 'Sigue el avance en vuelo libre. Los primeros bloques aparecerán aquí cuando tu agente los guarde.'
                        : project.mcpStatus === 'connected'
                          ? 'Describe a tu agente qué quieres construir. Podrás ver los primeros bloques en vuelo libre.'
                          : 'Copia el ID y compártelo con tu agente de IA junto con una descripción de lo que quieres construir.'}
                  </p>
               </div>
               <div className="row empty-actions">
                  <button className="btn primary" onClick={fly}>
                     <Navigation size={18} aria-hidden="true" />
                     Vuelo libre
                  </button>
                  <CopyProjectId id={project.id} copy={copyId} />
               </div>
               <a className="empty-connect" href={settingsLink(project.id, 'ia')}>
                  <PlugZap size={18} aria-hidden="true" />
                  Configurar MCP
                  <ChevronRight size={16} aria-hidden="true" />
               </a>
            </div>
            <div className="empty-landscape">
               <img src={island} alt="" width="560" height="510" />
            </div>
         </div>
      </section>
   );
}
