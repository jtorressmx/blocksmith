import { ArrowRight, Bot, Check, Copy, Folder, FolderOpen, Plus } from 'lucide-react';
import { useRef, useState } from 'react';

import type { LibraryProject } from '@shared/api.ts';
import type { SpaceDirectory } from '@shared/spaces.ts';
import type { ModelSummary } from '@shared/voxels.ts';
import { message, openSpace } from '@/api/client.ts';
import { CreateSpaceDialog, releaseLabel } from '@/app/CreateSpaceDialog.tsx';
import { Header } from '@/app/Header.tsx';
import type { Workspace } from '@/app/workspace.ts';
import { ProjectGrid } from './ProjectGrid.tsx';
import './banner.css';
import './project-home.css';

/** Present the active project and the other available workspaces.
 * @param props Home page state.
 * @param props.app Current project settings and actions.
 * @param props.directory Projects and the default for new agents.
 * @param props.builds All constructions in the open project.
 * @param props.models Workshop families and pending model activity.
 * @returns Project creation, current contents and scoped navigation.
 */
export function ProjectHome({
   app,
   directory,
   builds,
   models,
}: {
   app: Workspace;
   directory: SpaceDirectory;
   builds: LibraryProject[];
   models: ModelSummary[];
}) {
   const [creating, create] = useState(false);
   const [busy, pending] = useState(false);
   const otherProjects = useRef<HTMLElement>(null);
   const active = app.config.space;
   const id = active?.id ?? 'legacy';
   const others = [
      ...directory.spaces.map((s) => ({ ...s, label: releaseLabel(s.target) })),
      { id: 'legacy', name: 'Biblioteca anterior', label: 'Varias versiones' },
   ].filter((s) => s.id !== id);

   /** Open another library without reassigning agents unless requested.
    * @param next Registered project ID or legacy.
    * @param assign Change the destination of future connections.
    * @returns Completion after navigation or an error message.
    */
   async function open(next: string, assign = false) {
      if (busy) return;
      pending(true);
      try {
         await openSpace({ id: next, assign });
      } catch (e) {
         app.notify(message(e));
         pending(false);
      }
   }

   return (
      <>
         <Header section="projects" space={active} />
         <main className="wrap gallery project-home">
            <section className="banner">
               <h1>Mis proyectos</h1>
               <div className="row">
                  <button className="btn primary" onClick={() => create(true)}>
                     <Plus size={20} />
                     Nuevo proyecto
                  </button>
                  {others.length > 0 && (
                     <button
                        className="btn import"
                        onClick={() => {
                           const target = otherProjects.current;
                           target?.scrollIntoView({ block: 'start' });
                           target?.querySelector('button')?.focus({ preventScroll: true });
                        }}
                     >
                        <FolderOpen size={17} />
                        Cambiar proyecto
                     </button>
                  )}
               </div>
            </section>
            <section className="workspace-card" aria-labelledby="workspace-title">
               <div className="workspace-heading row">
                  <div className="row grow">
                     <span className="workspace-icon">
                        <FolderOpen size={24} />
                     </span>
                     <div className="grow">
                        <h2 id="workspace-title">{active?.name ?? 'Biblioteca anterior'}</h2>
                        <p className="muted">
                           {active ? releaseLabel(active.target) : 'Varias versiones'}
                        </p>
                     </div>
                  </div>
                  <div className="row workspace-tools">
                     {directory.assigned === id ? (
                        <span className="agent-destination">
                           <Check size={16} />
                           Asignado a nuevos agentes
                        </span>
                     ) : (
                        <button className="btn" disabled={busy} onClick={() => void open(id, true)}>
                           <Bot size={17} />
                           Asignar a nuevos agentes
                        </button>
                     )}
                     {active && (
                        <button
                           className="icon"
                           aria-label="Copiar ID del proyecto"
                           title="Copiar ID del proyecto"
                           onClick={() => void app.copyId(id)}
                        >
                           <Copy size={17} />
                        </button>
                     )}
                  </div>
               </div>
               <ProjectGrid app={app} builds={builds} models={models} />
            </section>
            {others.length > 0 && (
               <section ref={otherProjects} aria-label="Otros proyectos" className="other-spaces">
                  {others.map((other) => (
                     <button
                        className="workspace-row"
                        key={other.id}
                        disabled={busy}
                        onClick={() => void open(other.id)}
                     >
                        <Folder size={21} />
                        <span className="grow">
                           <strong>{other.name}</strong>
                           <small>{other.label}</small>
                        </span>
                        {directory.assigned === other.id && (
                           <Bot size={18} aria-label="Asignado a nuevos agentes" />
                        )}
                        <span className="wide">Abrir</span>
                        <ArrowRight size={17} />
                     </button>
                  ))}
               </section>
            )}
            {creating && (
               <CreateSpaceDialog targets={directory.targets} close={() => create(false)} />
            )}
         </main>
      </>
   );
}
