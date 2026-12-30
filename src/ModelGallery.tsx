import { ArrowRight, Box, LoaderCircle, PlugZap, SearchX } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { WorkshopModel } from '../shared/model-family.ts';
import { modelStyles, type ModelSummary } from '../shared/voxels.ts';
import { message, readModel } from './client.ts';
import { SearchBox, Select } from './Controls.tsx';
import { Header } from './Header.tsx';
import { fold, settingsLink } from './workspace.ts';
import './model-gallery.css';

/** Display a revision-specific cover with a recovery state for missing thumbnails.
 * @param props Gallery card inputs.
 * @param props.item Summary of a single publication.
 * @returns A gallery link with style, dimensions, design stage and available media.
 */
function ModelCard({ item }: { item: ModelSummary }) {
   const [failed, fail] = useState(false);
   const query = new URLSearchParams({ id: item.id, revision: String(item.revision) });
   const media = [
      modelStyles[item.style ?? 'free'],
      item.animationCount &&
         (item.animationCount === 1 ? '1 animación' : item.animationCount + ' animaciones'),
      item.soundCount && (item.soundCount === 1 ? '1 sonido' : item.soundCount + ' sonidos'),
      item.effectCount && (item.effectCount === 1 ? '1 efecto' : item.effectCount + ' efectos'),
   ].filter(Boolean);
   return (
      <a className="card model-card" href={'#modelos/' + item.id}>
         <div className="cover">
            <div className="preview">
               {failed ? (
                  <Box size={36} />
               ) : (
                  <img
                     loading="lazy"
                     alt=""
                     src={'/api/voxel-cover?' + query}
                     onError={() => fail(true)}
                  />
               )}
            </div>
         </div>
         <div className="summary">
            <h2>{item.name}</h2>
            <div className="stats">
               <span>
                  <Box size={16} />
                  {item.size.join(' × ')} px
               </span>
               <span>{item.stage === 'sketch' ? 'Boceto' : 'Modelo terminado'}</span>
            </div>
            <p className="model-media">{media.join(' · ')}</p>
         </div>
      </a>
   );
}

/** Surface recent workshop publications on the main projects panel.
 * @param props Gallery data.
 * @param props.items Public models sorted by recency.
 * @returns Up to three cards and a shortcut to the complete gallery.
 */
export function RecentModels({ items }: { items: ModelSummary[] }) {
   return (
      <section className="recent-models" aria-label="Modelos recientes">
         <div className="row">
            <h2 className="grow">Mis modelos 3D</h2>
            <a href="#modelos" className="library-filter">
               Ver todos <ArrowRight size={16} />
            </a>
         </div>
         <div className="cards">
            {items.slice(0, 3).map((item) => (
               <ModelCard key={item.id + item.revision} item={item} />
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
 * @returns A workshop, a loading state or a recoverable error.
 */
function OpenModel({ id }: { id: string }) {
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
   if (workshop) return <workshop.View model={workshop.model} />;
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

/** Browse by style and stage or follow a deep link into the workshop.
 * @param props Current library and route.
 * @param props.items Published model summaries in most-recent-first order.
 * @param props.id Model selected in the URL, omitted for the full gallery.
 * @returns Workshop navigation and the read-only gallery or one published family.
 */
export function ModelGallery({ items, id }: { items: ModelSummary[]; id?: string }) {
   const [query, search] = useState('');
   const [stage, filter] = useState('all');
   const [style, setStyle] = useState('all');
   const term = fold(query);
   const matches = items.filter(
      (item) =>
         (style === 'all' || (item.style ?? 'free') === style) &&
         (stage === 'all' || item.stage === stage) &&
         fold(item.name).includes(term)
   );
   const current = items.find((item) => item.id === id);
   return (
      <>
         <Header section="models" />
         {id ? (
            <OpenModel key={id + ':' + current?.revision} id={id} />
         ) : (
            <main className="wrap gallery model-gallery">
               <h1>Galería de modelos</h1>
               {!items.length ? (
                  <div className="center">
                     <Box size={38} />
                     <h2>Aún no hay modelos</h2>
                     <p>
                        Pide a tu asistente un bloque o una criatura de estilo Minecraft, o un
                        modelo 3D de estilo libre.
                     </p>
                     <a className="btn primary" href={settingsLink(undefined, 'ia')}>
                        <PlugZap size={18} />
                        Conectar asistente
                     </a>
                  </div>
               ) : (
                  <>
                     <div className="row library-bar">
                        <SearchBox value={query} label="Buscar modelos..." change={search} />
                        <div className="row library-options">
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
                     {matches.length ? (
                        <section className="cards" aria-label="Modelos 3D">
                           {matches.map((item) => (
                              <ModelCard key={item.id + item.revision} item={item} />
                           ))}
                        </section>
                     ) : (
                        <div className="center">
                           <SearchX size={36} />
                           <h2>Sin resultados</h2>
                           <button
                              className="btn"
                              onClick={() => {
                                 search('');
                                 filter('all');
                                 setStyle('all');
                              }}
                           >
                              Limpiar filtros
                           </button>
                        </div>
                     )}
                  </>
               )}
            </main>
         )}
      </>
   );
}
