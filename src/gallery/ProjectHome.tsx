import { Box, Copy, Plus, SearchX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { ProjectSpace, SpaceDirectory } from '@shared/spaces.ts';
import { spaceLink, spacePreview } from '@/api/client.ts';
import { CreateSpaceDialog, releaseLabel } from '@/app/CreateSpaceDialog.tsx';
import { Header } from '@/app/Header.tsx';
import { fold, type Workspace } from '@/app/workspace.ts';
import { SearchBox, Select } from '@/components/Controls.tsx';
import { ModelIcon } from '@/workshop/ModelCard.tsx';
import { Preview } from './Preview.tsx';
import { SpaceActions } from './SpaceActions.tsx';
import './banner.css';
import './project-home.css';

type CardInfo = ProjectSpace & { release: string };

/** Load model covers and supplemental build previews for a visible workspace.
 * @param props Card context.
 * @param props.project Workspace identity and version.
 * @param props.app Thumbnail lighting and clipboard actions.
 * @returns A square project link with four preview slots and an independent ID button.
 */
function SpaceCard({ project, app }: { project: CardInfo; app: Workspace }) {
   const { id, name, release } = project;
   const card = useRef<HTMLElement>(null);
   const [cover, set] = useState<Awaited<ReturnType<typeof spacePreview>>>();
   const [failed, fail] = useState(false);
   const [revision, refreshCover] = useState(0);
   useEffect(() => {
      const element = card.current;
      if (!element) return;
      let timer: number | undefined;
      let request: AbortController | undefined;
      let visible = false;
      /** Refresh only while visible and cancel obsolete metadata requests. No inputs.
       * @returns Completion after updating this preview or showing a retryable failure.
       */
      async function refresh() {
         window.clearTimeout(timer);
         request?.abort();
         if (!visible || document.hidden) return;
         request = new AbortController();
         const { signal } = request;
         try {
            const data = await spacePreview(id, signal);
            if (!signal.aborted) {
               set(data);
               fail(false);
            }
         } catch {
            if (!signal.aborted) fail(true);
         } finally {
            if (!signal.aborted) timer = window.setTimeout(refresh, 10000);
         }
      }
      const observer = new IntersectionObserver(
         ([entry]) => {
            visible = entry.isIntersecting;
            void refresh();
         },
         { rootMargin: '120px' }
      );
      observer.observe(element);
      document.addEventListener('visibilitychange', refresh);
      return () => {
         observer.disconnect();
         document.removeEventListener('visibilitychange', refresh);
         request?.abort();
         window.clearTimeout(timer);
      };
   }, [id, revision]);
   const cells = cover
      ? [
           ...cover.models.map((item) => (
              <div className="preview workspace-model" key={item.id + item.revision}>
                 <ModelIcon item={item} workspace={id} />
              </div>
           )),
           ...cover.builds.map((item) => (
              <Preview
                 key={item.id + item.snapshot}
                 project={item}
                 workspace={id}
                 display={app.renderMode}
              />
           )),
        ]
      : [];
   return (
      <article className="space-card" ref={card}>
         <div className="space-mosaic" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
               <div className={'cover' + (cells[i] ? '' : ' vacancy')} key={i}>
                  {cells[i] ?? <Box size={24} />}
               </div>
            ))}
         </div>
         <footer className="row">
            <div className="grow">
               <h2 className="ellipsis">
                  <a href={spaceLink(id)} title={name}>
                     {name}
                  </a>
               </h2>
               <p className="muted ellipsis">{release}</p>
            </div>
            <button
               className="icon"
               title="Copiar ID del proyecto"
               aria-label={'Copiar ID de ' + name}
               onClick={() => void app.copyId(id)}
            >
               <Copy size={17} />
            </button>
            <SpaceActions
               space={project}
               app={app}
               copied={() => refreshCover((value) => value + 1)}
            />
         </footer>
         {failed && !cover && (
            <span className="preview-error" role="status">
               Vista previa no disponible
            </span>
         )}
      </article>
   );
}

/** Browse versioned projects without opening one or changing an agent session.
 * @param props Project directory state.
 * @param props.app Page settings and clipboard actions.
 * @param props.directory Registered projects and supported releases.
 * @returns Creation, search, ordering and a grid of project cards.
 */
export function ProjectHome({ app, directory }: { app: Workspace; directory: SpaceDirectory }) {
   const [creating, create] = useState(false);
   const [query, search] = useState('');
   const [order, sort] = useState('recent');
   const term = fold(query);
   const projects = directory.spaces.map((s) => ({
      ...s,
      release: releaseLabel(s.target),
   }));
   if (order === 'name')
      projects.sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
   if (order === 'release')
      projects.sort(
         (a, b) =>
            a.release.localeCompare(b.release, 'es', { numeric: true }) ||
            a.name.localeCompare(b.name, 'es')
      );
   if (order === 'old') projects.reverse();
   const matches = projects.filter(
      (s) => fold(s.name + ' ' + s.release).includes(term) || s.id === term
   );
   return (
      <>
         <Header section="projects" space={null} />
         <main className="wrap gallery project-home">
            <section className="banner">
               <h1>Mis proyectos</h1>
               <button className="btn primary" onClick={() => create(true)}>
                  <Plus size={20} />
                  Nuevo proyecto
               </button>
            </section>
            {projects.length > 0 && (
               <div className="row library-bar">
                  <SearchBox
                     value={query}
                     change={search}
                     label="Buscar por nombre, versión o ID"
                  />
                  <Select label="Ordenar proyectos" value={order} change={sort}>
                     <option value="recent">Más nuevos</option>
                     <option value="old">Más antiguos</option>
                     <option value="name">Nombre A–Z</option>
                     <option value="release">Versión</option>
                  </Select>
               </div>
            )}
            {!projects.length ? (
               <div className="center">
                  <h2>Aún no hay proyectos</h2>
                  <p>
                     Los archivos sin proyecto están en{' '}
                     <a className="library-filter" href="/#construcciones">
                        Construcciones
                     </a>{' '}
                     y{' '}
                     <a className="library-filter" href="/#modelos">
                        Modelos 3D
                     </a>
                     .
                  </p>
               </div>
            ) : matches.length ? (
               <section className="space-list" aria-label="Proyectos">
                  {matches.map((project) => (
                     <SpaceCard key={project.id} project={project} app={app} />
                  ))}
               </section>
            ) : (
               <div className="center">
                  <SearchX size={32} />
                  <h2>Sin resultados</h2>
                  <button className="btn" onClick={() => search('')}>
                     Mostrar proyectos
                  </button>
               </div>
            )}
            {creating && (
               <CreateSpaceDialog targets={directory.targets} close={() => create(false)} />
            )}
         </main>
      </>
   );
}
