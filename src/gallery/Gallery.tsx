import {
   ArrowDownWideNarrow,
   Boxes,
   ChevronLeft,
   ChevronRight,
   FolderOpen,
   Grid2x2,
   List,
   Map as MapIcon,
   Star,
} from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';

import { type LibraryProject, manualProjectCreation } from '@shared/api.ts';
import type { ModelLibrary } from '@shared/model-libraries.ts';
import { terrainChunks } from '@shared/overworld.ts';
import { versionLabel } from '@shared/versions.ts';
import type { ModelSummary } from '@shared/voxels.ts';
import { Banner } from './Banner.tsx';
import { SearchBox, Select } from '@/components/Controls.tsx';
import { Header } from '@/app/Header.tsx';
import { RecentModels } from '@/workshop/ModelGallery.tsx';
import { Preview } from './Preview.tsx';
import { ProjectActions } from './ProjectActions.tsx';
import { biomeNames, fold, number, projectLink, type Workspace } from '@/app/workspace.ts';
import './gallery.css';

const pageSize = 12;

/** Keep the first, last and nearby pages reachable in a bounded row.
 * @param current Selected page, starting at one.
 * @param total Number of pages after filtering.
 * @returns Page numbers and gaps in display order.
 */
function pageNumbers(current: number, total: number) {
   if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);
   if (current <= 4) return [1, 2, 3, 4, 5, 'end', total];
   if (current >= total - 3) return [1, 'start', total - 4, total - 3, total - 2, total - 1, total];
   return [1, 'start', current - 1, current, current + 1, 'end', total];
}

/** Load the user's local favorites. No inputs.
 * @returns A validated set of project identifiers.
 */
function saved() {
   try {
      const ids: unknown = JSON.parse(localStorage.getItem('stars') ?? '[]');
      if (Array.isArray(ids) && ids.every((id) => typeof id === 'string'))
         return new Set<string>(ids);
   } catch {
      return new Set<string>();
   }
   return new Set<string>();
}

/** Present a sortable local gallery searchable by name, biome, edition or release.
 * @param props Current library.
 * @param props.app Workspace integrations and active thumbnail lighting mode.
 * @param props.items Entries with current MCP activity in recent-first order.
 * @param props.models Public workshop entries, newest first.
 * @param props.libraries Groups for the recent models.
 * @param props.favorites Whether the current route shows only favorite projects.
 * @returns Project navigation, terrain-aware gallery cards and recent workshop models.
 */
export function Gallery({
   app,
   items,
   models,
   libraries,
   favorites,
}: {
   app: Workspace;
   items: LibraryProject[];
   models: ModelSummary[];
   libraries: ModelLibrary[];
   favorites: boolean;
}) {
   const [query, search] = useState('');
   const [order, sort] = useState('recent');
   const [stars, setStars] = useState(saved);
   const [list, layout] = useState(() => localStorage.getItem('layout') === 'list');
   const toolbar = useRef<HTMLDivElement>(null);
   const results = useRef<HTMLElement>(null);
   const [pagination, setPagination] = useState({ favorites, page: 1 });
   const term = fold(query);
   const filtered = items.filter(
      (p) =>
         (!favorites || stars.has(p.id)) &&
         fold(
            [
               p.name,
               versionLabel(p.version),
               p.world?.biomeMap && biomeNames[p.world.biomeMap.biome],
            ].join(' ')
         ).includes(term)
   );
   if (order === 'name') filtered.sort((a, b) => a.name.localeCompare(b.name, 'es'));
   if (order === 'blocks') filtered.sort((a, b) => b.count - a.count);
   if (order === 'old') filtered.reverse();
   const total = Math.max(1, Math.ceil(filtered.length / pageSize));
   const page = pagination.favorites === favorites ? Math.min(pagination.page, total) : 1;
   if (pagination.favorites !== favorites || page !== pagination.page)
      setPagination({ favorites, page });
   const start = (page - 1) * pageSize;
   const visible = filtered.slice(start, start + pageSize);

   useLayoutEffect(() => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const entry = results.current?.animate(
         [
            { opacity: 0.45, translate: '0 6px' },
            { opacity: 1, translate: '0 0' },
         ],
         { duration: 180, easing: 'ease-out' }
      );
      return () => entry?.cancel();
   }, [favorites, list, order, page]);

   /** Show the requested page and return focus to the start of the results.
    * @param next One-based page requested by the logo or pagination controls.
    * @returns Nothing.
    */
   function goToPage(next: number) {
      if (next === page) return;
      setPagination({ favorites, page: next });
      toolbar.current?.focus({ preventScroll: true });
      toolbar.current?.scrollIntoView({ block: 'start' });
   }

   /** Toggle one local favorite without changing project revisions.
    * @param id Project identifier.
    * @returns Nothing.
    */
   function star(id: string) {
      const next = new Set(stars);
      if (!next.delete(id)) next.add(id);
      setStars(next);
      localStorage.setItem('stars', JSON.stringify([...next]));
   }
   const content = (
      <main className="wrap gallery">
         <Banner app={app} />
         <div
            className="library-bar row"
            role="group"
            aria-label="Opciones de proyectos"
            ref={toolbar}
            tabIndex={-1}
         >
            <div className="library-search row">
               <SearchBox
                  label="Buscar proyectos..."
                  value={query}
                  change={(value) => {
                     search(value);
                     setPagination({ favorites, page: 1 });
                  }}
               />
               <a
                  className="library-filter"
                  href={favorites ? '#' : '#favoritos'}
                  aria-current={favorites ? 'page' : undefined}
                  title={favorites ? 'Mostrar todos los proyectos' : 'Solo favoritos'}
               >
                  Favoritos
               </a>
            </div>
            <div className="library-options row">
               <Select
                  label="Ordenar por"
                  value={order}
                  change={(value) => {
                     sort(value);
                     setPagination({ favorites, page: 1 });
                  }}
                  icon={<ArrowDownWideNarrow size={18} />}
               >
                  <option value="recent">Más recientes</option>
                  <option value="old">Más antiguos</option>
                  <option value="name">Nombre A–Z</option>
                  <option value="blocks">Más bloques</option>
               </Select>
               <div className="segment">
                  {(
                     [
                        ['Cuadrícula', Grid2x2, false],
                        ['Lista', List, true],
                     ] as const
                  ).map(([label, Icon, value]) => (
                     <button
                        key={label}
                        aria-label={label}
                        title={label}
                        aria-pressed={list === value}
                        onClick={() => {
                           layout(value);
                           localStorage.setItem('layout', value ? 'list' : 'grid');
                        }}
                     >
                        <Icon size={18} />
                     </button>
                  ))}
               </div>
            </div>
         </div>
         {!app.config.versions.length && (
            <div className="notice">
               Inicia Minecraft Java desde Minecraft Launcher o selecciona la carpeta del juego en
               Ajustes.
            </div>
         )}
         {!filtered.length ? (
            <div className="center">
               <FolderOpen size={36} />
               <h2>
                  {query
                     ? 'Sin resultados'
                     : favorites
                       ? 'Sin favoritos'
                       : models.length
                         ? 'Aún no hay construcciones'
                         : 'Tu biblioteca está vacía'}
               </h2>
               <p>
                  {query
                     ? 'Prueba otro nombre, edición o versión.'
                     : favorites
                       ? 'Marca la estrella de un proyecto para añadirlo a favoritos.'
                       : manualProjectCreation.enabled
                         ? 'Crea un proyecto o importa una construcción de Java o Bedrock.'
                         : 'Crea un mundo o importa una construcción o un mapa de Blocksmith.'}
               </p>
               {query && (
                  <button className="btn" onClick={() => search('')}>
                     Limpiar búsqueda
                  </button>
               )}
            </div>
         ) : (
            <section
               ref={results}
               aria-label="Construcciones"
               className={'cards ' + (list ? 'list' : '')}
            >
               {visible.map((p) => {
                  const favorite = stars.has(p.id);
                  const chunks = terrainChunks(p.world);
                  const map = p.world?.biomeMap;
                  const source = map ? biomeNames[map.biome] : 'Mundo precargado';
                  const terrain = map
                     ? number(map.columns) + ' m²'
                     : chunks === 1
                       ? '1 chunk'
                       : number(chunks) + ' chunks';
                  const available = app.config.versions.some((v) => v.id === p.version);
                  return (
                     <article
                        key={p.id}
                        className="card"
                        onClick={(event) => {
                           if (
                              event.target instanceof Element &&
                              !event.target.closest('a, button, .actions-menu') &&
                              !window.getSelection()?.toString()
                           ) {
                              event.currentTarget.querySelector<HTMLAnchorElement>('h2 a')?.click();
                           }
                        }}
                     >
                        <div className="cover">
                           <Preview
                              key={p.snapshot + ':' + chunks + ':' + app.renderMode}
                              project={p}
                              display={app.renderMode}
                           />
                           {p.world && (
                              <span className="world-preload" title={source + ' · ' + terrain}>
                                 <MapIcon size={16} aria-hidden="true" />
                                 <span>{source}</span>
                              </span>
                           )}
                           <button
                              className="favorite"
                              title={favorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}
                              aria-label={'Favorito ' + p.name}
                              aria-pressed={favorite}
                              onClick={() => star(p.id)}
                           >
                              <Star size={17} fill={favorite ? 'currentColor' : 'none'} />
                           </button>
                        </div>
                        <div className="summary row">
                           <div className="grow">
                              <h2>
                                 <a href={projectLink(p.id)} title={p.name}>
                                    {p.name}
                                 </a>
                              </h2>
                              <div className="stats">
                                 {p.world && !p.count ? (
                                    <span>
                                       <Grid2x2 size={16} aria-hidden="true" />
                                       {terrain}
                                    </span>
                                 ) : (
                                    <span>
                                       <Boxes size={16} aria-hidden="true" />
                                       {number(p.count)} {p.count === 1 ? 'bloque' : 'bloques'}
                                    </span>
                                 )}
                                 <span>
                                    {available ? '' : 'Falta '}
                                    {versionLabel(p.version)}
                                 </span>
                              </div>
                           </div>
                           <ProjectActions app={app} project={p} />
                        </div>
                     </article>
                  );
               })}
            </section>
         )}
         {total > 1 && (
            <nav className="project-pages" aria-label="Páginas de proyectos">
               <span className="muted" role="status">
                  {number(start + 1)}–{number(start + visible.length)} de {number(filtered.length)}{' '}
                  proyectos
               </span>
               <div className="row">
                  <button
                     type="button"
                     aria-label="Página anterior"
                     disabled={page === 1}
                     onClick={() => goToPage(page - 1)}
                  >
                     <ChevronLeft size={18} />
                  </button>
                  {pageNumbers(page, total).map((item) =>
                     typeof item === 'number' ? (
                        <button
                           key={item}
                           type="button"
                           aria-label={'Página ' + item}
                           aria-current={item === page ? 'page' : undefined}
                           onClick={() => goToPage(item)}
                        >
                           {item}
                        </button>
                     ) : (
                        <span key={item} aria-hidden="true">
                           …
                        </span>
                     )
                  )}
                  <button
                     type="button"
                     aria-label="Página siguiente"
                     disabled={page === total}
                     onClick={() => goToPage(page + 1)}
                  >
                     <ChevronRight size={18} />
                  </button>
               </div>
            </nav>
         )}
         {!favorites && !term && models.length > 0 && (
            <RecentModels items={models} libraries={libraries} app={app} />
         )}
      </main>
   );
   return (
      <>
         <Header section="projects" onHome={() => goToPage(1)} />
         {content}
      </>
   );
}
