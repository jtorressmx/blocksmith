import { Check, FolderOpen, RefreshCw } from 'lucide-react';
import { useState } from 'react';

import { command, message, selectFolder } from './client.ts';
import { Dialog } from './Controls.tsx';
import { number, type Workspace } from './workspace.ts';

/** Configure the Launcher root and preferred release.
 * @param props Settings context.
 * @param props.app Current path, versions and refresh methods.
 * @returns Local installation preferences.
 */
export function Settings({ app }: { app: Workspace }) {
   const [path, setPath] = useState(app.config.path);
   const [error, setError] = useState('');
   const [saving, save] = useState(false);
   /** Set the proposed path without committing until the user saves. No inputs.
    * @returns Completion after the native dialog closes.
    */
   async function browse() {
      try {
         const chosen = await selectFolder();
         if (chosen) {
            setPath(chosen);
            setError('');
         }
      } catch {
         setError('No se pudo abrir el selector. Escribe la ruta de la carpeta del juego.');
      }
   }
   /** Reinspect client JARs and refresh project compatibility.
    * @param next New launcher directory or empty for the default.
    * @param dismiss Whether to close after success.
    * @returns Completion after the new setting has taken effect.
    */
   async function update(next: string, dismiss: boolean) {
      save(true);
      setError('');
      try {
         if (next !== app.config.path) await command({ action: 'settings', path: next });
         await app.refresh(true);
         if (dismiss) app.show(null);
         else if (!next) app.notify('Ruta predeterminada restaurada.');
      } catch (e) {
         setError(message(e));
      } finally {
         save(false);
      }
   }
   return (
      <Dialog title="Configuración" close={() => app.show(null)}>
         <form
            className="stack"
            onSubmit={(e) => {
               e.preventDefault();
               void update(path, true);
            }}
         >
            <div>
               <label htmlFor="game-root">Carpeta de Minecraft Java</label>
               <div className="row location">
                  <input
                     className="grow"
                     id="game-root"
                     value={path}
                     onChange={(e) => setPath(e.target.value)}
                  />
                  {app.config.desktop && (
                     <button
                        type="button"
                        className="btn"
                        onClick={browse}
                        title="Elegir carpeta"
                        aria-label="Elegir carpeta"
                     >
                        <FolderOpen size={18} />
                     </button>
                  )}
               </div>
            </div>
            <div className="row settings-links">
               <button type="button" disabled={saving} onClick={() => void update('', true)}>
                  Restaurar ruta
               </button>
               <button disabled={saving} type="button" onClick={() => void update(path, false)}>
                  <RefreshCw size={16} />
                  Volver a buscar
               </button>
            </div>
            <div className="installed">
               <strong>Versión predeterminada</strong>
               {app.config.versions.map((v) => (
                  <button
                     type="button"
                     key={v.id}
                     aria-pressed={app.version === v.id}
                     onClick={() => app.choose(v.id)}
                  >
                     <span>
                        Java {v.id}
                        <small>
                           {number(v.count)} bloques · {v.source}
                        </small>
                     </span>
                     {app.version === v.id && <Check size={18} />}
                  </button>
               ))}
               <p className="muted">
                  {app.config.versions.length
                     ? 'Para usar otra versión, '
                     : 'No se encontró ninguna versión. Para instalar una, '}
                  iníciala desde Minecraft Launcher y vuelve a buscar.
               </p>
            </div>
            {error && (
               <div role="alert" className="error">
                  {error}
               </div>
            )}
            <div className="actions row">
               <small className="muted grow">Blocksmith v{app.config.release}</small>
               <button className="btn primary" disabled={saving}>
                  Guardar
               </button>
            </div>
         </form>
      </Dialog>
   );
}
