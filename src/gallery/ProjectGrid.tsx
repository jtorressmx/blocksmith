import { ArrowDownWideNarrow, Box, Boxes, Copy, FolderOpen, Plus, Upload } from 'lucide-react';
import { useState } from 'react';

import type { LibraryProject } from '@shared/api.ts';
import type { PlanCard } from '@shared/model-plan.ts';
import { terrainChunks } from '@shared/overworld.ts';
import { versionLabel } from '@shared/versions.ts';
import type { ModelSummary } from '@shared/voxels.ts';
import { message } from '@/api/client.ts';
import { fold, number, projectLink, type Workspace } from '@/app/workspace.ts';
import { releaseLabel } from '@/app/CreateSpaceDialog.tsx';
import { Header } from '@/app/Header.tsx';
import { SearchBox, Select } from '@/components/Controls.tsx';
import { ModelIcon } from '@/workshop/ModelCard.tsx';
import { ModelImportDialog } from '@/workshop/ModelImportDialog.tsx';
import { matchingPlans, PlanShelf } from '@/workshop/ModelPlan.tsx';
import { Preview } from './Preview.tsx';

/** Describe the main contents of a workshop family, including active previews.
 * @param item Published model or provisional activity.
 * @returns Compact status or available media counts.
 */
function modelDetail(item: ModelSummary) {
   if (item.temporary) return 'En creación';
   if (item.activity) return 'En edición';
   const media = [
      [item.animationCount, 'animación', 'animaciones'],
      [item.soundCount, 'sonido', 'sonidos'],
      [item.effectCount, 'efecto', 'efectos'],
   ] as const;
   return (
      media
         .flatMap(([count, one, many]) =>
            count ? [number(count) + ' ' + (count === 1 ? one : many)] : []
         )
         .join(' · ') || (item.stage === 'sketch' ? 'Boceto' : 'Terminado')
   );
}

/** Browse all the active project's builds and model families together.
 * @param props Project data and supported actions.
 * @param props.app Active settings, creation and refresh callbacks.
 * @param props.builds Construction summaries with live status.
 * @param props.plans Public preconstruction designs.
 * @param props.models Published families and temporary activity.
 * @returns Searchable and filterable inline previews with direct viewer links.
 */
export function ProjectGrid({
   plans,
   app,
   builds,
   models,
}: {
   app: Workspace;
   builds: LibraryProject[];
   plans: PlanCard[];
   models: ModelSummary[];
}) {
   const [query, search] = useState('');
   const [order, sort] = useState('build');
   const space = app.config.space;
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
                  <h1>{space?.name ?? 'Biblioteca anterior'}</h1>
                  <p className="muted">{space ? releaseLabel(space.target) : 'Varias versiones'}</p>
               </div>
               <button
                  className="icon"
                  aria-label="Copiar ID del proyecto"
                  title="Copiar ID del proyecto"
                  onClick={() => void app.copyId(space?.id ?? 'legacy')}
               >
                  <Copy size={18} />
               </button>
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
                        {app.config.space ? 'Nueva construcción' : 'Nuevo mundo'}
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
               <ul className="workspace-grid" aria-label="Elementos del proyecto">
                  {entries.map((entry) => {
                     const build = entry.type === 'build' ? entry.item : undefined;
                     const item = entry.item;
                     const chunks = terrainChunks(build?.world);
                     const detail =
                        entry.type === 'model'
                           ? modelDetail(entry.item)
                           : !entry.item.count && chunks
                             ? number(chunks) + (chunks === 1 ? ' chunk' : ' chunks')
                             : number(entry.item.count) +
                               (entry.item.count === 1 ? ' bloque' : ' bloques');
                     const href =
                        entry.type === 'build'
                           ? projectLink(entry.item.id)
                           : entry.item.temporary
                             ? undefined
                             : '#modelos/' + entry.item.id;
                     const Element = href ? 'a' : 'div';
                     return (
                        <li className="card" key={entry.type + item.id}>
                           <Element href={href} className="workspace-tile" title={item.name}>
                              <div className="cover">
                                 {entry.type === 'build' ? (
                                    <Preview
                                       key={
                                          entry.item.snapshot + ':' + chunks + ':' + app.renderMode
                                       }
                                       project={entry.item}
                                       display={app.renderMode}
                                    />
                                 ) : (
                                    <div className="preview workspace-model">
                                       <ModelIcon key={entry.item.revision} item={entry.item} />
                                    </div>
                                 )}
                              </div>
                              <div className="tile-caption">
                                 <h3>{item.name}</h3>
                                 <p>
                                    {build ? <Boxes size={16} /> : <Box size={16} />}
                                    {build ? (build.world ? 'Mundo' : 'Construcción') : 'Modelo 3D'}
                                    <span aria-hidden="true">·</span>
                                    {detail}
                                    {build && !app.config.space && (
                                       <span>{versionLabel(build.version)}</span>
                                    )}
                                 </p>
                              </div>
                           </Element>
                        </li>
                     );
                  })}
               </ul>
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
                           : app.config.space
                             ? 'Crea una construcción o importa un modelo para empezar.'
                             : 'Crea un mundo o importa un modelo para empezar.'}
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
