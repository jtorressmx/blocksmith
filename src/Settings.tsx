import { FolderOpen, Keyboard, Library, Monitor, RefreshCw, RotateCcw } from 'lucide-react';
import { useState } from 'react';

import { BlockLanguage } from './BlockLanguage.tsx';
import { command, message, selectFolder } from './client.ts';
import { Connect } from './Connect.tsx';
import { KeyBindings } from './KeyBindings.tsx';
import { number, type Workspace } from './workspace.ts';
import './settings.css';

/** Set the appearance of thumbnails and the 3D viewer.
 * @param props Display controls.
 * @param props.app Active lighting mode and persistence action.
 * @returns Display mode controls.
 */
function DisplaySettings({ app }: { app: Workspace }) {
   return (
      <section className="settings-panel stack" aria-labelledby="display-title">
         <h2 id="display-title" className="row">
            <Monitor size={21} />
            Visualización
         </h2>
         <div className="display-options" role="radiogroup" aria-labelledby="display-title">
            {(
               [
                  [
                     'lit',
                     'Básico: Luces y sombras',
                     'La iluminación da profundidad a los bloques.',
                  ],
                  ['vanilla', 'Minecraft Vanilla', 'Texturas originales sin luces ni sombras.'],
               ] as const
            ).map(([mode, label, detail]) => (
               <label key={mode} className="row">
                  <input
                     type="radio"
                     name="display"
                     value={mode}
                     checked={app.display === mode}
                     onChange={() => app.setDisplay(mode)}
                  />
                  <span>
                     {label}
                     <small className="muted">{detail}</small>
                  </span>
               </label>
            ))}
         </div>
      </section>
   );
}

/** Manage the game library, including version scans and its Launcher directory.
 * @param props Installation context.
 * @param props.app Installation settings, language preference and refresh methods.
 * @returns Directory form, block language selector and compatible clients.
 */
function Installations({ app }: { app: Workspace }) {
   const [draft, setDraft] = useState<string>();
   const [error, setError] = useState('');
   const [pending, setPending] = useState<'scan' | 'path' | null>(null);
   const saving = pending !== null;
   const { desktop, path, versions } = app.config;
   const changed = draft !== undefined && draft !== path;

   /** Set the proposed path without committing until the user saves. No inputs.
    * @returns Completion after the native dialog closes.
    */
   async function browse() {
      try {
         const chosen = await selectFolder();
         if (chosen) {
            setDraft(chosen);
            setError('');
         }
      } catch {
         setError('No se pudo abrir el selector. Escribe la ruta de la carpeta del juego.');
      }
   }

   /** Rescan the saved directory or apply a path change before scanning.
    * @param next New directory, empty for the default, or omitted to preserve unsaved edits.
    * @returns Completion after refreshing the installation list or showing the error.
    */
   async function update(next?: string) {
      setPending(next === undefined ? 'scan' : 'path');
      setError('');
      try {
         if (next !== undefined && next !== path) await command({ action: 'settings', path: next });
         await app.refresh(true);
         if (next !== undefined) setDraft(undefined);
         app.notify(
            next === undefined
               ? 'Librería actualizada.'
               : next
                 ? 'Carpeta guardada.'
                 : 'Ruta predeterminada restaurada.'
         );
      } catch (e) {
         setError(message(e));
      } finally {
         setPending(null);
      }
   }

   return (
      <section className="settings-panel stack" aria-labelledby="library-title" aria-busy={saving}>
         <div className="row settings-heading">
            <h2 id="library-title" className="row grow">
               <Library size={21} />
               Librería
            </h2>
            <button
               type="button"
               disabled={saving}
               onClick={() => void update()}
               aria-label="Actualizar librería"
            >
               <RefreshCw size={16} className={pending === 'scan' ? 'spin' : ''} />
               Actualizar
            </button>
         </div>
         <form
            className="stack"
            onSubmit={(e) => {
               e.preventDefault();
               if (!saving) void update(changed ? draft.trim() : undefined);
            }}
         >
            <div>
               <label htmlFor="game-root">Carpeta del juego</label>
               <div className="row location">
                  <input
                     className="grow"
                     id="game-root"
                     value={draft ?? path}
                     disabled={saving}
                     required
                     onChange={(e) => {
                        setDraft(e.target.value);
                        setError('');
                     }}
                  />
                  {desktop && (
                     <button
                        type="button"
                        className="btn"
                        onClick={browse}
                        title="Elegir carpeta"
                        aria-label="Elegir carpeta"
                        disabled={saving}
                     >
                        <FolderOpen size={18} />
                     </button>
                  )}
               </div>
            </div>
            {error && (
               <p role="alert" className="error">
                  {error}
               </p>
            )}
            <div className="row settings-links">
               <button type="button" disabled={saving} onClick={() => void update('')}>
                  <RotateCcw size={16} />
                  Restaurar ruta
               </button>
               {changed && (
                  <button className="btn primary" disabled={saving || !draft.trim()}>
                     Guardar ruta
                  </button>
               )}
            </div>
         </form>
         <BlockLanguage app={app} />
         <div className="installed">
            <strong>Versiones instaladas</strong>
            {versions.length ? (
               <ul>
                  {versions.map((v) => (
                     <li key={v.id} className="row">
                        <span className="grow">Java {v.id}</span>
                        <span className="muted">{number(v.count)} bloques</span>
                     </li>
                  ))}
               </ul>
            ) : (
               <p className="muted">
                  No se encontró ninguna versión compatible. Si solo tienes Bedrock para PC, abre
                  Java Edition desde Minecraft Launcher con la misma cuenta y vuelve a buscar.
               </p>
            )}
         </div>
      </section>
   );
}

/** Present application preferences as a full page.
 * @param props Settings context.
 * @param props.app Shared configuration and actions.
 * @returns Display preferences, local installation settings, MCP connectors and movement keys.
 */
export function Settings({ app }: { app: Workspace }) {
   return (
      <main className="wrap settings-page">
         <div className="row">
            <h1 className="grow">Ajustes</h1>
            <span className="muted">Blocksmith v{app.config.release}</span>
         </div>
         <div className="settings-grid">
            <div className="stack">
               <DisplaySettings app={app} />
               <Installations app={app} />
            </div>
            <Connect app={app} />
            <section className="settings-panel stack binding-settings" aria-labelledby="keys-title">
               <KeyBindings
                  heading={
                     <h2 id="keys-title" className="row grow">
                        <Keyboard size={21} />
                        Teclas de movimiento
                     </h2>
                  }
               />
            </section>
         </div>
      </main>
   );
}
