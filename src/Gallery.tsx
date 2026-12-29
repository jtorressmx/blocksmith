import { ArrowDownWideNarrow, Boxes, FolderOpen, Grid2x2, List, Star } from 'lucide-react';
import { useState } from 'react';

import { manualProjectCreation } from '../shared/api.ts';
import type { Project } from '../shared/types.ts';
import { Banner } from './Banner.tsx';
import { SearchBox, Select } from './Controls.tsx';
import { Preview } from './Preview.tsx';
import { ProjectActions } from './ProjectActions.tsx';
import { fold, number, projectLink, type Workspace } from './workspace.ts';
import './gallery.css';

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

/** Present a sortable gallery of locally stored projects.
 * @param props Current library.
 * @param props.app Workspace integrations and active thumbnail lighting mode.
 * @param props.items Entries in recent-first order.
 * @param props.initialFavorites Whether a saved favorites URL opens with the filter active.
 * @returns Project search, filters, sorting controls, cards and available actions in empty states.
 */
export function Gallery({
   app,
   items,
   initialFavorites,
}: {
   app: Workspace;
   items: Project[];
   initialFavorites: boolean;
}) {
   const [query, search] = useState('');
   const [favorites, filterFavorites] = useState(initialFavorites);
   const [order, sort] = useState('recent');
   const [stars, setStars] = useState(saved);
   const [list, layout] = useState(() => localStorage.getItem('layout') === 'list');
   const filtered = items.filter(
      (p) => (!favorites || stars.has(p.id)) && fold(p.name + ' ' + p.version).includes(fold(query))
   );
   if (order === 'name') filtered.sort((a, b) => a.name.localeCompare(b.name, 'es'));
   if (order === 'blocks') filtered.sort((a, b) => b.count - a.count);
   if (order === 'old') filtered.reverse();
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
   return (
      <main className="wrap gallery">
         <Banner app={app} />
         <div className="library-bar row" role="group" aria-label="Opciones de proyectos">
            <div className="library-search row">
               <SearchBox label="Buscar proyectos..." value={query} change={search} />
               <button
                  type="button"
                  className="library-projects"
                  aria-pressed={!favorites}
                  onClick={() => filterFavorites(false)}
               >
                  Mis proyectos
               </button>
            </div>
            <div className="library-options row">
               <button
                  type="button"
                  className="icon library-filter"
                  aria-label="Solo favoritos"
                  aria-pressed={favorites}
                  title="Solo favoritos"
                  onClick={() => filterFavorites(!favorites)}
               >
                  <Star size={18} fill={favorites ? 'currentColor' : 'none'} />
               </button>
               <Select
                  label="Ordenar por"
                  value={order}
                  change={sort}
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
                       : 'Tu biblioteca está vacía'}
               </h2>
               <p>
                  {query
                     ? 'Prueba otro nombre o versión.'
                     : favorites
                       ? 'Marca la estrella de un proyecto para añadirlo a favoritos.'
                       : manualProjectCreation.enabled
                         ? 'Crea un proyecto o importa una construcción de Litematica.'
                         : 'Importa una construcción de Litematica o un mapa de Blocksmith.'}
               </p>
               {query && (
                  <button className="btn" onClick={() => search('')}>
                     Limpiar búsqueda
                  </button>
               )}
            </div>
         ) : (
            <section aria-label="Construcciones" className={'cards ' + (list ? 'list' : '')}>
               {filtered.map((p) => {
                  const favorite = stars.has(p.id);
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
                              key={p.snapshot + ':' + app.display}
                              project={p}
                              display={app.display}
                           />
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
                              <h2 className="ellipsis">
                                 <a href={projectLink(p.id)}>{p.name}</a>
                              </h2>
                              <div className="stats">
                                 <span>
                                    <Boxes size={16} />
                                    {number(p.count)} bloques
                                 </span>
                                 <span>
                                    {available ? 'Java ' + p.version : 'Falta Java ' + p.version}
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
      </main>
   );
}
