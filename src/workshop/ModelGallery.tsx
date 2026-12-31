import {
   ArrowRight,
   Box,
   Copy,
   Folder,
   FolderPlus,
   LoaderCircle,
   Pencil,
   PlugZap,
   SearchX,
   Upload,
} from 'lucide-react';
import { useEffect, useState } from 'react';

import type { WorkshopModel } from '@shared/model-family.ts';
import type { ModelLibrary } from '@shared/model-libraries.ts';
import { modelStyles, type ModelSummary } from '@shared/voxels.ts';
import { message, readModel } from '@/api/client.ts';
import { SearchBox, Select } from '@/components/Controls.tsx';
import { Header } from '@/app/Header.tsx';
import { ModelCard } from './ModelCard.tsx';
import { ModelImportDialog } from './ModelImportDialog.tsx';
import { ModelLibraryDialog } from './ModelLibraryDialog.tsx';
import { fold, settingsLink, type Workspace } from '@/app/workspace.ts';
import './model-gallery.css';

/** Surface recent workshop publications on the main projects panel.
 * @param props Gallery data.
 * @param props.items Recent activity followed by published models.
 * @param props.libraries Groups across the model gallery.
 * @param props.app Workspace actions for the cards.
 * @returns Up to six cards and a shortcut to the complete gallery.
 */
export function RecentModels({
   items,
   libraries,
   app,
}: {
   items: ModelSummary[];
   libraries: ModelLibrary[];
   app: Workspace;
}) {
   return (
      <section className="recent-models" aria-label="Modelos recientes">
         <div className="row">
            <h2 className="grow">Mis modelos 3D</h2>
            <a href="#modelos" className="library-filter">
               Ver todos <ArrowRight size={16} />
            </a>
         </div>
         <div className="cards model-grid">
            {items.slice(0, 6).map((item) => (
               <ModelCard
                  key={item.id + item.revision}
                  item={item}
                  libraries={libraries}
                  app={app}
               />
            ))}
         </div>
      </section>
   );
}

/** Load Three.js and the workshop only for an open model. No inputs.
 * @returns The family viewer or a localized loading failure.
 */
async function loadWorkshop() {
   try {
      return (await import('./ModelWorkshop.tsx')).ModelWorkshop;
   } catch {
      throw new Error('No se pudo cargar el visor del taller.');
   }
}

/** Load the selected public revision and its viewer, canceling obsolete reads on navigation.
 * @param props Current model selection.
 * @param props.id Stable identifier from the gallery.
 * @param props.app Shared clipboard and export feedback.
 * @returns A workshop, a loading state or a recoverable error.
 */
function OpenModel({ id, app }: { id: string; app: Pick<Workspace, 'copyId' | 'notify'> }) {
   const [workshop, show] = useState<{
      model: WorkshopModel;
      View: Awaited<ReturnType<typeof loadWorkshop>>;
   }>();
   const [error, fail] = useState('');
   const [attempt, retry] = useState(0);
   useEffect(() => {
      const controller = new AbortController();
      const { signal } = controller;
      void Promise.all([readModel(id, signal), loadWorkshop()])
         .then(([model, View]) => {
            if (!signal.aborted) show({ model, View });
         })
         .catch((error) => {
            if (!signal.aborted) fail(message(error));
         });
      return () => controller.abort();
   }, [id, attempt]);
   if (workshop) return <workshop.View model={workshop.model} app={app} />;
   return (
      <main className="center">
         {error ? (
            <>
               <p role="alert">{error}</p>
               <button
                  className="btn"
                  onClick={() => {
                     fail('');
                     retry(attempt + 1);
                  }}
               >
                  Reintentar
               </button>
               <a className="library-filter" href="#modelos">
                  Volver a modelos
               </a>
            </>
         ) : (
            <LoaderCircle className="spin" aria-label="Cargando modelo" />
         )}
      </main>
   );
}

/** Browse grouped models by name, ID, style and stage or open a published family.
 * @param props Current library and route.
 * @param props.items Activity cards and published model summaries in gallery order.
 * @param props.libraries Saved groups of publications.
 * @param props.app Shared clipboard, refresh and notification actions.
 * @param props.id Model selected in the URL, omitted for the full gallery.
 * @returns The gallery with navigation and group management, or the standalone model viewer.
 */
export function ModelGallery({
   items,
   libraries,
   app,
   id,
}: {
   items: ModelSummary[];
   libraries: ModelLibrary[];
   app: Workspace;
   id?: string;
}) {
   const [query, search] = useState('');
   const [stage, filter] = useState('all');
   const [style, setStyle] = useState('all');
   const [groupId, select] = useState('');
   const [editor, edit] = useState<ModelLibrary | 'new'>();
   const [importing, setImporting] = useState(false);
   const assigned =
      editor === 'new' ? new Set(libraries.flatMap((entry) => entry.modelIds)) : undefined;
   const group = libraries.find((entry) => entry.id === groupId);
   const members = group && new Set(group.modelIds);
   const term = fold(query);
   const matches = items.filter(
      (item) =>
         (!members || members.has(item.id)) &&
         (style === 'all' || (item.style ?? 'free') === style) &&
         (stage === 'all' || item.stage === stage) &&
         (fold(item.name).includes(term) || item.id === term)
   );
   const current = items.find((item) => item.id === id);

   /** Reset the search and both metadata filters without leaving the active library. No inputs.
    * @returns Nothing.
    */
   function clearFilters() {
      search('');
      filter('all');
      setStyle('all');
   }

   return (
      <>
         {!id && <Header space={app.config.space} section="models" />}
         {id ? (
            <OpenModel key={id + ':' + current?.revision} id={id} app={app} />
         ) : (
            <main className="wrap gallery model-gallery">
               <div className="row model-heading">
                  <h1>Galería de modelos</h1>
                  <div className="row model-heading-actions">
                     <button className="btn" onClick={() => setImporting(true)}>
                        <Upload size={18} /> Importar proyecto
                     </button>
                     <button className="btn primary" onClick={() => edit('new')}>
                        <FolderPlus size={18} /> Nueva librería
                     </button>
                  </div>
               </div>
               <div className="row library-bar">
                  <SearchBox value={query} label="Buscar por nombre o ID" change={search} />
                  <div className="row library-options">
                     <div className="row group-filter">
                        <Select
                           label="Librería"
                           icon={<Folder size={17} />}
                           value={group?.id ?? ''}
                           change={select}
                        >
                           <option value="">Todos los modelos</option>
                           {libraries.map((entry) => (
                              <option key={entry.id} value={entry.id}>
                                 {entry.name} ({entry.modelIds.length})
                              </option>
                           ))}
                        </Select>
                        {group && (
                           <>
                              <button
                                 className="icon"
                                 title={'Copiar ID de la librería · ' + group.id}
                                 aria-label="Copiar ID de la librería"
                                 onClick={() => void app.copyId(group.id)}
                              >
                                 <Copy size={17} />
                              </button>
                              <button
                                 className="icon"
                                 title="Editar librería"
                                 aria-label="Editar librería"
                                 onClick={() => edit(group)}
                              >
                                 <Pencil size={17} />
                              </button>
                           </>
                        )}
                     </div>
                     <Select label="Estilo del modelo" value={style} change={setStyle}>
                        <option value="all">Ambos estilos</option>
                        {Object.entries(modelStyles).map(([key, name]) => (
                           <option key={key} value={key}>
                              {name}
                           </option>
                        ))}
                     </Select>
                     <Select label="Fase del diseño" value={stage} change={filter}>
                        <option value="all">Todas las fases</option>
                        <option value="sketch">Bocetos</option>
                        <option value="final">Terminados</option>
                     </Select>
                  </div>
               </div>
               {!items.length ? (
                  <div className="center">
                     <Box size={38} />
                     <h2>Aún no hay modelos</h2>
                     <p>
                        Pide a tu asistente un bloque o una criatura de estilo Minecraft, o un
                        modelo 3D de estilo libre.
                     </p>
                     <a className="btn primary" href={settingsLink(undefined, 'ia')}>
                        <PlugZap size={18} /> Conectar asistente
                     </a>
                  </div>
               ) : group && !group.modelIds.length ? (
                  <div className="center">
                     <Folder size={36} />
                     <h2>Esta librería está vacía</h2>
                     <button className="btn" onClick={() => edit(group)}>
                        Añadir modelos
                     </button>
                  </div>
               ) : matches.length ? (
                  <section className="cards model-grid" aria-label="Modelos 3D">
                     {matches.map((item) => (
                        <ModelCard
                           key={item.id + item.revision}
                           item={item}
                           libraries={libraries}
                           app={app}
                        />
                     ))}
                  </section>
               ) : (
                  <div className="center">
                     <SearchX size={36} />
                     <h2>Sin resultados</h2>
                     <button className="btn" onClick={clearFilters}>
                        Limpiar filtros
                     </button>
                  </div>
               )}
               {editor && (
                  <ModelLibraryDialog
                     library={editor === 'new' ? undefined : editor}
                     items={items.filter((item) => !item.temporary && !assigned?.has(item.id))}
                     close={() => edit(undefined)}
                     saved={(id) => {
                        edit(undefined);
                        clearFilters();
                        select(id ?? '');
                        void app.refresh().catch((error) => app.notify(message(error)));
                     }}
                  />
               )}
               {importing && (
                  <ModelImportDialog
                     close={() => setImporting(false)}
                     saved={(model) => {
                        setImporting(false);
                        app.notify('Proyecto de taller importado.');
                        location.hash = '#modelos/' + model.id;
                     }}
                  />
               )}
            </main>
         )}
      </>
   );
}
