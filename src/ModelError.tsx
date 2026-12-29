import { MonitorX, RotateCcw } from 'lucide-react';

import { ProjectsLink } from './ProjectsLink.tsx';

/** Explain why a saved project could not be displayed and offer a fresh attempt.
 * @param props Recovery context.
 * @param props.detail Localized reason for the failed read or render.
 * @param props.retry Restart the failed stage without leaving the project. No inputs.
 * @returns A full-window error screen with a ghost retry action and project navigation.
 */
export function ModelError({ detail, retry }: { detail: string; retry: () => void }) {
   return (
      <div className="model-error">
         <ProjectsLink />
         <section>
            <MonitorX size={44} aria-hidden="true" />
            <div role="alert">
               <h1>No se pudo mostrar el modelo</h1>
               <p className="muted">{detail}</p>
            </div>
            <button className="btn model-retry" onClick={retry}>
               <RotateCcw size={17} aria-hidden="true" />
               Reintentar
            </button>
         </section>
      </div>
   );
}
