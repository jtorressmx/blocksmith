import {
   ArrowDownWideNarrow,
   ArrowLeft,
   Copy,
   Folder,
   FolderOpen,
   FolderPlus,
   Pencil,
   Plus,
   Upload,
} from 'lucide-react';
import { useState } from 'react';

import type { LibraryProject } from '@shared/api.ts';
import type { ModelLibrary } from '@shared/model-libraries.ts';
import type { PlanCard } from '@shared/model-plan.ts';
import type { ProjectSpace } from '@shared/spaces.ts';
import { versionLabel } from '@shared/versions.ts';
import type { ModelSummary } from '@shared/voxels.ts';
import { message, updateModelCard } from '@/api/client.ts';
import { fold, number, type Workspace } from '@/app/workspace.ts';
import { releaseLabel } from '@/app/CreateSpaceDialog.tsx';
import { Header } from '@/app/Header.tsx';
import { SearchBox, Select } from '@/components/Controls.tsx';
import { ModelLibraryDialog } from '@/workshop/ModelLibraryDialog.tsx';
import { ModelImportDialog } from '@/workshop/ModelImportDialog.tsx';
import { matchingPlans, PlanShelf } from '@/workshop/ModelPlan.tsx';
import { ContentGrid } from './ContentGrid.tsx';
import { SpaceActions } from './SpaceActions.tsx';

/** Browse all the active project's builds and model families together.
 * @param props Project data and supported actions.
 * @param props.space Registered project owning the grid.
 * @param props.app Active settings, creation and refresh callbacks.
 * @param props.builds Construction summaries with live status.
 * @param props.plans Public preconstruction designs.
 * @param props.libraries Project model groups, including empty folders.
 * @param props.groupId Library selected in the address bar.
 * @param props.models Published families and temporary activity.
 * @returns Searchable and filterable inline previews with direct viewer links.
 */
export function ProjectGrid({
   space,
   plans,
   app,
   builds,
   models,
   libraries,
   groupId,
}: {
   libraries: ModelLibrary[];
   groupId?: string;
   app: Workspace;
   space: ProjectSpace;
   builds: LibraryProject[];
   plans: PlanCard[];
   models: ModelSummary[];
}) {
   const [query, search] = useState('');
   const group = libraries.find((item) => item.id === groupId);
   const [editor, edit] = useState<ModelLibrary | 'new'>();
   const [order, sort] = useState(groupId ? 'recent' : 'build');
   const [kind, filter] = useState('all');
   const [importing, show] = useState(false);
   const term = fold(query);
   const members = new Set(group?.modelIds);
   const grouped = new Set(libraries.flatMap((library) => library.modelIds));
   const folders =
      groupId || kind === 'build'
         ? []
         : libraries.filter((library) => fold(library.name).includes(term) || library.id === term);
   const visiblePlans = groupId || kind === 'build' ? [] : matchingPlans(plans, term);
   const total = builds.length + models.length;
   const entries = [
      ...builds.map((build) => ({ type: 'build' as const, item: build })),
      ...models.map((model) => ({ type: 'model' as const, item: model })),
   ].filter(
      ({ type, item }) =>
         (groupId
            ? type === 'model' && members.has(item.id)
            : (kind === 'all' || type === kind) &&
              (type === 'build' || term || !grouped.has(item.id))) &&
         (!term ||
            fold(item.name).includes(term) ||
            item.id === term ||
            ('version' in item && fold(versionLabel(item.version)).includes(term)))
   );
   if (order === 'model')
      entries.sort((a, b) => Number(a.type === 'build') - Number(b.type === 'build'));
   if (order === 'recent' || order === 'old')
      entries.sort((a, b) => (a.item.updated - b.item.updated) * (order === 'recent' ? -1 : 1));
   if (order === 'name' || order === 'reverse')
      entries.sort(
         (a, b) =>
            a.item.name.localeCompare(b.item.name, 'es', { numeric: true, sensitivity: 'base' }) *
            (order === 'name' ? 1 : -1)
      );
   return (
      <>
         <Header section="content" space={space} />
         <main className="wrap gallery workspace-card">
            <div className="workspace-heading row">
               <div className="grow">
                  <h1>{space.name}</h1>
                  <p className="muted">{releaseLabel(space.target)}</p>
               </div>
               <SpaceActions space={space} app={app} />
            </div>
            <div className="workspace-bar row">
               {groupId ? (
                  <div className="row library-path">
                     <a
                        className="icon"
                        href="#contenido"
                        aria-label="Volver al proyecto"
                        title="Volver al proyecto"
                     >
                        <ArrowLeft size={19} />
                     </a>
                     <h2>{group?.name ?? 'Librería no disponible'}</h2>
                     {group && (
                        <button
                           className="icon"
                           title="Copiar ID de la librería"
                           aria-label="Copiar ID de la librería"
                           onClick={() => void app.copyId(group.id)}
                        >
                           <Copy size={16} />
                        </button>
                     )}
                  </div>
               ) : (
                  <div role="group" className="workspace-filters row" aria-label="Tipo de elemento">
                     {(
                        [
                           ['all', 'Todos', total],
                           ['build', 'Construcciones', builds.length],
                           ['model', 'Modelos 3D', models.length],
                        ] as const
                     ).map(([value, label, count]) => (
                        <button
                           key={value}
                           aria-pressed={kind === value}
                           onClick={() => filter(value)}
                        >
                           {label}
                           <span>{number(count)}</span>
                        </button>
                     ))}
                  </div>
               )}
               <div className="row workspace-add">
                  {!groupId &&
                     (app.config.versions.length > 0 ? (
                        <button className="btn" onClick={() => app.show({ kind: 'create' })}>
                           <Plus size={16} />
                           Nueva construcción
                        </button>
                     ) : (
                        <a href="#ajustes" className="library-filter">
                           Configurar Java
                        </a>
                     ))}
                  {group ? (
                     <button className="btn" onClick={() => edit(group)}>
                        <Pencil size={16} />
                        Editar librería
                     </button>
                  ) : (
                     !groupId && (
                        <button className="btn" onClick={() => edit('new')}>
                           <FolderPlus size={16} />
                           Nueva librería
                        </button>
                     )
                  )}
                  {(!groupId || group) && (
                     <button className="btn" onClick={() => show(true)}>
                        <Upload size={16} />
                        Importar modelo
                     </button>
                  )}
               </div>
            </div>
            <div className="row workspace-sort">
               <SearchBox
                  value={query}
                  change={search}
                  label={groupId ? 'Buscar en esta librería' : 'Buscar en este proyecto'}
               />
               <Select
                  label="Ordenar elementos"
                  value={order}
                  change={sort}
                  icon={<ArrowDownWideNarrow size={17} />}
               >
                  {!groupId && (
                     <>
                        <option value="build">Construcciones primero</option>
                        <option value="model">Modelos primero</option>
                     </>
                  )}
                  <option value="recent">Más recientes</option>
                  <option value="old">Más antiguos</option>
                  <option value="name">Nombre A–Z</option>
                  <option value="reverse">Nombre Z–A</option>
               </Select>
            </div>
            {folders.length > 0 && (
               <section className="project-libraries">
                  <h2>Librerías</h2>
                  <div className="folder-list">
                     {folders.map((library) => (
                        <a
                           key={library.id}
                           href={'#contenido/' + library.id}
                           className="row"
                           title={library.name}
                        >
                           <Folder size={26} aria-hidden="true" />
                           <span className="grow">
                              <strong className="ellipsis">{library.name}</strong>
                              <small>
                                 {number(library.modelIds.length)}{' '}
                                 {library.modelIds.length === 1 ? 'modelo' : 'modelos'}
                              </small>
                           </span>
                        </a>
                     ))}
                  </div>
               </section>
            )}
            <PlanShelf plans={visiblePlans} />
            {!!folders.length && !!entries.length && (
               <h2 className="loose-heading">
                  {term
                     ? 'Resultados'
                     : entries.every((entry) => entry.type === 'model')
                       ? 'Modelos sin librería'
                       : entries.every((entry) => entry.type === 'build')
                         ? 'Construcciones'
                         : 'Construcciones y modelos sin librería'}
               </h2>
            )}
            {entries.length ? (
               <ContentGrid
                  entries={entries}
                  groupId={group?.id}
                  app={app}
                  libraries={libraries}
                  label={group?.name ?? 'Elementos del proyecto'}
               />
            ) : visiblePlans.length || folders.length || (groupId && !group) ? null : group &&
              !term ? (
               <div className="workspace-empty">
                  <FolderOpen size={30} />
                  <h3>Esta librería está vacía</h3>
                  <button className="btn" onClick={() => edit(group)}>
                     Añadir modelos
                  </button>
               </div>
            ) : (
               <div className="workspace-empty">
                  <FolderOpen size={30} />
                  <h3>
                     {term
                        ? 'Sin resultados'
                        : !total
                          ? 'Tu proyecto está vacío'
                          : kind === 'model'
                            ? 'Aún no hay modelos'
                            : 'Aún no hay construcciones'}
                  </h3>
                  {term ? (
                     <button
                        className="btn"
                        onClick={() => {
                           search('');
                           filter('all');
                        }}
                     >
                        Ver todo
                     </button>
                  ) : !total ? (
                     <p>
                        {!app.config.versions.length
                           ? 'Configura Java o importa un modelo para empezar.'
                           : 'Crea una construcción o importa un modelo para empezar.'}
                     </p>
                  ) : (
                     <button className="btn" onClick={() => filter('all')}>
                        Ver todo
                     </button>
                  )}
               </div>
            )}
         </main>
         {editor && (
            <ModelLibraryDialog
               library={editor === 'new' ? undefined : editor}
               items={models.filter(
                  (model) => !model.temporary && (editor !== 'new' || !grouped.has(model.id))
               )}
               close={() => edit(undefined)}
               saved={(id) => {
                  edit(undefined);
                  search('');
                  const path = id ? '#contenido/' + id : '#contenido';
                  if (path !== location.hash) location.hash = path;
                  else void app.refresh().catch((error) => app.notify(message(error)));
               }}
            />
         )}
         {importing && (
            <ModelImportDialog
               close={() => show(false)}
               saved={async (model) => {
                  show(false);
                  filter('all');
                  search('');
                  try {
                     if (group)
                        await updateModelCard({
                           action: 'move',
                           id: model.id,
                           revision: model.revision,
                           from: [],
                           to: group.id,
                        });
                     app.notify('Modelo importado.');
                  } catch (error) {
                     app.notify('El modelo se importó sin librería. ' + message(error));
                  }
                  await app.refresh().catch((e) => app.notify(message(e)));
               }}
            />
         )}
      </>
   );
}
