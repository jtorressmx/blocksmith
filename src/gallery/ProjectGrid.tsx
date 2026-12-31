import { ArrowDownWideNarrow, FolderOpen, Plus, Upload } from 'lucide-react';
import { useState } from 'react';

import type { LibraryProject } from '@shared/api.ts';
import type { PlanCard } from '@shared/model-plan.ts';
import type { ProjectSpace } from '@shared/spaces.ts';
import { versionLabel } from '@shared/versions.ts';
import type { ModelSummary } from '@shared/voxels.ts';
import { message } from '@/api/client.ts';
import { fold, number, type Workspace } from '@/app/workspace.ts';
import { releaseLabel } from '@/app/CreateSpaceDialog.tsx';
import { Header } from '@/app/Header.tsx';
import { SearchBox, Select } from '@/components/Controls.tsx';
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
 * @param props.models Published families and temporary activity.
 * @returns Searchable and filterable inline previews with direct viewer links.
 */
export function ProjectGrid({
   space,
   plans,
   app,
   builds,
   models,
}: {
   app: Workspace;
   space: ProjectSpace;
   builds: LibraryProject[];
   plans: PlanCard[];
   models: ModelSummary[];
}) {
   const [query, search] = useState('');
   const [order, sort] = useState('build');
   const [kind, filter] = useState('all');
   const [importing, show] = useState(false);
   const term = fold(query);
   const visiblePlans = kind === 'build' ? [] : matchingPlans(plans, term);
   const total = builds.length + models.length;
   const entries = [
      ...builds.map((build) => ({ type: 'build' as const, item: build })),
      ...models.map((model) => ({ type: 'model' as const, item: model })),
   ].filter(
      ({ type, item }) =>
         (kind === 'all' || type === kind) &&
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
               <div className="row workspace-add">
                  {app.config.versions.length > 0 ? (
                     <button className="btn" onClick={() => app.show({ kind: 'create' })}>
                        <Plus size={16} />
                        Nueva construcción
                     </button>
                  ) : (
                     <a href="#ajustes" className="library-filter">
                        Configurar Java
                     </a>
                  )}
                  <button className="btn" onClick={() => show(true)}>
                     <Upload size={16} />
                     Importar modelo
                  </button>
               </div>
            </div>
            <div className="row workspace-sort">
               <SearchBox value={query} change={search} label="Buscar en este proyecto" />
               <Select
                  label="Ordenar elementos"
                  value={order}
                  change={sort}
                  icon={<ArrowDownWideNarrow size={17} />}
               >
                  <option value="build">Construcciones primero</option>
                  <option value="model">Modelos primero</option>
                  <option value="recent">Más recientes</option>
                  <option value="old">Más antiguos</option>
                  <option value="name">Nombre A–Z</option>
                  <option value="reverse">Nombre Z–A</option>
               </Select>
            </div>
            <PlanShelf plans={visiblePlans} />
            {entries.length ? (
               <ContentGrid entries={entries} app={app} label="Elementos del proyecto" />
            ) : visiblePlans.length ? null : (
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
         {importing && (
            <ModelImportDialog
               close={() => show(false)}
               saved={() => {
                  show(false);
                  filter('all');
                  search('');
                  void app.refresh().catch((e) => app.notify(message(e)));
                  app.notify('Modelo importado.');
               }}
            />
         )}
      </>
   );
}
