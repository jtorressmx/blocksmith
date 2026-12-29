import { FileUp, Plus, Settings } from 'lucide-react';

import { manualProjectCreation } from '../shared/api.ts';
import type { Workspace } from './workspace.ts';
import './banner.css';

/** Present the actions for the project gallery.
 * @param props Workspace details.
 * @param props.app Available integrations and panel handler.
 * @returns Illustrated banner with available actions and disabled manual creation when paused.
 */
export function Banner({ app }: { app: Workspace }) {
   return (
      <section className="banner">
         <h1>Mis construcciones</h1>
         {app.config.versions.length ? (
            <div className="row">
               <button
                  className="btn primary"
                  disabled={!manualProjectCreation.enabled}
                  title={
                     manualProjectCreation.enabled
                        ? undefined
                        : manualProjectCreation.disabledMessage
                  }
                  onClick={() => app.show({ kind: 'create' })}
               >
                  <Plus size={20} />
                  Nuevo proyecto
               </button>
               <button className="btn import" onClick={() => app.show({ kind: 'import' })}>
                  <FileUp size={18} />
                  Importar
               </button>
            </div>
         ) : (
            <a className="btn primary row" href="#ajustes">
               <Settings size={20} />
               Configurar Java
            </a>
         )}
      </section>
   );
}
