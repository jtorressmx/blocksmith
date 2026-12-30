import { FileUp, Plus, Settings } from 'lucide-react';

import { manualProjectCreation } from '../shared/api.ts';
import type { Workspace } from './workspace.ts';
import './banner.css';

/** Present the actions for the project gallery.
 * @param props Workspace details.
 * @param props.app Available integrations and panel handler.
 * @returns Project actions or the setup shortcut when no game version is available.
 */
export function Banner({ app }: { app: Workspace }) {
   return (
      <section className="banner">
         <h1>Mis construcciones</h1>
         <div className="row">
            {app.config.versions.length ? (
               <>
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
               </>
            ) : (
               <a className="btn primary row" href="#ajustes">
                  <Settings size={20} />
                  Configurar Java
               </a>
            )}
         </div>
      </section>
   );
}
