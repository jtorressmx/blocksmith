import { X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { LibraryProject, Setup } from '@shared/api.ts';
import type { ModelLibrary } from '@shared/model-libraries.ts';
import type { PlanCard } from '@shared/model-plan.ts';
import type { SpaceDirectory, LibraryIndex } from '@shared/spaces.ts';
import type { ModelSummary } from '@shared/voxels.ts';
import {
   command,
   libraryIndex,
   message,
   modelGallery,
   projects,
   setup,
   spaces,
} from '@/api/client.ts';
import { bindSpace, pageSpace, followLibraryLink } from '@/api/space.ts';
import { Dialog } from '@/components/Controls.tsx';
import { Gallery } from '@/gallery/Gallery.tsx';
import { ModelGallery } from '@/workshop/ModelGallery.tsx';
import { ProjectGrid } from '@/gallery/ProjectGrid.tsx';
import { ProjectHome } from '@/gallery/ProjectHome.tsx';
import { ProjectDialog } from '@/gallery/ProjectDialog.tsx';
import {
   defaultBrightness,
   type DisplayStyle,
   displayStyles,
   type Graphics,
   savedGraphics,
} from '@/scene/display.ts';
import { SessionProvider } from '@/settings/Sessions.tsx';
import { Settings } from '@/settings/Settings.tsx';
import { pruneThumbnails } from '@/gallery/thumbnails.ts';
import { Viewer } from '@/viewer/Viewer.tsx';
import { viewerParent, type ClipboardKind, type Panel, type Workspace } from '@/app/workspace.ts';

const clipboard = {
   id: { title: 'Copiar ID', success: 'ID copiado' },
   resource: {
      title: 'Copiar referencia',
      success: 'Referencia copiada. Pégala en tu mensaje al agente.',
   },
   command: { title: 'Copiar comando', success: 'Comando copiado' },
};

/** Restore the lighting preference on this device. No inputs.
 * @returns The selected mode or Vanilla for legacy, missing or unreadable settings.
 */
function savedDisplay(): DisplayStyle {
   try {
      const saved = localStorage.getItem('display');
      return displayStyles.find((mode) => mode === saved) ?? 'lit';
   } catch {
      return 'lit';
   }
}

/** Restore block emission independently of the selected display style. No inputs.
 * @returns True unless the user explicitly disabled dynamic lighting.
 */
function savedDynamicLight() {
   try {
      return localStorage.getItem('dynamic-light') !== 'false';
   } catch {
      return true;
   }
}

/** Read the viewer brightness saved on this device. No inputs.
 * @returns A normalized level or the default when storage is unavailable or invalid.
 */
function savedBrightness() {
   try {
      const stored = localStorage.getItem('brightness');
      const level = Number(stored);
      if (stored?.trim() && level >= 0 && level <= 1) return level;
   } catch {
      return defaultBrightness;
   }
   return defaultBrightness;
}

/** Recover the previous browser-only selection for a new shared profile. No inputs.
 * @returns A valid legacy locale or null when the default should apply.
 */
function legacyLocale() {
   try {
      const code = localStorage.getItem('block-language');
      return code && /^[a-z0-9_]{1,32}$/.test(code) ? code : null;
   } catch {
      return null;
   }
}

/** Map legacy mixed-library links to standalone builds and bare project URLs to their contents. No inputs.
 * @returns Route for the requested workspace.
 */
function galleryRoute() {
   const id = new URLSearchParams(location.search).get('workspace');
   const scoped = id && id !== 'legacy';
   const page = location.hash.slice(1);
   if (page === 'contenido' && !scoped) return 'construcciones';
   return !page && scoped ? 'contenido' : page;
}

/** Keep project and published model summaries in sync with MCP. No inputs.
 * The document provides the initial loading screen.
 * @returns The library, model workshop, settings, a project or a startup error.
 */
export function App() {
   const [page, navigate] = useState(galleryRoute);
   const [config, configure] = useState<Setup>();
   const [directory, setDirectory] = useState<SpaceDirectory | LibraryIndex>();
   const [items, set] = useState<LibraryProject[]>([]);
   const [plans, setPlans] = useState<PlanCard[]>([]);
   const [objects, setObjects] = useState<ModelSummary[]>([]);
   const [libraries, setLibraries] = useState<ModelLibrary[]>([]);
   const [display, setMode] = useState(savedDisplay);
   const [dynamicLight, setEmission] = useState(savedDynamicLight);
   const [graphics, setQuality] = useState(savedGraphics);
   const [brightness, setLevel] = useState(savedBrightness);
   const languageWrites = useRef(Promise.resolve());
   const [panel, show] = useState<Panel | null>(null);
   const [error, fail] = useState('');
   const [toast, notify] = useState('');
   const [manualId, setManualId] = useState<{ value: string; kind: ClipboardKind }>();
   const current = useRef(0);
   const initialized = useRef(false);
   const loading = !config && !error;
   useEffect(() => {
      if (config && page && page !== 'proyectos')
         void pruneThumbnails(items, config.space?.id ?? 'legacy');
   }, [config, items, page]);
   useLayoutEffect(
      /** Remove the static loading screen after the library or error renders. No inputs.
       * @returns Nothing.
       */
      function dismissStartup() {
         if (!loading) document.getElementById('startup')?.remove();
      },
      [loading]
   );
   /** Save selections in order so rapid changes cannot restore an earlier language.
    * @param code Minecraft locale selected or recovered from browser storage.
    * @returns Nothing. Failed saves are reported without blocking the viewer.
    */
   const saveLanguage = useCallback((code: string) => {
      languageWrites.current = languageWrites.current.then(async () => {
         try {
            await command({ action: 'language', locale: code });
         } catch {
            notify('No se pudo guardar el idioma para el MCP. Solo se aplicará en esta sesión.');
         }
      });
   }, []);
   /** Reload the library and optionally restore shared preferences.
    * @param settings Whether to fetch the installation and language settings.
    * @returns Completion after applying the latest project list and visible model library.
    */
   const refresh = useCallback(
      async (settings = false) => {
         const sequence = ++current.current;
         const requested = new URLSearchParams(location.search).get('workspace') ?? 'legacy';
         const switching = requested !== pageSpace();
         const open = /^#proyecto\/([0-9a-f-]{36})(?:\/|$)/i.exec(location.hash)?.[1];
         const route = galleryRoute();
         const loadSettings = settings || switching || !initialized.current;
         if (loadSettings) await languageWrites.current;
         const initial = loadSettings ? await setup(requested) : undefined;
         if (sequence !== current.current) return;
         const info = initial?.config;
         const [next, published, index] = await Promise.all([
            route && route !== 'proyectos' ? projects(open, requested) : undefined,
            route.split('/')[0] === 'contenido' || route.startsWith('modelos')
               ? modelGallery(requested).catch(message)
               : undefined,
            !route
               ? libraryIndex()
               : route === 'proyectos'
                 ? (initial?.directory ?? spaces())
                 : undefined,
         ]);
         if (sequence !== current.current) return;
         bindSpace(requested);
         initialized.current = true;
         navigate(route);
         if (switching) {
            setPlans([]);
            setObjects([]);
            setLibraries([]);
            set([]);
            show(null);
            setManualId(undefined);
         }
         if (info && !info.locale) {
            info.locale = legacyLocale();
            if (info.locale) saveLanguage(info.locale);
         }
         if (info) configure(info);
         if (index)
            setDirectory((previous) =>
               previous &&
               !('contents' in index) &&
               !('contents' in previous) &&
               previous.spaces.length === index.spaces.length &&
               index.spaces.every(
                  (space, i) =>
                     space.id === previous.spaces[i].id && space.name === previous.spaces[i].name
               )
                  ? previous
                  : index
            );
         if (published && typeof published !== 'string') {
            const { models, libraries, plans } = published;
            setPlans((previous) =>
               previous.length === plans.length &&
               plans.every((plan, i) => previous[i].planId === plan.planId)
                  ? previous
                  : plans
            );
            setLibraries((previous) =>
               previous.length === libraries.length &&
               libraries.every(
                  (group, i) =>
                     group.id === previous[i].id && group.revision === previous[i].revision
               )
                  ? previous
                  : libraries
            );
            setObjects((previous) =>
               previous.length === models.length &&
               models.every(
                  (model, i) =>
                     model.id === previous[i].id &&
                     model.revision === previous[i].revision &&
                     model.activity === previous[i].activity
               )
                  ? previous
                  : models
            );
         }
         if (next)
            set((prev) =>
               prev.length === next.length &&
               next.every(
                  (p, i) =>
                     p.id === prev[i].id &&
                     p.revision === prev[i].revision &&
                     p.mcpStatus === prev[i].mcpStatus
               )
                  ? prev
                  : next
            );
         fail(typeof published === 'string' ? published : '');
      },
      [saveLanguage]
   );
   useEffect(() => {
      /** Dismiss transient menus and restore the current URL after navigation. No inputs.
       * @returns Nothing.
       */
      function update() {
         for (const popup of document.querySelectorAll<HTMLElement>(':popover-open')) {
            popup.hidePopover();
         }
         void refresh().catch((error) => fail(message(error)));
         show(null);
         setManualId(undefined);
         const page = location.protocol === 'app:' ? document.getElementById('root') : window;
         page?.scrollTo(0, 0);
      }
      window.addEventListener('popstate', update);
      document.addEventListener('click', followLibraryLink);
      void refresh(true).catch((e) => fail(message(e)));
      return () => {
         window.removeEventListener('popstate', update);
         document.removeEventListener('click', followLibraryLink);
      };
   }, [refresh]);
   useEffect(() => {
      if (!config) return;
      /** Refresh a visible library on a change signal, refocus or fallback timer. No inputs.
       * @returns Nothing.
       */
      function poll() {
         if (!document.hidden) void refresh().catch((e) => fail(message(e)));
      }
      const id = setInterval(poll, 2000);
      import.meta.hot?.on('blocksmith:library', poll);
      window.addEventListener('focus', poll);
      document.addEventListener('visibilitychange', poll);
      return () => {
         clearInterval(id);
         import.meta.hot?.off('blocksmith:library', poll);
         window.removeEventListener('focus', poll);
         document.removeEventListener('visibilitychange', poll);
      };
   }, [config, refresh]);
   useEffect(() => {
      if (!toast) return;
      const id = setTimeout(() => notify(''), 4500);
      return () => clearTimeout(id);
   }, [toast]);
   if (!config) {
      return error ? (
         <div className="center">
            <p role="alert">{error}</p>
            {location.search && (
               <a className="library-filter" href="/">
                  Volver a proyectos
               </a>
            )}
            <button className="btn" onClick={() => location.reload()}>
               Reintentar
            </button>
         </div>
      ) : null;
   }
   /** Apply the lighting mode immediately and keep the selection across launches.
    * @param next Mode chosen for project previews and the viewer.
    * @returns Nothing. A failed write leaves the new mode active for this session.
    */
   function setDisplay(next: DisplayStyle) {
      setMode(next);
      try {
         localStorage.setItem('display', next);
      } catch {
         notify('La visualización elegida solo se aplicará durante esta sesión.');
      }
   }
   /** Remember block emission across launches and switches to raw textures.
    * @param enabled Whether luminous blocks light their surroundings in Vanilla.
    * @returns Nothing. A failed write leaves the switch active for this session.
    */
   function setDynamicLight(enabled: boolean) {
      setEmission(enabled);
      try {
         localStorage.setItem('dynamic-light', String(enabled));
      } catch {
         notify('El ajuste de luz dinámica solo se aplicará durante esta sesión.');
      }
   }
   /** Set the viewport quality and remember it for this device.
    * @param next Updated graphics preferences.
    * @returns Nothing.
    */
   function setGraphics(next: Graphics) {
      setQuality(next);
      try {
         localStorage.setItem('graphics', JSON.stringify(next));
      } catch {
         // The active view can still use these settings if persistence is unavailable.
      }
   }

   /** Apply shadow brightness to all models and remember it across launches.
    * @param value Normalized brightness from zero to one.
    * @returns Nothing. Storage failures leave the session preference active.
    */
   function setBrightness(value: number) {
      setLevel(value);
      try {
         localStorage.setItem('brightness', String(value));
      } catch {
         notify('El brillo elegido solo se aplicará durante esta sesión.');
      }
   }
   /** Apply the block language across projects and publish it for MCP searches.
    * @param code Selected Minecraft language code.
    * @returns Nothing. Storage failures leave the session preference active.
    */
   function setLocale(code: string) {
      configure((previous) => previous && { ...previous, locale: code });
      saveLanguage(code);
   }
   /** Copy a stable identifier, game reference or command to the clipboard.
    * @param id Exact text to copy.
    * @param kind Clipboard content for the confirmation and manual fallback.
    * @returns Completion after notifying the player or offering manual selection.
    */
   async function copyId(id: string, kind: ClipboardKind = 'id') {
      try {
         await navigator.clipboard.writeText(id);
         notify(clipboard[kind].success);
      } catch {
         setManualId({ value: id, kind });
      }
   }
   const app: Workspace = {
      config,
      locale: config.locale ?? 'es_mx',
      setLocale,
      display,
      setDisplay,
      renderMode: display === 'lit' && !dynamicLight ? 'sky' : display,
      setDynamicLight,
      graphics,
      setGraphics,
      brightness,
      setBrightness,
      show,
      refresh,
      notify,
      copyId,
   };
   const [section, target, subpage, category] = page.split('/');
   const id = section === 'proyecto' ? target : undefined;
   const project = items.find((p) => p.id === id);
   const settings = (id ? subpage : section) === 'ajustes';
   return (
      <SessionProvider key={config.space?.id ?? 'legacy'} app={app}>
         {project && (
            <Viewer
               key={project.id}
               app={app}
               project={project}
               hidden={settings}
               guidePage={subpage === 'guia'}
            />
         )}
         {settings ? (
            <Settings app={app} projectId={project?.id} category={(id ? category : target) ?? ''} />
         ) : section === 'modelos' ? (
            <ModelGallery
               plans={plans}
               items={objects}
               libraries={libraries}
               app={app}
               id={target}
            />
         ) : id ? (
            !project && (
               <div className="center">
                  <h2>Construcción no disponible</h2>
                  <a className="btn" href={viewerParent('build').href}>
                     {viewerParent('build').label}
                  </a>
               </div>
            )
         ) : (!section || section === 'proyectos') && directory ? (
            <ProjectHome
               key={section}
               app={app}
               directory={directory}
               contents={'contents' in directory ? directory.contents : undefined}
            />
         ) : section === 'contenido' && config.space ? (
            <ProjectGrid
               key={target}
               libraries={libraries}
               groupId={target}
               space={config.space}
               plans={plans}
               app={app}
               builds={items}
               models={objects}
            />
         ) : (
            <Gallery favorites={page === 'favoritos'} items={items} app={app} />
         )}
         {panel && <ProjectDialog items={items} app={app} panel={panel} />}
         {manualId && (
            <Dialog title={clipboard[manualId.kind].title} close={() => setManualId(undefined)}>
               <label>
                  Selecciona el texto y cópialo manualmente.
                  <input
                     readOnly
                     value={manualId.value}
                     onFocus={(event) => event.currentTarget.select()}
                  />
               </label>
            </Dialog>
         )}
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
      </SessionProvider>
   );
}
