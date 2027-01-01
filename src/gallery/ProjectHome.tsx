import { Box, Plus, SearchX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { LibraryContents, ProjectSpace, SpaceDirectory } from '@shared/spaces.ts';
import { versionLabel } from '@shared/versions.ts';
import { spaceLink, spacePreview } from '@/api/client.ts';
import { CreateSpaceDialog, releaseLabel } from '@/app/CreateSpaceDialog.tsx';
import { Header } from '@/app/Header.tsx';
import { fold, type Workspace } from '@/app/workspace.ts';
import { SearchBox, Select } from '@/components/Controls.tsx';
import { ModelIcon } from '@/workshop/ModelCard.tsx';
import { ContentGrid, type ContentEntry } from './ContentGrid.tsx';
import { Preview } from './Preview.tsx';
import { SpaceActions } from './SpaceActions.tsx';
import './banner.css';
import './project-home.css';

type CardInfo = ProjectSpace & { release: string };

/** Load model covers and supplemental build previews for a visible workspace.
 * @param props Card context.
 * @param props.project Workspace identity and version.
 * @param props.contents Summaries already available on the aggregated homepage.
 * @param props.app Thumbnail lighting and clipboard actions.
 * @returns A square project link with four preview slots and an action menu.
 */
function SpaceCard({
   project,
   app,
   contents,
}: {
   project: CardInfo;
   app: Workspace;
   contents?: LibraryContents;
}) {
   const { id, name, release } = project;
   const card = useRef<HTMLElement>(null);
   const [preview, set] = useState<Awaited<ReturnType<typeof spacePreview>>>();
   const [failed, fail] = useState(false);
   useEffect(() => {
      const element = card.current;
      if (!element || contents) return;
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
   }, [id, contents]);
   const cover = contents ?? preview;
   const cells = cover
      ? [
           ...cover.models.slice(0, 4).map((item) => (
              <div className="preview workspace-model" key={item.id + item.revision}>
                 <ModelIcon item={item} workspace={id} />
              </div>
           )),
           ...cover.builds
              .slice(0, Math.max(0, 4 - cover.models.length))
              .map((item) => (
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
            <SpaceActions space={project} app={app} />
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
 * @param props.contents Optional complete homepage inventory across all projects.
 * @param props.directory Registered projects and supported releases.
 * @returns Creation, search, ordering and a grid of project cards.
 */
export function ProjectHome({
   app,
   directory,
   contents,
}: {
   app: Workspace;
   directory: SpaceDirectory;
   contents?: LibraryContents[];
}) {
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
   const byId = new Map(contents?.map((entry) => [entry.space?.id, entry]));
   const entries: ContentEntry[] = (contents ?? []).flatMap(({ space, builds, models }) => [
      ...builds.map((item) => ({ type: 'build' as const, item, space })),
      ...models.map((item) => ({ type: 'model' as const, item, space })),
   ]);
   const visible = entries.filter(
      ({ item, space }) =>
         !term ||
         item.id === term ||
         space?.id === term ||
         fold(
            [
               item.name,
               space?.name ?? 'Sin proyecto',
               space ? releaseLabel(space.target) : '',
               'version' in item ? versionLabel(item.version) : '',
            ].join(' ')
         ).includes(term)
   );
   visible.sort((a, b) => {
      if (order === 'name') return a.item.name.localeCompare(b.item.name, 'es', { numeric: true });
      if (order === 'release')
         return (a.space?.target ?? ('version' in a.item ? a.item.version : '')).localeCompare(
            b.space?.target ?? ('version' in b.item ? b.item.version : ''),
            'es',
            { numeric: true }
         );
      return (a.item.updated - b.item.updated) * (order === 'old' ? 1 : -1);
   });
   return (
      <>
         <Header section={contents ? 'home' : 'projects'} space={null} />
         <main className="wrap gallery project-home">
            <section className="banner">
               <h1>Mis proyectos</h1>
               <button className="btn primary" onClick={() => create(true)}>
                  <Plus size={20} />
                  Nuevo proyecto
               </button>
            </section>
            {(projects.length > 0 || entries.length > 0) && (
               <div className="row library-bar">
                  <SearchBox
                     value={query}
                     change={search}
                     label="Buscar por nombre, versión o ID"
                  />
                  <Select
                     label={contents ? 'Ordenar elementos' : 'Ordenar proyectos'}
                     value={order}
                     change={sort}
                  >
                     <option value="recent">Más nuevos</option>
                     <option value="old">Más antiguos</option>
                     <option value="name">Nombre A–Z</option>
                     <option value="release">Versión</option>
                  </Select>
               </div>
            )}
            {!matches.length && contents ? (
               <p className="muted home-empty">
                  {term ? 'No se encontraron proyectos.' : 'Aún no hay proyectos.'}
               </p>
            ) : !projects.length ? (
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
                     <SpaceCard
                        contents={byId.get(project.id)}
                        key={project.id}
                        project={project}
                        app={app}
                     />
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
            {contents &&
               (
                  [
                     ['build', 'Construcciones'],
                     ['model', 'Modelos 3D'],
                  ] as const
               ).map(([type, title]) => {
                  const cards = visible.filter((entry) => entry.type === type);
                  return (
                     <section key={type} className="home-section">
                        <h2>
                           {title}
                           <span>{cards.length}</span>
                        </h2>
                        {cards.length ? (
                           <ContentGrid entries={cards} label={title} app={app} />
                        ) : (
                           <p className="muted home-empty">
                              {term
                                 ? 'Sin resultados'
                                 : type === 'build'
                                   ? 'Aún no hay construcciones.'
                                   : 'Aún no hay modelos.'}
                           </p>
                        )}
                     </section>
                  );
               })}
            {creating && (
               <CreateSpaceDialog targets={directory.targets} close={() => create(false)} />
            )}
         </main>
      </>
   );
}
