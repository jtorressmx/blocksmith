import { ArrowLeft, Box, Boxes, LoaderCircle, PackageOpen, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { Build, Project } from '../shared/types.ts';
import { BlockNames } from './blockNames.ts';
import { catalog, message, read } from './client.ts';
import { Export } from './Export.tsx';
import { Guide } from './guide/Guide.tsx';
import { Materials } from './Materials.tsx';
import { Viewport } from './Viewport.tsx';
import { blockLocale, type Workspace } from './workspace.ts';
import './viewer.css';

/** Open a version-bound snapshot in the read-only workspace.
 * @param props Viewer context.
 * @param props.app Library, active display mode and dialog callbacks.
 * @param props.project Project revision to read.
 * @returns Viewer, empty-project instructions or installation recovery.
 */
export function Viewer({ app, project }: { app: Workspace; project: Project }) {
   const [build, set] = useState<Build>();
   const [error, fail] = useState('');
   const [inventory, show] = useState(false);
   const [guide, follow] = useState(false);
   const [titles, setTitles] = useState(new Map<string, string>());
   const available = app.config.versions.some((v) => v.id === project.version);
   const locale = blockLocale(app.config.languages[project.version] ?? [], app.locale);
   const { notify } = app;
   useEffect(() => {
      let active = true;
      if (available && project.count) {
         void catalog(project.version, locale)
            .then((entries) => {
               if (active) setTitles(new Map(entries.map((entry) => [entry.id, entry.name])));
            })
            .catch(() => {
               if (!active) return;
               setTitles(new Map());
               notify('No se pudieron cargar los nombres de los bloques. Se mostrarán los IDs.');
            });
      }
      return () => {
         active = false;
      };
   }, [project.version, project.count, available, locale, notify]);
   useEffect(() => {
      let active = true;
      if (available && project.count) {
         void read(project.id)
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
   }, [project.id, project.count, available]);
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
               title="Deshacer edición de bloques"
               aria-label="Deshacer edición de bloques"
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
            <button
               className="btn"
               aria-label="Materiales"
               title="Materiales"
               disabled={!build}
               onClick={() => show(true)}
            >
               <Boxes size={18} />
               <span className="wide">Materiales</span>
            </button>
            <Export project={project} disabled={!build} />
         </header>
         {!available ? (
            <div className="center">
               <h2>Falta Minecraft Java {project.version}</h2>
               <p>Inicia esa versión desde el Launcher y vuelve a buscar las instalaciones.</p>
               <a className="btn primary" href="#ajustes">
                  Configurar Java
               </a>
            </div>
         ) : !project.count ? (
            <div className="center">
               <PackageOpen size={44} />
               <h2>Proyecto vacío</h2>
               <p>
                  Comparte el identificador del proyecto con tu agente MCP. Verás la construcción
                  aquí cuando añada los primeros bloques.
               </p>
               <code>{project.id}</code>
               <a className="btn" href="#ajustes">
                  Ir a ajustes
               </a>
            </div>
         ) : error ? (
            <div className="center error">{error}</div>
         ) : build ? (
            <BlockNames value={titles}>
               <Viewport
                  build={build}
                  display={app.display}
                  hidden={guide}
                  openGuide={() => follow(true)}
               />
               {guide && <Guide build={build} />}
               {inventory && <Materials build={build} close={() => show(false)} />}
            </BlockNames>
         ) : (
            <div className="center">
               <LoaderCircle className="spin" />
            </div>
         )}
      </main>
   );
}
