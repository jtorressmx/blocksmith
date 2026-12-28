import { ArrowLeft, Box, LoaderCircle, PackageOpen, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { Build, Project } from '../shared/types.ts';
import { BlockNames } from './blockNames.ts';
import { blockNames, message, read } from './client.ts';
import { Export } from './Export.tsx';
import { Guide } from './guide/Guide.tsx';
import { Viewport } from './Viewport.tsx';
import { blockLocale, type Workspace } from './workspace.ts';
import './viewer.css';

/** Open a version-bound snapshot in the read-only workspace.
 * @param props Viewer context.
 * @param props.app Library, active display mode and dialog callbacks.
 * @param props.project Project revision to read.
 * @returns Viewer with export checks, empty-project instructions or installation recovery.
 */
export function Viewer({ app, project }: { app: Workspace; project: Project }) {
   const [build, set] = useState<Build>();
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
      if (available && project.count) {
         void read(project.id, true)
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
            <div className="project-heading grow row">
               <h1 className="ellipsis">{project.name}</h1>
               <span className="muted ellipsis">Java {project.version}</span>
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
               <Export project={project} disabled={!build} support={build?.support} />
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
         ) : error ? (
            <div className="center error">{error}</div>
         ) : build ? (
            <BlockNames value={titles}>
               <Viewport
                  build={build}
                  display={app.display}
                  setDisplay={app.setDisplay}
                  hidden={guide}
                  openGuide={() => follow(true)}
               />
               {guide && <Guide build={build} />}
            </BlockNames>
         ) : (
            <div className="center">
               <LoaderCircle className="spin" />
            </div>
         )}
      </main>
   );
}
