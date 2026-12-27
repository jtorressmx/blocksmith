import { LoaderCircle, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { Setup } from '../shared/api.ts';
import type { Project } from '../shared/types.ts';
import './theme.css';
import './controls.css';
import { message, projects, setup } from './client.ts';
import { Gallery } from './Gallery.tsx';
import { Header } from './Header.tsx';
import { ProjectDialog } from './ProjectDialog.tsx';
import type { DisplayMode } from './scene/display.ts';
import { Settings } from './Settings.tsx';
import { Viewer } from './Viewer.tsx';
import type { Panel, Workspace } from './workspace.ts';

/** Restore the local lighting preference. No inputs.
 * @returns The default lit mode if the value is absent, unrecognized or inaccessible.
 */
function savedDisplay(): DisplayMode {
   try {
      return localStorage.getItem('display') === 'vanilla' ? 'vanilla' : 'lit';
   } catch {
      return 'lit';
   }
}

/** Restore the preferred dictionary for block labels. No inputs.
 * @returns Saved locale or Mexican Spanish when unavailable.
 */
function savedLocale() {
   try {
      return localStorage.getItem('block-language') || 'es_mx';
   } catch {
      return 'es_mx';
   }
}

/** Keep project summaries in sync with MCP and restore navigation from the URL. No inputs.
 * @returns The library, full-page settings or one read-only workspace.
 */
export function App() {
   const [page, navigate] = useState(location.hash.slice(1));
   const [config, configure] = useState<Setup>();
   const [items, set] = useState<Project[]>([]);
   const [display, setMode] = useState(savedDisplay);
   const [locale, chooseLocale] = useState(savedLocale);
   const [panel, show] = useState<Panel | null>(null);
   const [error, fail] = useState('');
   const [toast, notify] = useState('');
   const current = useRef(0);
   const refresh = useCallback(async (settings = false) => {
      const sequence = ++current.current;
      const info = settings ? await setup() : undefined;
      const next = await projects();
      if (info) configure(info);
      if (sequence !== current.current) return;
      set((prev) =>
         prev.length === next.length &&
         next.every((p, i) => p.id === prev[i].id && p.revision === prev[i].revision)
            ? prev
            : next
      );
      fail('');
   }, []);
   useEffect(() => {
      /** Restore the current URL after browser navigation. No inputs.
       * @returns Nothing.
       */
      function update() {
         navigate(location.hash.slice(1));
         show(null);
         const page = location.protocol === 'app:' ? document.getElementById('root') : window;
         page?.scrollTo(0, 0);
      }
      window.addEventListener('hashchange', update);
      void refresh(true).catch((e) => fail(message(e)));
      return () => window.removeEventListener('hashchange', update);
   }, [refresh]);
   useEffect(() => {
      if (!config) return;
      /** Refresh a visible library on a change signal, refocus or fallback timer. No inputs.
       * @returns Nothing.
       */
      function poll() {
         if (!document.hidden) void refresh().catch((e) => fail(message(e)));
      }
      const id = setInterval(poll, import.meta.hot ? 15000 : 2500);
      import.meta.hot?.on('blocksmith:library', poll);
      document.addEventListener('visibilitychange', poll);
      return () => {
         clearInterval(id);
         import.meta.hot?.off('blocksmith:library', poll);
         document.removeEventListener('visibilitychange', poll);
      };
   }, [config, refresh]);
   useEffect(() => {
      if (!toast) return;
      const id = setTimeout(() => notify(''), 4500);
      return () => clearTimeout(id);
   }, [toast]);
   if (!config)
      return (
         <div className="center">
            {error ? (
               <>
                  <p>{error}</p>
                  <button className="btn" onClick={() => location.reload()}>
                     Reintentar
                  </button>
               </>
            ) : (
               <>
                  <LoaderCircle className="spin" />
                  Abriendo la biblioteca
               </>
            )}
         </div>
      );
   /** Apply the lighting mode immediately and keep the selection across launches.
    * @param next Mode chosen for project previews and the viewer.
    * @returns Nothing. A failed write leaves the new mode active for this session.
    */
   function setDisplay(next: DisplayMode) {
      setMode(next);
      try {
         localStorage.setItem('display', next);
      } catch {
         notify('La visualización elegida solo se aplicará durante esta sesión.');
      }
   }
   /** Apply the block language across projects and remember it locally.
    * @param code Selected Minecraft language code.
    * @returns Nothing. Storage failures leave the session preference active.
    */
   function setLocale(code: string) {
      chooseLocale(code);
      try {
         localStorage.setItem('block-language', code);
      } catch {
         notify('El idioma elegido solo se aplicará durante esta sesión.');
      }
   }
   const app: Workspace = {
      config,
      locale,
      setLocale,
      display,
      setDisplay,
      show,
      refresh,
      notify,
   };
   const id = page.startsWith('proyecto/') ? page.slice(9) : '';
   const project = items.find((p) => p.id === id);
   return (
      <>
         {id ? (
            project ? (
               <Viewer key={project.id + project.snapshot} app={app} project={project} />
            ) : (
               <div className="center">
                  <h2>Proyecto no disponible</h2>
                  <a className="btn" href="#">
                     Volver a proyectos
                  </a>
               </div>
            )
         ) : (
            <>
               <Header page={page === 'ajustes' || page === 'favoritos' ? page : ''} />
               {page === 'ajustes' ? (
                  <Settings app={app} />
               ) : (
                  <Gallery key={page} favorites={page === 'favoritos'} items={items} app={app} />
               )}
            </>
         )}
         {panel && <ProjectDialog app={app} panel={panel} />}
         {(toast || error) && (
            <div className="toast row" role="status">
               {error || toast}
               {!error && (
                  <button aria-label="Cerrar aviso" onClick={() => notify('')}>
                     <X size={16} />
                  </button>
               )}
            </div>
         )}
      </>
   );
}
