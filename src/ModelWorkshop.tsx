import {
   ArrowLeft,
   Box,
   Check,
   Focus,
   Minus,
   Pause,
   Play,
   Plus,
   RotateCcw,
   RotateCw,
   X,
} from 'lucide-react';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

import {
   type Appearance,
   appearance,
   compatible,
   inScope,
   selectionFor,
   type Purpose,
   type StaticDesign,
   type WorkshopModel,
} from '../shared/model-family.ts';
import type { Structure } from '../shared/model-parts.ts';
import { availableSounds } from '../shared/sound-engine.ts';
import { editionNames } from '../shared/versions.ts';
import { modelStyles } from '../shared/voxels.ts';
import { ModelAnimations, type SceneRef } from './ModelAnimations.tsx';
import { ModelEffects } from './ModelEffects.tsx';
import { EventSound, ModelSounds, SoundMix } from './ModelSounds.tsx';
import { ModelStructure, ModelEvents } from './ModelStructure.tsx';
import { type DisplayPose, modelView } from './scene/modelView.ts';
import { workshopAudio } from './scene/workshopAudio.ts';
import './model-workshop.css';

const categories = {
   block: 'Bloque',
   item: 'Objeto',
   creature: 'Criatura',
   decoration: 'Decoración',
};

/** Show the published model concept and any specified compatibility target.
 * @param props Description of the published element.
 * @param props.purpose Public description, category and optional edition or version.
 * @returns Model details without planning notes.
 */
function PurposePanel({ purpose }: { purpose: Purpose }) {
   const { represents, use, category, target } = purpose;
   return (
      <section>
         <h2>Propósito</h2>
         {represents && <p>{represents}</p>}
         {use && <p>{use}</p>}
         {(category || target) && (
            <dl>
               {category && (
                  <div>
                     <dt>Categoría</dt>
                     <dd>{typeof category === 'string' ? categories[category] : category.other}</dd>
                  </div>
               )}
               {target && (
                  <div>
                     <dt>Destino</dt>
                     <dd>
                        {target.edition ? editionNames[target.edition] : 'Versión'}
                        {target.version && ' ' + target.version}
                     </dd>
                  </div>
               )}
            </dl>
         )}
         {typeof category === 'object' && <p>{category.reason}</p>}
      </section>
   );
}

/** Keep one viewport while comparing shapes, colors or conditions.
 * @param props Viewer content.
 * @param props.design Resolved final cells and colors.
 * @param props.structure Optional rig of the active shape.
 * @param props.display Temporary joint and focus options.
 * @param props.pick Called with the ID of a tapped part.
 * @param props.view Shared scene handle for transform-only playback.
 * @param props.label Accessible name of the current appearance.
 * @returns The orbit surface with manual controls and independent cinematic rotation.
 */
function ModelViewport({
   design,
   label,
   structure,
   display,
   pick,
   view,
}: {
   design: StaticDesign;
   label: string;
   structure?: Structure;
   display: DisplayPose;
   pick: (id: string) => void;
   view: SceneRef;
}) {
   const [failed, fail] = useState(false);
   const [rotating, setRotating] = useState(false);
   const orbitLabel = rotating ? 'Pausar giro cinemático' : 'Iniciar giro cinemático';
   const surface = useRef<HTMLDivElement>(null);
   useLayoutEffect(() => {
      if (!surface.current) return;
      try {
         const scene = modelView(surface.current, () => fail(true), pick, setRotating);
         view.current = scene;
         return () => {
            scene.dispose();
            view.current = null;
         };
      } catch {
         fail(true);
      }
   }, [pick, view]);
   useLayoutEffect(() => {
      try {
         view.current?.show(design, structure, display);
      } catch {
         fail(true);
      }
   }, [design, structure, display, view]);

   return (
      <section className="model-stage" aria-label="Visor 3D">
         <div
            className="model-orbit"
            ref={surface}
            tabIndex={0}
            role="group"
            aria-label={
               label + '. Arrastra o usa las flechas para girar. Inicio restablece la vista.'
            }
         />
         {failed ? (
            <p role="alert">No se pudo mostrar el modelo. Vuelve a abrir el taller.</p>
         ) : (
            <>
               <div className="model-camera" role="group" aria-label="Cámara">
                  <div className="segment">
                     <button
                        aria-label={orbitLabel}
                        title={orbitLabel}
                        aria-pressed={rotating}
                        onClick={() => view.current?.toggleOrbit()}
                     >
                        {rotating ? <Pause size={18} /> : <Play size={18} />}
                     </button>
                  </div>
                  <div className="segment" role="group" aria-label="Rotación manual">
                     <button
                        aria-label="Girar a la izquierda"
                        title="Girar a la izquierda"
                        onClick={() => view.current?.turn(Math.PI / 2)}
                     >
                        <RotateCcw size={18} />
                     </button>
                     <button
                        aria-label="Girar a la derecha"
                        title="Girar a la derecha"
                        onClick={() => view.current?.turn(-Math.PI / 2)}
                     >
                        <RotateCw size={18} />
                     </button>
                  </div>
                  <div className="segment" role="group" aria-label="Encuadre">
                     <button
                        aria-label="Alejar"
                        title="Alejar"
                        onClick={() => view.current?.zoom(0.8)}
                     >
                        <Minus size={18} />
                     </button>
                     <button
                        aria-label="Acercar"
                        title="Acercar"
                        onClick={() => view.current?.zoom(1.25)}
                     >
                        <Plus size={18} />
                     </button>
                     <button
                        aria-label="Restablecer vista"
                        title="Restablecer vista"
                        onClick={() => view.current?.reset()}
                     >
                        <Focus size={18} />
                     </button>
                  </div>
               </div>
               <span className="model-size row">
                  <Box size={16} />
                  {display.isolate
                     ? structure?.parts.find((p) => p.id === display.selected)?.name
                     : design.size.join(' × ') + ' px'}
               </span>
            </>
         )}
      </section>
   );
}

/** Explore the style and contents of one published family without changing its design.
 * @param props Workshop inputs.
 * @param props.model One published revision, remounted on replacement.
 * @returns A rotatable object with optional variants, states and purpose.
 */
export function ModelWorkshop({ model }: { model: WorkshopModel }) {
   const view = useRef<ReturnType<typeof modelView> | null>(null);
   const audio = useMemo(() => workshopAudio(model, () => view.current?.direction()), [model]);
   const [eventId, activate] = useState<string>();
   useLayoutEffect(() => {
      /** Suspend the workshop upon tab loss. No inputs.
       * @returns Nothing.
       */
      function hidden() {
         if (document.hidden) audio.pause();
      }
      document.addEventListener('visibilitychange', hidden);
      return () => {
         document.removeEventListener('visibilitychange', hidden);
         audio.dispose();
      };
   }, [audio]);
   const [initial, watch] = useState<string>();
   const [selection, select] = useState<Appearance>({ variantId: 'base' });
   const [tab, setTab] = useState('Modelo');
   const [display, change] = useState<DisplayPose>({ pose: [], isolate: false, markers: false });
   const pick = useCallback(
      (id: string) => {
         audio.stop();
         setTab('Estructura');
         change((before) => ({ ...before, selected: id, isolate: false }));
      },
      [audio]
   );
   const { design, variant, state, source, structure } = useMemo(
      () => appearance(model, selection),
      [model, selection]
   );
   const variantId = variant?.id ?? 'base';
   const stateSounds = availableSounds(model, selection).filter(
      ({ link }) => 'stateId' in link.trigger
   );
   /** Stop state audio before showing a new model selection.
    * @param next Variant or condition chosen in the model tab.
    * @returns Nothing.
    */
   function inspect(next: Appearance) {
      audio.stop();
      select(next);
   }
   const states = model.states.filter((s) => compatible(s, variantId));
   const events =
      model.events?.filter(
         (event) =>
            (!event.variantIds || event.variantIds.includes(variantId)) &&
            (!event.stateIds || states.some((s) => event.stateIds?.includes(s.id)))
      ) ?? [];
   const tabs = [
      'Modelo',
      ...(structure ? ['Estructura'] : []),
      ...(events.length ? ['Eventos'] : []),
      ...(model.animations?.length ? ['Animaciones'] : []),
      ...(model.sounds?.length ? ['Sonidos'] : []),
      ...(model.visuals?.effects?.length ? ['Efectos'] : []),
   ];
   const { purpose } = model;
   const concept =
      purpose && (purpose.represents || purpose.use || purpose.category || purpose.target);
   const details =
      concept ||
      model.variants.length > 0 ||
      states.length > 0 ||
      tabs.length > 1 ||
      model.pixelsPerBlock;
   const scale = model.pixelsPerBlock;
   const physical = scale
      ? design.size.map((v) => Number((v / scale).toFixed(4))).join(' × ')
      : undefined;
   const label = [model.name, variant?.name, state?.name].filter(Boolean).join(' · ');
   return (
      <main className="wrap workshop">
         <div className="row workshop-heading">
            <a
               className="icon"
               href="#modelos"
               aria-label="Volver a la galería de modelos"
               title="Volver a la galería de modelos"
            >
               <ArrowLeft size={22} />
            </a>
            <div className="grow">
               <h1>{model.name}</h1>
               <p className="muted">
                  {modelStyles[model.style ?? 'free']} ·{' '}
                  {model.stage === 'sketch' ? 'Boceto' : 'Modelo terminado'}
               </p>
            </div>
         </div>
         <div className="workbench">
            <ModelViewport
               view={view}
               design={design}
               label={label}
               structure={structure}
               display={display}
               pick={pick}
            />
            {details && (
               <aside className="model-inspector" aria-label="Detalles del elemento">
                  {tabs.length > 1 && (
                     <div
                        className="segment rig-tabs"
                        role="group"
                        aria-label="Vistas del elemento"
                     >
                        {tabs.map((t) => (
                           <button
                              key={t}
                              aria-pressed={tab === t}
                              onClick={() => {
                                 if (t === tab) return;
                                 audio.stop();
                                 activate(undefined);
                                 if (
                                    t === 'Sonidos' &&
                                    model.sounds?.length &&
                                    !model.sounds.some((c) => inScope(c, variantId, state?.id))
                                 )
                                    select(selectionFor(model, model.sounds[0], selection));
                                 if (
                                    t === 'Animaciones' &&
                                    model.animations?.length &&
                                    !model.animations.some((c) => inScope(c, variantId, state?.id))
                                 )
                                    select(selectionFor(model, model.animations[0], selection));
                                 if (
                                    t === 'Efectos' &&
                                    model.visuals?.effects?.length &&
                                    !model.visuals.effects.some((e) =>
                                       inScope(e, variantId, state?.id)
                                    )
                                 )
                                    select(
                                       selectionFor(model, model.visuals.effects[0], selection)
                                    );
                                 watch(undefined);
                                 setTab(t);
                                 change({ pose: [], isolate: false, markers: false });
                              }}
                           >
                              {t}
                           </button>
                        ))}
                     </div>
                  )}
                  {tab === 'Estructura' && structure && (
                     <ModelStructure structure={structure} display={display} change={change} />
                  )}
                  {tab === 'Eventos' && (
                     <ModelEvents
                        audio={audio}
                        model={model}
                        events={events}
                        inspect={(effect, choice) => {
                           audio.stop();
                           watch(effect);
                           select(choice);
                           setTab('Efectos');
                        }}
                        variantId={variantId}
                        stateId={state?.id}
                        watch={(id, stateId, trigger) => {
                           audio.stop();
                           activate(trigger);
                           watch(id);
                           select({ variantId, stateId });
                           setTab('Animaciones');
                        }}
                     />
                  )}
                  {tab === 'Efectos' && model.visuals?.effects?.length && (
                     <ModelEffects
                        model={model}
                        view={view}
                        selection={selection}
                        select={select}
                        initial={initial}
                     />
                  )}
                  {tab === 'Sonidos' && (
                     <ModelSounds
                        audio={audio}
                        model={model}
                        selection={selection}
                        select={select}
                     />
                  )}
                  {tab === 'Animaciones' && structure && (
                     <ModelAnimations
                        audio={audio}
                        eventId={eventId}
                        model={model}
                        selection={selection}
                        structure={structure}
                        view={view}
                        initial={initial}
                        select={select}
                     />
                  )}
                  {tab === 'Modelo' && (
                     <>
                        {model.variants.length > 0 && (
                           <section aria-label="Variantes">
                              <h2>Variantes</h2>
                              <div className="model-options">
                                 {[{ id: 'base', name: 'Modelo base' }, ...model.variants].map(
                                    (item) => (
                                       <button
                                          key={item.id}
                                          aria-pressed={item.id === variantId}
                                          onClick={() =>
                                             inspect({
                                                variantId: item.id,
                                                stateId:
                                                   state && compatible(state, item.id)
                                                      ? state.id
                                                      : undefined,
                                             })
                                          }
                                       >
                                          {item.id === variantId && (
                                             <Check size={16} aria-hidden="true" />
                                          )}
                                          {item.name}
                                       </button>
                                    )
                                 )}
                              </div>
                              {variant?.description && <p>{variant.description}</p>}
                           </section>
                        )}
                        {states.length > 0 && (
                           <section aria-label="Estados">
                              <h2>Estados</h2>
                              <div className="model-options">
                                 {states.map((item) => (
                                    <button
                                       key={item.id}
                                       aria-pressed={item.id === state?.id}
                                       onClick={() =>
                                          inspect(
                                             item.id === state?.id
                                                ? { variantId }
                                                : { variantId, stateId: item.id }
                                          )
                                       }
                                    >
                                       {item.name}
                                       {item.id === state?.id && <X size={16} aria-hidden="true" />}
                                    </button>
                                 ))}
                              </div>
                              {state?.description && <p aria-live="polite">{state.description}</p>}
                              {state && source !== variant && (
                                 <p>Forma visible · {source?.name ?? 'Modelo base'}</p>
                              )}
                              {state &&
                                 model.visuals?.links?.some(
                                    (l) =>
                                       'stateId' in l.trigger &&
                                       l.trigger.stateId === state.id &&
                                       inScope(l, variantId, state.id) &&
                                       model.visuals?.effects?.some(
                                          (e) =>
                                             e.id === l.effectId && inScope(e, variantId, state.id)
                                       )
                                 ) && (
                                    <div className="model-options">
                                       <button
                                          onClick={() => {
                                             audio.stop();
                                             watch('');
                                             setTab('Efectos');
                                          }}
                                       >
                                          Ver efectos del estado
                                       </button>
                                    </div>
                                 )}
                              {stateSounds.length > 0 && (
                                 <>
                                    <div className="model-options event-motions">
                                       <EventSound audio={audio} selection={selection} />
                                    </div>
                                    <SoundMix
                                       audio={audio}
                                       spatial={stateSounds.some(
                                          ({ link, sound }) => !!(link.origin ?? sound.origin)
                                       )}
                                    />
                                 </>
                              )}
                           </section>
                        )}
                        {concept && <PurposePanel purpose={purpose} />}
                        {(scale || tabs.length > 1) && (
                           <section>
                              <h2>Dimensiones</h2>
                              <p>{design.size.join(' × ')} px</p>
                              {scale && (
                                 <>
                                    <p>{physical} bloques</p>
                                    <p>Escala prevista · {scale} px por bloque</p>
                                 </>
                              )}
                           </section>
                        )}
                     </>
                  )}
               </aside>
            )}
         </div>
      </main>
   );
}
