import { FileUp, Map, Plus, Settings } from 'lucide-react';

import { manualProjectCreation } from '@shared/api.ts';
import type { Workspace } from '@/app/workspace.ts';
import './banner.css';

/** Present the actions for the project gallery.
 * @param props Workspace details.
 * @param props.app Available integrations and panel handler.
 * @returns Gallery actions with world creation available independently of blank projects.
 */
export function Banner({ app }: { app: Workspace }) {
   return (
      <section className="banner">
         <h1>Mis construcciones</h1>
         {app.config.versions.length ? (
            <div className="row">
               <button className="btn primary" onClick={() => app.show({ kind: 'create' })}>
                  <Plus size={20} />
                  {app.config.space
                     ? 'Nueva construcción'
                     : manualProjectCreation.enabled
                       ? 'Nuevo proyecto'
                       : 'Nuevo mundo'}
               </button>
               {Object.values(app.config.terrain).some(Boolean) && (
                  <button
                     className="btn import"
                     onClick={() => app.show({ kind: 'create', saved: true })}
                  >
                     <Map size={18} />
                     Abrir mundo
                  </button>
               )}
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
