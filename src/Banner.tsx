import { FileUp, Plus, Settings } from 'lucide-react';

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
         {app.config.versions.length ? (
            <div className="row">
               <button className="btn primary" onClick={() => app.show({ kind: 'create' })}>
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
