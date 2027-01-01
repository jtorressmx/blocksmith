import { MonitorX, RotateCcw } from 'lucide-react';

import { ProjectIntro } from '@/viewer/EmptyProject.tsx';
import { ProjectsLink } from '@/app/ProjectsLink.tsx';

/** Explain why a saved project could not be displayed and offer a fresh attempt.
 * @param props Recovery context.
 * @param props.detail Localized reason for the failed read or render.
 * @param props.retry Restart the failed stage without leaving the project. No inputs.
 * @returns An illustrated recovery screen with retry and project navigation.
 */
export function ModelError({ detail, retry }: { detail: string; retry: () => void }) {
   return (
      <ProjectIntro
         error
         title="No se pudo mostrar el modelo"
         status={
            <>
               <MonitorX size={18} aria-hidden="true" />
               Vista 3D
            </>
         }
         description={detail}
      >
         <div className="row empty-actions">
            <button className="btn primary" onClick={retry}>
               <RotateCcw size={18} aria-hidden="true" />
               Reintentar
            </button>
            <ProjectsLink />
         </div>
      </ProjectIntro>
   );
}
