import { Box, ChevronRight, Navigation, PlugZap, Radio } from 'lucide-react';
import { type ReactNode, useId } from 'react';

import type { LibraryProject } from '@shared/api.ts';
import { versionLabel } from '@shared/versions.ts';
import island from './build-island.svg';
import { CopyProjectId } from '@/gallery/ProjectActions.tsx';
import { constructionStatus, settingsLink, type Workspace } from '@/app/workspace.ts';
import './empty-project.css';

/** Present an illustrated entry or recovery notice without exposing model metadata.
 * @param props Notice content.
 * @param props.title Heading identifying the current state.
 * @param props.status Icon and short context above the heading.
 * @param props.description Guidance or a localized failure reason.
 * @param props.error Announce a blocking failure instead of a progress update.
 * @param props.children Actions available from this screen.
 * @returns A responsive notice with artwork independent of WebGL.
 */
export function ProjectIntro({
   title,
   status,
   description,
   error,
   children,
}: {
   title: string;
   status: ReactNode;
   description: string;
   error?: boolean;
   children: ReactNode;
}) {
   const heading = useId();
   return (
      <section className={error ? 'model-error' : 'empty-project'} aria-labelledby={heading}>
         <div className="empty-layout">
            <div className="empty-intro">
               <div role={error ? 'alert' : 'status'} aria-atomic="true">
                  <p className="row empty-activity">{status}</p>
                  <h1 id={heading}>{title}</h1>
                  <p className="empty-description">{description}</p>
               </div>
               {children}
            </div>
            <div className="empty-landscape">
               <img src={island} alt="" width="560" height="510" />
            </div>
         </div>
      </section>
   );
}

/** Offer the next step for an empty project without starting a live preview.
 * @param props Empty viewer context.
 * @param props.project Project reference and current MCP activity.
 * @param props.project.id Identifier for copying and returning from settings.
 * @param props.project.version Registry key for the selected edition.
 * @param props.project.mcpStatus Optional state of the agent session.
 * @param props.fly Enters free flight without arguments.
 * @param props.copyId Receives the UUID and handles clipboard feedback.
 * @returns An empty project notice with connection details only while an agent is present.
 */
export function EmptyProject({
   project,
   fly,
   copyId,
}: {
   project: Pick<LibraryProject, 'id' | 'mcpStatus' | 'version'>;
   fly: () => void;
   copyId: Workspace['copyId'];
}) {
   const status = constructionStatus(project.mcpStatus);
   const StatusIcon = project.mcpStatus ? Radio : Box;

   return (
      <ProjectIntro
         title={status.title}
         status={
            <>
               <StatusIcon size={18} aria-hidden="true" />
               {status.detail && status.detail + ' · '}
               {versionLabel(project.version)}
            </>
         }
         description={
            status.working
               ? 'Sigue el avance en vuelo libre. Los primeros bloques aparecerán aquí cuando tu agente los guarde.'
               : project.mcpStatus === 'connected'
                 ? 'Describe a tu agente qué quieres construir. Podrás ver los primeros bloques en vuelo libre.'
                 : 'Copia el ID y compártelo con tu agente de IA junto con una descripción de lo que quieres construir.'
         }
      >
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
      </ProjectIntro>
   );
}
