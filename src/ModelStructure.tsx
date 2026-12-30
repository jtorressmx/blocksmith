import { Box, Check, Crosshair, Focus, Play, RotateCcw } from 'lucide-react';
import {
   type Dispatch,
   type SetStateAction,
   useLayoutEffect,
   useMemo,
   useRef,
   useState,
} from 'react';

import {
   appearance,
   AppearanceError,
   compatible,
   inScope,
   type ModelEvent,
   type WorkshopModel,
} from '../shared/model-family.ts';
import { hierarchy, type Motion, type Structure } from '../shared/model-parts.ts';
import { modelPose } from '../shared/model-pose.ts';
import { availableSounds } from '../shared/sound-engine.ts';
import { EventSound, SoundMix } from './ModelSounds.tsx';
import type { DisplayPose } from './scene/modelView.ts';
import type { WorkshopAudio } from './scene/workshopAudio.ts';

const channels = { rotation: 'Rotación', translation: 'Desplazamiento', scale: 'Escala' };
const units = { rotation: '°', translation: ' px', scale: '×' };

/** Display selectable hierarchy and previews for a single revision in memory.
 * @param props View inputs.
 * @param props.structure Active parts, after applying variant overrides.
 * @param props.display Current temporary pose and observation controls.
 * @param props.change Applies the next display state or an updater receiving the previous display.
 * @returns Part selection and supported temporary motion controls.
 */
export function ModelStructure({
   structure,
   display,
   change,
}: {
   structure: Structure;
   display: DisplayPose;
   change: Dispatch<SetStateAction<DisplayPose>>;
}) {
   const ordered = useMemo(() => hierarchy(structure), [structure]);
   const [warning, warn] = useState('');
   const { selected, pose, markers, isolate } = display;
   const activePart = useRef<HTMLButtonElement>(null);
   useLayoutEffect(() => {
      activePart.current?.scrollIntoView({ block: 'nearest' });
   }, [selected]);
   const part = structure.parts.find((p) => p.id === selected);
   const visible = part ? [part] : structure.parts;
   const pivots = visible.some((p) => p.pivot || p.motion);
   const anchors = visible.some((p) => p.anchors);
   const points = pivots || anchors;
   /** Replace a single channel, leaving ancestor and descendant poses untouched.
    * @param motion Supported joint axis.
    * @param value Local offset or scale factor.
    * @returns Nothing.
    */
   function move({ kind, axis }: Motion, value: number) {
      if (!part) return;
      const next = pose.filter((c) => c.partId !== part.id || c.kind !== kind || c.axis !== axis);
      if (value !== (kind === 'scale' ? 1 : 0)) next.push({ kind, axis, partId: part.id, value });
      try {
         modelPose(structure, next);
         warn('');
         change({ ...display, pose: next });
      } catch (error) {
         if (!(error instanceof AppearanceError)) throw error;
         warn(error.message);
      }
   }
   return (
      <>
         <section>
            <div className="row part-title">
               <h2 className="grow">Partes</h2>
               {points && (
                  <button
                     aria-pressed={markers}
                     className="rig-toggle"
                     onClick={() => change({ ...display, markers: !markers })}
                  >
                     <Crosshair size={16} />
                     Puntos
                  </button>
               )}
            </div>
            {markers && points && (
               <p className="point-key">
                  {pivots && <span>Articulación</span>}
                  {anchors && <span className="anchor-label">Anclaje</span>}
               </p>
            )}
            <div className="part-tree">
               {ordered.map(({ part: p, depth }) => (
                  <button
                     key={p.id}
                     ref={selected === p.id ? activePart : undefined}
                     aria-pressed={selected === p.id}
                     style={{ paddingInlineStart: 10 + Math.min(depth, 6) * 15 }}
                     onClick={() =>
                        change({
                           ...display,
                           selected: selected === p.id ? undefined : p.id,
                           isolate: false,
                        })
                     }
                  >
                     <Box size={16} />
                     <span className="grow">{p.name}</span>
                     {selected === p.id && <Check size={16} />}
                  </button>
               ))}
            </div>
         </section>
         {part && (
            <section>
               <div className="row part-title">
                  <h2 className="grow">{part.name}</h2>
                  {part.regions && (
                     <button
                        className="rig-toggle"
                        aria-pressed={isolate}
                        onClick={() => change({ ...display, isolate: !isolate })}
                     >
                        <Focus size={16} />
                        {isolate ? 'Ver conjunto' : 'Aislar'}
                     </button>
                  )}
               </div>
               {part.role && <p>{part.role}</p>}
               {part.description && <p>{part.description}</p>}
               {part.parentId && (
                  <dl>
                     <div>
                        <dt>Depende de</dt>
                        <dd>{structure.parts.find((p) => p.id === part.parentId)?.name}</dd>
                     </div>
                  </dl>
               )}
               {part.anchors && (
                  <dl>
                     <div>
                        <dt>Anclajes</dt>
                        <dd>{part.anchors.map((a) => a.name).join(', ')}</dd>
                     </div>
                  </dl>
               )}
               {part.motion?.map((m) => {
                  const { axis, kind, min, max } = m;
                  const value =
                     pose.find((c) => c.partId === selected && c.axis === axis && c.kind === kind)
                        ?.value ?? (kind === 'scale' ? 1 : 0);
                  const label = channels[kind] + ' ' + axis.toUpperCase();
                  return (
                     <label className="joint-range" key={kind + axis}>
                        <span className="row">
                           <span className="grow">{label}</span>
                           <output>
                              {value}
                              {units[kind]}
                           </output>
                        </span>
                        <input
                           type="range"
                           aria-label={label}
                           min={min}
                           max={max}
                           step="any"
                           value={value}
                           onChange={(event) =>
                              move(
                                 m,
                                 Math.min(
                                    max,
                                    Math.max(min, Number(event.target.valueAsNumber.toFixed(3)))
                                 )
                              )
                           }
                        />
                     </label>
                  );
               })}
            </section>
         )}
         {warning && <p role="alert">{warning}</p>}
         {(part?.motion || pose.length > 0 || warning) && (
            <button
               className="btn rest-button"
               disabled={!pose.length && !warning}
               onClick={() => {
                  warn('');
                  change({ ...display, pose: [] });
               }}
            >
               <RotateCcw size={16} />
               Restablecer reposo
            </button>
         )}
      </>
   );
}

/** Present event intent and local relationships without executing a trigger.
 * @param props Event view inputs.
 * @param props.events Events applicable to the selected appearance.
 * @param props.model Full read-only family.
 * @param props.variantId Selected family-local variant.
 * @param props.stateId Current condition, preferred for event previews when available.
 * @param props.audio Family audio player.
 * @param props.inspect Open an isolated effect by ID and compatible appearance.
 * @param props.watch Open a paused animation by ID, compatible state and event.
 * @returns Descriptions and references resolved by their public names.
 */
export function ModelEvents({
   audio,
   events,
   model,
   variantId,
   stateId,
   watch,
   inspect,
}: {
   events: ModelEvent[];
   model: WorkshopModel;
   variantId: string;
   stateId?: string;
   audio: WorkshopAudio;
   inspect: (effect: string, selection: { variantId: string; stateId?: string }) => void;
   watch: (id: string, stateId: string | undefined, event: string) => void;
}) {
   const sounds = availableSounds(model, { variantId, stateId }).filter(
      ({ link }) => 'eventId' in link.trigger
   );
   return (
      <>
         {sounds.length > 0 && (
            <section className="event-audio">
               <SoundMix
                  audio={audio}
                  spatial={sounds.some(({ link, sound }) => !!(link.origin ?? sound.origin))}
               />
            </section>
         )}
         {events.map((event) => {
            const states = model.states.filter(
               (s) => event.stateIds?.includes(s.id) && compatible(s, variantId)
            );
            const parts = (states.length ? states : [undefined]).flatMap(
               (s) => appearance(model, { variantId, stateId: s?.id }).structure?.parts ?? []
            );
            const names = [
               ...new Set(parts.filter((p) => event.partIds?.includes(p.id)).map((p) => p.name)),
            ];
            const anchors = [
               ...new Set(
                  parts
                     .flatMap((p) => p.anchors ?? [])
                     .filter((a) => event.anchorIds?.includes(a.id))
                     .map((a) => a.name)
               ),
            ];
            const options = [
               stateId,
               undefined,
               ...model.states.filter((s) => compatible(s, variantId)).map((s) => s.id),
            ];
            const audible = sounds.filter(
               ({ link }) => 'eventId' in link.trigger && link.trigger.eventId === event.id
            );
            const visuals = model.visuals?.links?.flatMap((l) => {
               if (!('eventId' in l.trigger) || l.trigger.eventId !== event.id) return [];
               const e = model.visuals?.effects?.find((e) => e.id === l.effectId);
               if (!e) return [];
               const matches = options.filter((s) =>
                  [l, e, event].every((scope) => inScope(scope, variantId, s))
               );
               return matches.length ? [{ id: l.id, e, state: matches[0] }] : [];
            });
            const clips = model.animations?.flatMap((c) => {
               if (!c.eventIds?.includes(event.id)) return [];
               const matches = options.filter(
                  (s) => inScope(c, variantId, s) && inScope(event, variantId, s)
               );
               return matches.length ? [{ clip: c, state: matches[0] }] : [];
            });
            return (
               <section key={event.id}>
                  <h2>{event.name}</h2>
                  {event.description && <p>{event.description}</p>}
                  {event.conditions && (
                     <>
                        <h3>Condiciones previstas</h3>
                        <ul>
                           {event.conditions.map((text, i) => (
                              <li key={i}>{text}</li>
                           ))}
                        </ul>
                     </>
                  )}
                  {(names.length > 0 ||
                     anchors.length > 0 ||
                     states.length > 0 ||
                     event.variantIds) && (
                     <dl>
                        {names.length > 0 && (
                           <div>
                              <dt>Partes</dt>
                              <dd>{names.join(', ')}</dd>
                           </div>
                        )}
                        {anchors.length > 0 && (
                           <div>
                              <dt>Anclajes</dt>
                              <dd>{anchors.join(', ')}</dd>
                           </div>
                        )}
                        {states.length > 0 && (
                           <div>
                              <dt>Estados</dt>
                              <dd>{states.map((s) => s.name).join(', ')}</dd>
                           </div>
                        )}
                        {event.variantIds && (
                           <div>
                              <dt>Variantes</dt>
                              <dd>
                                 {event.variantIds
                                    .map(
                                       (id) =>
                                          model.variants.find((v) => v.id === id)?.name ??
                                          'Modelo base'
                                    )
                                    .join(', ')}
                              </dd>
                           </div>
                        )}
                     </dl>
                  )}
                  {!!audible.length && (
                     <>
                        <div className="model-options event-motions">
                           <EventSound
                              audio={audio}
                              eventId={event.id}
                              selection={{ variantId, stateId }}
                           />
                        </div>
                     </>
                  )}
                  {!!visuals?.length && (
                     <div className="model-options event-motions">
                        {visuals.map(({ id, e, state }) => (
                           <button
                              key={id}
                              onClick={() => inspect(e.id, { variantId, stateId: state })}
                           >
                              Ver · {e.name}
                           </button>
                        ))}
                     </div>
                  )}
                  {!!clips?.length && (
                     <div className="model-options event-motions">
                        {clips.map(({ clip, state }) => (
                           <button key={clip.id} onClick={() => watch(clip.id, state, event.id)}>
                              <Play size={16} />
                              {clip.name}
                           </button>
                        ))}
                     </div>
                  )}
               </section>
            );
         })}
      </>
   );
}
