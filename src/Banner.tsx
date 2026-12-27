import { FileUp, Plus } from 'lucide-react';

import type { Workspace } from './workspace.ts';
import './banner.css';

/** Present the actions for the project gallery.
 * @param props Page and workspace details.
 * @param props.app Available integrations and panel handler.
 * @param props.favorites Whether to show the favorites heading.
 * @returns Illustrated banner.
 */
export function Banner({ app, favorites }: { app: Workspace; favorites: boolean }) {
   return (
      <section className="banner">
         <h1>{favorites ? 'Favoritos' : 'Mis construcciones'}</h1>
         <div className="row">
            <button
               className="btn primary"
               onClick={() => app.show({ kind: app.version ? 'create' : 'settings' })}
            >
               <Plus size={20} />
               {app.version ? 'Nuevo proyecto' : 'Configurar Java'}
            </button>
            {app.version && (
               <button className="btn import" onClick={() => app.show({ kind: 'import' })}>
                  <FileUp size={18} />
                  Importar
               </button>
            )}
         </div>
      </section>
   );
}
