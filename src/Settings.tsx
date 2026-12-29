import {
   ArrowLeft,
   Box,
   FolderOpen,
   Keyboard,
   Library,
   Monitor,
   Palette,
   PlugZap,
   RefreshCw,
   RotateCcw,
   Volume2,
} from 'lucide-react';
import { useEffect, useState } from 'react';

import { type Edition, editionNames, versionLabel } from '../shared/versions.ts';
import { About } from './About.tsx';
import { BlockLanguage } from './BlockLanguage.tsx';
import { command, message, selectFolder } from './client.ts';
import { Connect } from './Connect.tsx';
import { ControlSettings } from './ControlSettings.tsx';
import { Percentage } from './Controls.tsx';
import { DisplayOptions } from './DisplayOptions.tsx';
import { SoundControls } from './SoundControls.tsx';
import { saveTheme, type Theme } from './theme.ts';
import { number, projectLink, settingsLink, type Workspace } from './workspace.ts';
import './settings.css';

const themes = [
   { value: 'dark', label: 'Oscuro' },
   { value: 'light', label: 'Claro' },
] as const;

/** Preview and select the application palette. No inputs.
 * @returns Two keyboard-accessible theme choices and any storage warning.
 */
function ApplicationSettings() {
   const [theme, select] = useState<Theme>(() =>
      document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
   );
   const [saved, setSaved] = useState(true);
   return (
      <section className="settings-panel stack" aria-labelledby="application-title">
         <h2 id="application-title">Aplicación</h2>
         <p className="muted">Elige el tema de Blocksmith.</p>
         <div className="theme-options" role="radiogroup" aria-label="Tema">
            {themes.map(({ value, label }) => (
               <label key={value}>
                  <span className="theme-preview" data-theme={value} aria-hidden="true">
                     <span className="theme-preview-header">Blocksmith</span>
                     <span className="theme-preview-banner" />
                     <span className="theme-preview-projects">
                        <span />
                        <span />
                        <span />
                     </span>
                  </span>
                  <span className="row">
                     <input
                        type="radio"
                        name="theme"
                        value={value}
                        checked={theme === value}
                        onChange={() => {
                           select(value);
                           setSaved(saveTheme(value));
                        }}
                     />
                     {label}
                  </span>
               </label>
            ))}
         </div>
         {!saved && (
            <p role="status" className="error">
               El tema solo se aplicará durante esta sesión.
            </p>
         )}
      </section>
   );
}

/** Set the appearance of thumbnails and the 3D viewer.
 * @param props Display controls.
 * @param props.app Display style, effective lighting, brightness and preference setters.
 * @returns The graphics panel with lighting choices for previews and the viewer.
 */
function DisplaySettings({ app }: { app: Workspace }) {
   return (
      <section className="settings-panel stack" aria-labelledby="display-title">
         <h2 id="display-title">Gráficos</h2>
         <p className="muted">Elige cómo se iluminan tus construcciones y sus miniaturas.</p>
         <section className="settings-surface display-settings" aria-labelledby="appearance-title">
            <h3 id="appearance-title">Iluminación</h3>
            <DisplayOptions display={app.display} setDisplay={app.setDisplay} />
            {app.display === 'lit' && (
               <label className="row dynamic-light">
                  <span className="grow">
                     Luz dinámica
                     <small className="muted" id="dynamic-light-detail">
                        Las antorchas, los faroles y la lava iluminan los bloques cercanos.
                     </small>
                  </span>
                  <input
                     className="switch"
                     type="checkbox"
                     role="switch"
                     aria-label="Luz dinámica"
                     aria-describedby="dynamic-light-detail"
                     checked={app.renderMode === 'lit'}
                     onChange={(event) => app.setDynamicLight(event.currentTarget.checked)}
                  />
               </label>
            )}
         </section>
         {app.display === 'lit' && (
            <div className="settings-surface">
               <Percentage label="Brillo" value={app.brightness} change={app.setBrightness} />
            </div>
         )}
      </section>
   );
}

/** Manage Java installations and browse built-in Bedrock releases.
 * @param props Installation context.
 * @param props.app Installation settings, language preference and refresh methods.
 * @returns Edition tabs, the Java directory form, block language and available releases.
 */
function Installations({ app }: { app: Workspace }) {
   const [draft, setDraft] = useState<string>();
   const [error, setError] = useState('');
   const [pending, setPending] = useState<'scan' | 'path' | null>(null);
   const saving = pending !== null;
   const { desktop, path } = app.config;
   const [edition, selectEdition] = useState<Edition>(app.config.versions[0]?.edition ?? 'java');
   const versions = app.config.versions.filter((v) => v.edition === edition);
   const java = edition === 'java';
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
         <h2 id="library-title">Librería</h2>
         <p className="muted">
            {java
               ? 'Elige la carpeta de Minecraft Java para detectar las versiones instaladas y sus bloques.'
               : 'Blocksmith incluye estos catálogos de Bedrock. Puedes usarlos sin instalar Minecraft Java.'}
         </p>
         <div className="settings-surface">
            <div
               className="device-tabs library-tabs"
               role="tablist"
               aria-label="Edición de Minecraft"
               onKeyDown={(event) => {
                  if (!['Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
                  event.preventDefault();
                  const first = event.key === 'Home' || (event.key !== 'End' && !java);
                  selectEdition(first ? 'java' : 'bedrock');
                  event.currentTarget.querySelectorAll('button')[first ? 0 : 1]?.focus();
               }}
            >
               {(['java', 'bedrock'] as const).map((choice) => (
                  <button
                     key={choice}
                     type="button"
                     role="tab"
                     id={choice + '-tab'}
                     aria-selected={edition === choice}
                     aria-controls="edition-library"
                     tabIndex={edition === choice ? 0 : -1}
                     onClick={() => selectEdition(choice)}
                  >
                     Minecraft {editionNames[choice]}
                  </button>
               ))}
            </div>
            <div
               className="library-settings stack"
               role="tabpanel"
               id="edition-library"
               aria-labelledby={edition + '-tab'}
            >
               <form
                  className={java ? 'stack' : undefined}
                  hidden={!java}
                  onSubmit={(e) => {
                     e.preventDefault();
                     if (!saving) void update(changed ? draft.trim() : undefined);
                  }}
               >
                  <div>
                     <div className="row library-path-heading">
                        <label htmlFor="game-root">Carpeta de Minecraft</label>
                        <button type="button" disabled={saving} onClick={() => void update('')}>
                           <RotateCcw size={15} />
                           Restaurar ruta
                        </button>
                     </div>
                     <div className="row location">
                        <input
                           className="grow"
                           id="game-root"
                           title={draft ?? path}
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
                  {changed && (
                     <button className="btn primary" disabled={saving || !draft.trim()}>
                        Guardar ruta
                     </button>
                  )}
               </form>
               {!java && (
                  <p className="muted">
                     Exporta mundos .mcworld y estructuras .mcstructure. La vista previa aprovecha
                     los recursos de Java disponibles y aproxima los materiales que faltan.
                  </p>
               )}
               {(java || app.config.languages[versions[0]?.id]?.length > 1) && (
                  <BlockLanguage app={app} />
               )}
               <div className="installed">
                  <div className="row settings-card-heading">
                     <h3>{java ? 'Versiones instaladas' : 'Versiones incluidas'}</h3>
                     {java && (
                        <button
                           type="button"
                           className="btn"
                           title="Actualizar librería"
                           disabled={saving}
                           onClick={() => void update()}
                           aria-label="Actualizar librería"
                        >
                           <RefreshCw size={16} className={pending === 'scan' ? 'spin' : ''} />
                           <span>Actualizar</span>
                        </button>
                     )}
                  </div>
                  {versions.length ? (
                     <ul>
                        {versions.map((v) => (
                           <li key={v.id} className="row">
                              <Box size={17} className="muted" aria-hidden="true" />
                              <span className="grow">{versionLabel(v.id)}</span>
                              <span className="muted">
                                 {number(v.count)} {v.count === 1 ? 'bloque' : 'bloques'}
                              </span>
                           </li>
                        ))}
                     </ul>
                  ) : (
                     <p className="muted">
                        No se encontraron versiones compatibles. Revisa la carpeta seleccionada y
                        vuelve a buscar.
                     </p>
                  )}
               </div>
            </div>
         </div>
      </section>
   );
}

/** Present application preferences with one visible category and keep edits across navigation.
 * @param props Settings context.
 * @param props.app Shared configuration and actions.
 * @param props.category Category from the current URL, empty for application preferences.
 * @param props.projectId Project to resume when leaving settings, absent in the library.
 * @returns A back action, the active preference panel and a sidebar with application information.
 */
export function Settings({
   app,
   category,
   projectId,
}: {
   app: Workspace;
   category: string;
   projectId?: string;
}) {
   const back = projectId ? projectLink(projectId) : '#';
   const backLabel = projectId ? 'Volver al simulador' : 'Volver a proyectos';
   useEffect(() => {
      if (!projectId) return;
      /** Return to the project after nested controls have handled their own dismissal.
       * @param event Key pressed while settings are open.
       * @returns Nothing.
       */
      function resume(event: KeyboardEvent) {
         if (
            event.key !== 'Escape' ||
            event.defaultPrevented ||
            event.repeat ||
            event.isComposing ||
            document.querySelector('dialog:modal, :popover-open')
         )
            return;
         event.preventDefault();
         location.hash = back;
      }
      window.addEventListener('keydown', resume);
      return () => window.removeEventListener('keydown', resume);
   }, [back, projectId]);
   const aboutPath = 'acerca-de';
   const categories = [
      {
         path: '',
         label: 'Aplicación',
         Icon: Palette,
         panel: <ApplicationSettings />,
      },
      {
         path: 'graficos',
         label: 'Gráficos',
         Icon: Monitor,
         panel: <DisplaySettings app={app} />,
      },
      {
         path: 'sonido',
         label: 'Sonido',
         Icon: Volume2,
         panel: (
            <section className="settings-panel stack" aria-labelledby="sound-title">
               <h2 id="sound-title">Sonido</h2>
               <p className="muted">Ajusta lo que escuchas al recorrer tus construcciones.</p>
               <section className="settings-surface" aria-labelledby="volume-title">
                  <SoundControls detailed />
               </section>
            </section>
         ),
      },
      {
         path: 'controles',
         label: 'Controles',
         Icon: Keyboard,
         panel: <ControlSettings />,
      },
      {
         path: 'libreria',
         label: 'Librería',
         Icon: Library,
         panel: <Installations app={app} />,
      },
      {
         path: 'ia',
         label: 'Crear con IA',
         Icon: PlugZap,
         panel: <Connect app={app} />,
      },
      {
         path: aboutPath,
         panel: <About version={app.config.release} />,
      },
   ] as const;
   const active = categories.find(({ path }) => path === category) ?? categories[0];

   return (
      <main className="wrap settings-page">
         <header className="settings-title row">
            <a
               className="icon settings-back"
               href={back}
               aria-label={backLabel}
               title={backLabel}
               aria-keyshortcuts={projectId ? 'Escape' : undefined}
            >
               <ArrowLeft size={22} aria-hidden="true" />
            </a>
            <h1>Ajustes</h1>
         </header>
         <div className="settings-layout">
            <aside className="settings-sidebar">
               <nav aria-label="Categorías de ajustes">
                  {categories
                     .filter((item) => 'Icon' in item)
                     .map(({ path, label, Icon }) => (
                        <a
                           key={path}
                           href={settingsLink(projectId, path)}
                           aria-current={path === active.path ? 'page' : undefined}
                        >
                           <Icon size={18} aria-hidden="true" />
                           {label}
                        </a>
                     ))}
               </nav>
               <footer className="settings-about">
                  <p className="muted settings-version">v{app.config.release}</p>
                  <a
                     href={settingsLink(projectId, aboutPath)}
                     aria-current={active.path === aboutPath ? 'page' : undefined}
                  >
                     Acerca de Blocksmith
                  </a>
               </footer>
            </aside>
            <div>
               {categories.map(({ path, panel }) => (
                  <div key={path} hidden={path !== active.path}>
                     {panel}
                  </div>
               ))}
            </div>
         </div>
      </main>
   );
}
