import {
   ArrowLeft,
   Blocks,
   Box,
   Check,
   CircleCheck,
   ClipboardList,
   Copy,
   Download,
   Film,
   Footprints,
   Focus,
   GitFork,
   Info,
   Minus,
   Pause,
   Pencil,
   Play,
   Plus,
   RotateCcw,
   RotateCw,
   Sparkles,
   Volume2,
   X,
   Zap,
} from 'lucide-react';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import type { runEvent } from '@shared/behavior.ts';
import { blockProblem, columnProblem, usesColumn } from '@shared/block-mod.ts';
import type { Cuboid } from '@shared/cuboids.ts';
import { entityProblem, entitySpec } from '@shared/mod-rules.ts';
import {
   type Appearance,
   appearance,
   compatible,
   inScope,
   selectionFor,
   type Purpose,
   type StaticDesign,
   type WorkshopModel,
} from '@shared/model-family.ts';
import type { Structure } from '@shared/model-parts.ts';
import { availableSounds } from '@shared/sound-engine.ts';
import { modelStyles } from '@shared/voxels.ts';
import { downloadModelProject, message } from '@/api/client.ts';
import { Select } from '@/components/Controls.tsx';
import { BehaviorPanel, behaviorDesign } from './BehaviorPanel.tsx';
import { ModelAnimations, type SceneRef } from './ModelAnimations.tsx';
import { ModelEffects } from './ModelEffects.tsx';
import { ModelMod, useModExport } from './ModelMod.tsx';
import { ModelSheet } from './ModelPlan.tsx';
import { ModelResources } from './ModelResources.tsx';
import { ModelSequence } from './ModelSequence.tsx';
import { EventSound, ModelSounds, SoundMix } from './ModelSounds.tsx';
import { ModelStructure, ModelEvents } from './ModelStructure.tsx';
import { type DisplayPose, modelView } from '@/scene/workshop/modelView.ts';
import { workshopAudio } from '@/scene/workshop/workshopAudio.ts';
import { viewerParent, type Workspace } from '@/app/workspace.ts';
import './model-workshop.css';

const categories = {
   block: 'Bloque',
   item: 'Objeto',
   creature: 'Criatura',
   decoration: 'Decoración',
};

/** Repeat the selected unit cube across the game's test floor without changing the publication.
 * @param design Validated single-cube appearance with independent surface artwork.
 * @returns A solid preview grid for the existing orbit renderer.
 */
function testFloor(design: StaticDesign): StaticDesign {
   const cube = design.cuboids?.[0];
   if (!cube) return design;
   const [width, height, depth] = cube.size;
   const cuboids: Cuboid[] = [];
   for (let z = 0; z < 11; z++)
      for (let x = 0; x < 5; x++) cuboids.push({ ...cube, at: [x * width, 0, z * depth] });
   return {
      size: [width * 5, height, depth * 11],
      palette: design.palette,
      cells: design.cells.repeat(cuboids.length),
      cuboids,
   };
}

/** Show the model category and any explanation for a custom category.
 * @param props Published classification.
 * @param props.category Standard or custom category.
 * @returns Classification for the information view.
 */
function ModelMetadata({ category }: { category: NonNullable<Purpose['category']> }) {
   return (
      <section>
         <dl>
            <div>
               <dt>Categoría</dt>
               <dd>{typeof category === 'string' ? categories[category] : category.other}</dd>
            </div>
         </dl>
         {typeof category === 'object' && <p>{category.reason}</p>}
      </section>
   );
}

/** Compare the resolved dimensions in design pixels and estimated world units.
 * @param props Geometry and scale of the visible appearance.
 * @param props.size Width, height and depth in pixels.
 * @param props.scale Pixels per block when a physical scale has been specified.
 * @returns A dimension table with an optional scale note.
 */
function Dimensions({ size, scale }: { size: StaticDesign['size']; scale?: number }) {
   return (
      <section className="model-dimensions">
         <h2>Dimensiones</h2>
         <table aria-label="Dimensiones del modelo">
            <thead>
               <tr>
                  <th scope="col">Eje</th>
                  <th scope="col">Píxeles</th>
                  {scale && <th scope="col">Bloques</th>}
               </tr>
            </thead>
            <tbody>
               {['Ancho', 'Alto', 'Fondo'].map((axis, index) => (
                  <tr key={axis}>
                     <th scope="row">{axis}</th>
                     <td>{size[index]}</td>
                     {scale && <td>{Number((size[index] / scale).toFixed(4))}</td>}
                  </tr>
               ))}
            </tbody>
         </table>
         {scale && (
            <dl>
               <div>
                  <dt>Escala prevista</dt>
                  <dd>{scale} px por bloque</dd>
               </div>
            </dl>
         )}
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
 * @param props.caption Active appearance or size when viewing a standalone model.
 * @param props.sequence Toggle the sequence when the family has animations.
 * @param props.running Whether the sequence is playing.
 * @returns The orbit surface with manual controls and independent cinematic rotation.
 */
function ModelViewport({
   design,
   label,
   caption,
   sequence,
   running,
   structure,
   display,
   pick,
   view,
}: {
   design: StaticDesign;
   label: string;
   caption: string;
   sequence?: () => void;
   running: boolean;
   structure?: Structure;
   display: DisplayPose;
   pick: (id: string) => void;
   view: SceneRef;
}) {
   const [failed, fail] = useState(false);
   const [rotating, setRotating] = useState(false);
   const orbitLabel = rotating ? 'Pausar giro cinemático' : 'Iniciar giro cinemático';
   const sequenceLabel = running ? 'Pausar secuencia' : 'Reproducir secuencia';
   const visibleName = display.isolate
      ? structure?.parts.find((p) => p.id === display.selected)?.name
      : caption;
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
               <div className="model-camera" role="group" aria-label="Cámara y reproducción">
                  <div className="segment">
                     {sequence && (
                        <button
                           aria-label={sequenceLabel}
                           title={sequenceLabel}
                           aria-pressed={running}
                           onClick={sequence}
                        >
                           {running ? <Pause size={18} /> : <Footprints size={18} />}
                           <span>Secuencia</span>
                        </button>
                     )}
                     <button
                        aria-label={orbitLabel}
                        title={orbitLabel}
                        aria-pressed={rotating}
                        onClick={() => view.current?.toggleOrbit()}
                     >
                        {rotating ? <Pause size={18} /> : <Play size={18} />}
                        <span>Cinemática</span>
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
               {visibleName && (
                  <span className="model-size row">
                     <Box size={16} />
                     {visibleName}
                  </span>
               )}
            </>
         )}
      </section>
   );
}

/** Explore one publication and preview its block or creature settings across workshop tools.
 * @param props Workshop inputs.
 * @param props.model One published revision, remounted on replacement.
 * @param props.app Shared clipboard and project export feedback.
 * @returns A rotatable object with optional variants, states and purpose.
 */
export function ModelWorkshop({
   model,
   app,
}: {
   model: WorkshopModel;
   app: Pick<Workspace, 'copyId' | 'notify'>;
}) {
   const parent = viewerParent('model');
   const copy = app.copyId;
   const [exporting, setExporting] = useState(false);
   const view = useRef<ReturnType<typeof modelView> | null>(null);
   const transport = useRef<HTMLButtonElement>(null);
   const [running, setRunning] = useState(false);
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
   const [requestedTab, setTab] = useState('Ficha');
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
   const sounds = availableSounds(model, selection);
   const stateSounds = sounds.filter(({ link }) => 'stateId' in link.trigger);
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
   const { purpose } = model;
   const overview = !!(
      purpose?.represents ||
      purpose?.use ||
      model.variants.length ||
      model.states.length
   );
   const [tiled, tile] = useState(overview && !model.mod?.spec.behavior);
   const modExport = useModExport(model, design.size);
   const [result, show] = useState<ReturnType<typeof runEvent>>();
   const program = model.mod?.spec.behavior;
   const block = purpose?.category === 'block';
   const tabs = [
      { name: 'Ficha', icon: ClipboardList, available: true },
      { name: 'Modelo', icon: Box, available: overview },
      {
         name: 'Minecraft',
         icon: Blocks,
         available:
            model.style === 'minecraft' &&
            (block || purpose?.category === 'creature' || model.mod?.kind === 'item'),
      },
      { name: 'Estructura', icon: GitFork, available: structure },
      { name: 'Eventos', icon: Zap, available: events.length },
      { name: 'Animaciones', icon: Film, resources: model.animations },
      { name: 'Secuencia', icon: Footprints, resources: model.animations },
      { name: 'Sonidos', icon: Volume2, resources: model.sounds },
      { name: 'Efectos', icon: Sparkles, resources: model.visuals?.effects },
      { name: 'Info', icon: Info, available: true },
   ].filter((entry) => entry.available || entry.resources?.length);
   const details =
      tabs.length > 1 ||
      !!purpose?.category ||
      !!model.pixelsPerBlock ||
      !!model.minecraftResources;
   const tab = requestedTab === 'Modelo' && !overview ? tabs[0].name : requestedTab;
   const ActiveIcon = tabs.find((entry) => entry.name === tab)?.icon ?? Box;
   const fullBlock = block && !usesColumn(model, design, program);
   const problem =
      tab === 'Minecraft' &&
      model.mod?.kind !== 'item' &&
      (block
         ? model.mod?.rulesVersion === 1
            ? blockProblem(model, design)
            : columnProblem(model, design)
         : entityProblem(model, design));
   const floor = tab === 'Minecraft' && !problem && fullBlock && tiled;
   const preview = useMemo(() => {
      const painted = behaviorDesign(
         design,
         program,
         tab === 'Minecraft' ? result?.state : undefined
      );
      return floor ? testFloor(painted) : painted;
   }, [design, floor, program, result, tab]);
   const hitbox =
      tab === 'Minecraft' &&
      !problem &&
      modExport.showBounds &&
      'width' in modExport.spec &&
      entitySpec.shape.width.safeParse(modExport.spec.width).success &&
      entitySpec.shape.height.safeParse(modExport.spec.height).success
         ? { width: modExport.spec.width, height: modExport.spec.height }
         : undefined;

   /** Open a tool with a compatible appearance and clear transient playback.
    * @param next Visible tool selected from either navigation layout.
    * @returns Nothing.
    */
   function openTool(next: string) {
      if (next === tab) return;
      audio.stop();
      activate(undefined);
      const resources = tabs.find((entry) => entry.name === next)?.resources;
      if (resources?.length && !resources.some((item) => inScope(item, variantId, state?.id))) {
         select(selectionFor(model, resources[0], selection));
      }
      watch(undefined);
      setTab(next);
      change({ pose: [], isolate: false, markers: false });
   }

   const appearanceName = [variant?.name, state?.name].filter(Boolean).join(' · ');
   /** Mount the active transport synchronously to preserve the audio gesture. No inputs.
    * @returns Nothing.
    */
   function toggleSequence() {
      if (tab !== 'Secuencia') flushSync(() => openTool('Secuencia'));
      transport.current?.click();
   }

   /** Save the complete published family shown in the viewer. No inputs.
    * @returns Completion after offering the file or reporting the failure.
    */
   async function exportProject(): Promise<void> {
      if (exporting) return;
      setExporting(true);
      try {
         await downloadModelProject(model);
      } catch (error) {
         app.notify(message(error));
      } finally {
         setExporting(false);
      }
   }

   const label = [model.name, appearanceName].filter(Boolean).join(' · ');
   const sketch = model.stage === 'sketch';
   return (
      <main className="workshop">
         <div className="row workshop-heading">
            <a className="icon" href={parent.href} aria-label={parent.label} title={parent.label}>
               <ArrowLeft size={21} />
            </a>
            <div className="model-identity grow">
               <h1 className="ellipsis" title={model.name}>
                  {model.name}
               </h1>
               <span className="model-style">{modelStyles[model.style ?? 'free']}</span>
               <span className="model-status">
                  {sketch ? <Pencil size={16} /> : <CircleCheck size={17} />}
                  {sketch ? 'Boceto' : 'Modelo terminado'}
               </span>
            </div>
            {!!model.sounds?.length && (
               <SoundMix
                  audio={audio}
                  spatial={
                     model.sounds.some((s) => !!s.origin) ||
                     !!model.soundLinks?.some((l) => l.origin)
                  }
               />
            )}
            <button
               className="btn model-header-action"
               aria-label={exporting ? 'Exportando proyecto' : 'Exportar proyecto'}
               title="Exportar proyecto .bsmodel"
               disabled={exporting}
               onClick={() => void exportProject()}
            >
               <Download size={16} />
               <span>{exporting ? 'Exportando…' : 'Exportar proyecto'}</span>
            </button>
            <button
               className="btn model-header-action"
               aria-label="Copiar ID del modelo"
               title="Copiar ID del modelo"
               onClick={() => void copy(model.id)}
            >
               <Copy size={16} />
               <span>Copiar ID</span>
            </button>
         </div>
         <div className="workbench">
            <ModelViewport
               view={view}
               design={preview}
               label={floor ? 'Suelo de prueba de 5 × 11 · ' + label : label}
               caption={details ? appearanceName : design.size.join(' × ') + ' px'}
               structure={floor ? undefined : structure}
               display={hitbox ? { ...display, hitbox } : display}
               pick={pick}
               sequence={model.animations?.length ? toggleSequence : undefined}
               running={running}
            />
            {details && (
               <aside className="model-inspector" aria-label="Detalles del elemento">
                  {tabs.length > 1 && (
                     <div className="workshop-tools">
                        <div className="rig-tabs" role="group" aria-label="Vistas del elemento">
                           {tabs.map(({ name, icon: Icon }) => (
                              <button
                                 key={name}
                                 aria-pressed={tab === name}
                                 onClick={() => openTool(name)}
                              >
                                 <Icon size={20} aria-hidden="true" />
                                 {name}
                              </button>
                           ))}
                        </div>
                        <Select
                           label="Vista del elemento"
                           value={tab}
                           change={openTool}
                           icon={<ActiveIcon size={18} />}
                        >
                           {tabs.map(({ name }) => (
                              <option key={name} value={name}>
                                 {name}
                              </option>
                           ))}
                        </Select>
                     </div>
                  )}
                  <div className="inspector-body" key={tab}>
                     {tab === 'Ficha' && (
                        <ModelSheet
                           model={model}
                           plan={model.plan}
                           variantId={variantId}
                           open={(section, id) => {
                              if (section === 'variants' || section === 'states') {
                                 if (section === 'variants') inspect({ variantId: id });
                                 else {
                                    openTool('Modelo');
                                    inspect(selectionFor(model, { stateIds: [id] }, selection));
                                 }
                                 return;
                              }
                              const items =
                                 section === 'effects' ? model.visuals?.effects : model[section];
                              const item = items?.find((entry) => entry.id === id);
                              if (!item) return;
                              openTool(
                                 {
                                    animations: 'Animaciones',
                                    effects: 'Efectos',
                                    sounds: 'Sonidos',
                                    events: 'Eventos',
                                 }[section]
                              );
                              select(selectionFor(model, item, selection));
                              watch(id);
                           }}
                        />
                     )}
                     {tab === 'Minecraft' &&
                        (problem ? (
                           <p role="status">{problem}</p>
                        ) : (
                           <>
                              {fullBlock && (
                                 <section>
                                    <h2>Área de pruebas</h2>
                                    <div
                                       className="segment block-preview"
                                       role="group"
                                       aria-label="Vista previa"
                                    >
                                       <button aria-pressed={!tiled} onClick={() => tile(false)}>
                                          Bloque
                                       </button>
                                       <button aria-pressed={tiled} onClick={() => tile(true)}>
                                          Suelo 5 × 11
                                       </button>
                                    </div>
                                    {sounds.some(
                                       ({ link }) =>
                                          'eventId' in link.trigger &&
                                          link.trigger.eventId === 'step'
                                    ) && (
                                       <div className="model-options block-step">
                                          <EventSound
                                             audio={audio}
                                             eventId="step"
                                             selection={selection}
                                             label="Escuchar paso del modelo"
                                          />
                                       </div>
                                    )}
                                 </section>
                              )}
                              {!!program?.objects.length && model.mod && (
                                 <BehaviorPanel
                                    program={program}
                                    boxes={design.cuboids}
                                    structure={structure}
                                    kind={model.mod.kind}
                                    result={result}
                                    show={show}
                                 />
                              )}
                              <ModelMod
                                 model={model}
                                 settings={modExport}
                                 selection={selection}
                                 audio={audio}
                                 copy={copy}
                              />
                           </>
                        ))}
                     {tab === 'Secuencia' && structure && (
                        <ModelSequence
                           transport={transport}
                           onRunning={setRunning}
                           model={model}
                           audio={audio}
                           selection={selection}
                           structure={structure}
                           view={view}
                        />
                     )}
                     {tab === 'Estructura' && structure && (
                        <ModelStructure structure={structure} display={display} change={change} />
                     )}
                     {tab === 'Eventos' && (
                        <ModelEvents
                           audio={audio}
                           model={model}
                           events={
                              initial
                                 ? [...events].sort(
                                      (a, b) => Number(b.id === initial) - Number(a.id === initial)
                                   )
                                 : events
                           }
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
                           initial={initial}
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
                           {(purpose?.represents || purpose?.use) && (
                              <section>
                                 <h2>Descripción</h2>
                                 {purpose.represents && <p>{purpose.represents}</p>}
                                 {purpose.use && <p>{purpose.use}</p>}
                              </section>
                           )}
                           {model.variants.length > 0 && (
                              <section aria-label="Variantes">
                                 <h2>Variantes</h2>
                                 <div className="model-options appearance-options">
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
                                 <div className="model-options appearance-options">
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
                                          {item.id === state?.id && (
                                             <X size={16} aria-hidden="true" />
                                          )}
                                       </button>
                                    ))}
                                 </div>
                                 {state?.description && (
                                    <p aria-live="polite">{state.description}</p>
                                 )}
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
                                                e.id === l.effectId &&
                                                inScope(e, variantId, state.id)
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
                                    </>
                                 )}
                              </section>
                           )}
                        </>
                     )}
                     {tab === 'Info' && (
                        <>
                           {purpose?.category && <ModelMetadata category={purpose.category} />}
                           <Dimensions size={design.size} scale={model.pixelsPerBlock} />
                           <ModelResources model={model} copy={copy} />
                        </>
                     )}
                  </div>
               </aside>
            )}
         </div>
      </main>
   );
}
