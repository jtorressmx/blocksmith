import {
   ArrowLeft,
   BookOpen,
   Box,
   Boxes,
   Download,
   LoaderCircle,
   PackageOpen,
   PlugZap,
   Undo2,
} from 'lucide-react';
import { useEffect, useState } from 'react';

import type { Build, Project } from '../shared/types.ts';
import { download, message, read } from './client.ts';
import { Guide } from './guide/Guide.tsx';
import { Materials } from './Materials.tsx';
import { Viewport } from './Viewport.tsx';
import { number, type Workspace } from './workspace.ts';
import './viewer.css';

/** Open a version-bound snapshot in the read-only workspace.
 * @param props Viewer context.
 * @param props.app Library and modal callbacks.
 * @param props.project Project revision to read.
 * @returns Viewer, empty-project instructions or installation recovery.
 */
export function Viewer({ app, project }: { app: Workspace; project: Project }) {
   const [build, set] = useState<Build>();
   const [error, fail] = useState('');
   const [inventory, show] = useState(false);
   const [guide, follow] = useState(false);
   const available = app.config.versions.some((v) => v.id === project.version);
   useEffect(() => {
      let active = true;
      if (available && project.count)
         void read(project.id)
            .then((b) => {
               if (active) set(b);
            })
            .catch((e) => {
               if (active) fail(message(e));
            });
      return () => {
         active = false;
      };
   }, [project.id, project.count, available]);
   const connect = (
      <button
         className="btn"
         title="Conectar MCP"
         aria-label="Conectar MCP"
         onClick={() => app.show({ kind: 'mcp', project })}
      >
         <PlugZap size={18} />
         <span className="wide">MCP</span>
      </button>
   );
   return (
      <main className="viewer">
         <header className="row">
            <a className="icon" href="#" aria-label="Volver a proyectos">
               <ArrowLeft size={22} />
            </a>
            <div className="grow">
               <h1 className="ellipsis">{project.name}</h1>
               <div className="muted ellipsis">
                  Java {project.version} · {number(project.count)} bloques{' '}
                  <span className="wide">· {project.size.join(' × ')}</span>
               </div>
            </div>
            <button
               className="icon"
               title="Deshacer edición de bloques"
               aria-label="Deshacer edición de bloques"
               disabled={project.revision === 1}
               onClick={() => app.show({ kind: 'undo', project })}
            >
               <Undo2 size={19} />
            </button>
            {connect}
            <button
               className="btn"
               aria-label={guide ? 'Vista 3D' : 'Guía por capas'}
               title={guide ? 'Vista 3D' : 'Guía por capas'}
               disabled={!build}
               onClick={() => follow(!guide)}
            >
               {guide ? <Box size={18} /> : <BookOpen size={18} />}
               <span className="wide">{guide ? 'Vista 3D' : 'Guía por capas'}</span>
            </button>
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
            <button
               className="btn primary"
               aria-label="Exportar .litematic"
               title="Exportar .litematic"
               disabled={!build}
               onClick={() => void download(project).catch((e) => app.notify(message(e)))}
            >
               <Download size={18} />
               <span className="wide">Exportar .litematic</span>
            </button>
         </header>
         {!available ? (
            <div className="center">
               <h2>Falta Minecraft Java {project.version}</h2>
               <p>Inicia esa versión desde el Launcher y vuelve a buscar las instalaciones.</p>
               <button className="btn primary" onClick={() => app.show({ kind: 'settings' })}>
                  Configurar Java
               </button>
            </div>
         ) : !project.count ? (
            <div className="center">
               <PackageOpen size={44} />
               <h2>Proyecto vacío</h2>
               <p>
                  Conecta tu agente y copia la instrucción de ejemplo para empezar a construir. La
                  vista se actualizará con sus cambios.
               </p>
               <code>{project.id}</code>
               {connect}
            </div>
         ) : error ? (
            <div className="center error">{error}</div>
         ) : build && guide ? (
            <Guide build={build} />
         ) : build ? (
            <Viewport build={build} />
         ) : (
            <div className="center">
               <LoaderCircle className="spin" />
            </div>
         )}
         {build && inventory && <Materials build={build} close={() => show(false)} />}
      </main>
   );
}
