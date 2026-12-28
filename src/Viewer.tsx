import { ArrowLeft, Box, LoaderCircle, PackageOpen, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { crop, emptyMap } from '../shared/map.ts';
import type { Build, Project, Zone } from '../shared/types.ts';
import { BlockNames } from './blockNames.ts';
import { blockNames, message, read } from './client.ts';
import { Export } from './Export.tsx';
import { Guide } from './guide/Guide.tsx';
import { Viewport } from './Viewport.tsx';
import { blockLocale, type Workspace } from './workspace.ts';
import './viewer.css';

/** Open a project snapshot and share its active map selection between model and guide.
 * @param props Viewer context.
 * @param props.app Library, active display mode and dialog callbacks.
 * @param props.project Project revision to read.
 * @returns Map controls, scoped viewer, empty-project instructions or installation recovery.
 */
export function Viewer({ app, project }: { app: Workspace; project: Project }) {
   const [loaded, set] = useState<Build>();
   const build = loaded?.snapshot === project.snapshot ? loaded : undefined;
   const [scope, isolate] = useState<string>();
   const map = build?.map ?? emptyMap;
   const zone = map.zones.find((entry) => entry.id === scope);
   const view = useMemo(() => (build && zone ? crop(build, zone) : build), [build, zone]);
   const [error, fail] = useState('');
   const [guide, follow] = useState(false);
   const [titles, setTitles] = useState(new Map<string, string>());
   const available = app.config.versions.some((v) => v.id === project.version);
   const locale = blockLocale(app.config.languages[project.version] ?? [], app.locale);
   const { notify } = app;
   useEffect(() => {
      let active = true;
      if (available && project.count) {
         void blockNames(project.version, locale)
            .then((entries) => {
               if (active) setTitles(entries);
            })
            .catch(() => {
               if (!active) return;
               setTitles(new Map());
               notify('No se pudieron cargar las traducciones de los bloques.');
            });
      }
      return () => {
         active = false;
      };
   }, [project.version, project.count, available, locale, notify]);
   useEffect(() => {
      let active = true;
      fail('');
      if (available) {
         void read(project.id, !!project.count)
            .then((b) => {
               if (active) set(b);
            })
            .catch((e) => {
               if (active) fail(message(e));
            });
      }
      return () => {
         active = false;
      };
   }, [project.id, project.count, project.snapshot, available]);

   /** Open a zone in the current view.
    * @param entry Destination, omitted to restore the full map.
    * @returns Nothing.
    */
   function visit(entry?: Zone) {
      isolate(entry?.id);
   }

   const key = project.snapshot + ':' + (zone?.id ?? '');
   return (
      <main className="viewer">
         <header className="row">
            <a className="icon" href="#" aria-label="Volver a proyectos">
               <ArrowLeft size={22} />
            </a>
            <div className="grow">
               <h1 className="ellipsis">{project.name}</h1>
               <div className="muted ellipsis">Java {project.version}</div>
            </div>
            <button
               className="icon"
               title="Deshacer última edición"
               aria-label="Deshacer última edición"
               disabled={!project.canUndo}
               onClick={() => app.show({ kind: 'undo', project })}
            >
               <Undo2 size={19} />
            </button>
            {guide && (
               <button className="btn back-to-model" onClick={() => follow(false)}>
                  <Box size={18} />
                  Vista 3D
               </button>
            )}
            <BlockNames value={titles}>
               <Export
                  key={key}
                  project={project}
                  zone={zone}
                  disabled={!view?.count}
                  support={view?.support}
               />
            </BlockNames>
         </header>
         {!available ? (
            <div className="center">
               <h2>Falta Minecraft Java {project.version}</h2>
               <p>Inicia esa versión desde el Launcher y vuelve a buscar las instalaciones.</p>
               <a className="btn primary" href="#ajustes">
                  Configurar Java
               </a>
            </div>
         ) : error ? (
            <div className="center error">{error}</div>
         ) : !project.count ? (
            <div className="center">
               <PackageOpen className="construction-icon" size={44} aria-hidden="true" />
               <h2>En construcción</h2>
               <p>
                  Dile a tu IA qué construir en este proyecto de Blocksmith e indica su nombre. Si
                  hay varios con el mismo nombre, comparte este identificador.
               </p>
               <code>{project.id}</code>
               <a className="btn" href="#ajustes">
                  Ir a ajustes
               </a>
            </div>
         ) : view && !view.count ? (
            <div className="center">
               <h2>Esta zona aún no tiene bloques</h2>
               <p>
                  Pide a tu IA que construya dentro de «{zone?.name}» o ajusta sus esquinas en el
                  mapa.
               </p>
               <button className="btn" onClick={() => visit()}>
                  Ver mapa completo
               </button>
            </div>
         ) : view ? (
            <BlockNames value={titles}>
               <Viewport
                  key={key}
                  build={view}
                  display={app.display}
                  setDisplay={app.setDisplay}
                  hidden={guide}
                  openGuide={() => follow(true)}
               />
               {guide && <Guide key={key} build={view} zone={zone} visit={visit} />}
            </BlockNames>
         ) : (
            <div className="center">
               <LoaderCircle className="spin" />
            </div>
         )}
      </main>
   );
}
