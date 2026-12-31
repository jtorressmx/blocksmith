import { AudioLines, Headphones, Pause, Play, Square, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import {
   type Appearance,
   appearance,
   compatible,
   inScope,
   selectionFor,
   type WorkshopModel,
} from '@shared/model-family.ts';
import { availableSounds } from '@shared/sound-engine.ts';
import type { Recording, SoundDefinition } from '@shared/sound-schema.ts';
import { Select } from '@/components/Controls.tsx';
import { ResourceTip } from './ModelResources.tsx';
import type { WorkshopAudio } from '@/scene/workshop/workshopAudio.ts';
import './model-sounds.css';

/** Plot actual peak buckets of the selected take and its resampled playhead.
 * @param props Audition inputs.
 * @param props.audio Live clock.
 * @param props.recording Decoded source.
 * @param props.sound Active definition.
 * @param props.sample Selected take index.
 * @param props.playing Whether the playhead advances.
 * @returns A waveform of the source, independent of any mixed layers.
 */
function Waveform({
   audio,
   recording,
   sound,
   playing,
   sample,
}: {
   audio: WorkshopAudio;
   recording: Recording;
   sound: SoundDefinition;
   playing: boolean;
   sample: number;
}) {
   const cursor = useRef<HTMLElement>(null);
   const duration = (recording.channels[0].length * 1000) / recording.rate;
   const peaks = useMemo(() => {
      const buckets = new Float32Array(128);
      for (const channel of recording.channels)
         for (let i = 0; i < channel.length; i++) {
            const index = Math.floor((i * 128) / channel.length);
            buckets[index] = Math.max(buckets[index], Math.abs(channel[i]));
         }
      const peak = Math.max(0.0001, ...buckets);
      return Array.from(
         buckets,
         (b, i) => 'M' + (i * 2 + 1) + ' ' + (24 - (b * 23) / peak) + 'v' + (b * 46) / peak
      ).join('');
   }, [recording]);
   useEffect(() => {
      if (!playing) return;
      let frame = 0;
      /** Update only the cursor after each repaint. No inputs.
       * @returns Nothing.
       */
      function draw() {
         const ratio = audio.progress() / duration;
         if (cursor.current)
            cursor.current.style.left = 100 * (sound.loop ? ratio % 1 : Math.min(1, ratio)) + '%';
         frame = requestAnimationFrame(draw);
      }
      draw();
      return () => cancelAnimationFrame(frame);
   }, [audio, duration, sound, playing]);
   return (
      <figure className="sound-shape">
         <svg aria-label="Forma de onda de la toma" viewBox="0 0 256 48" preserveAspectRatio="none">
            <path stroke="currentColor" strokeWidth={1.4} d={peaks} />
         </svg>
         {audio.get().status !== 'idle' && <i ref={cursor} />}
         <figcaption>
            Toma {sample + 1} ·{' '}
            {(duration / 1000).toLocaleString('es', { maximumFractionDigits: 3 })} s
         </figcaption>
      </figure>
   );
}

/** Inspect local mix settings without changing a published family.
 * @param props Playback settings.
 * @param props.audio Player owned by this workshop.
 * @param props.spatial Offer listener controls only for spatial sounds.
 * @returns Gain, mute, optional spatial switch and playback errors.
 */
export function SoundMix({ audio, spatial }: { audio: WorkshopAudio; spatial: boolean }) {
   const state = useSyncExternalStore(audio.subscribe, audio.get);
   const id = useId();
   const silent = state.muted || !state.level;
   return (
      <>
         <button className="icon" title="Volumen" aria-label="Volumen" popoverTarget={id}>
            {silent ? <VolumeX size={19} /> : <Volume2 size={19} />}
         </button>
         <div className="workshop-volume" id={id} popover="auto">
            <div className="workshop-mix row">
               <button
                  aria-pressed={silent}
                  title={silent ? 'Activar sonido' : 'Silenciar'}
                  aria-label={silent ? 'Activar sonido' : 'Silenciar'}
                  onClick={() => audio.set({ muted: !silent, level: state.level || 0.7 })}
               >
                  {silent ? <VolumeX size={18} /> : <Volume2 size={18} />}
               </button>
               <input
                  aria-label="Volumen del taller"
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={state.level}
                  onChange={(e) => audio.set({ level: e.target.valueAsNumber, muted: false })}
               />
               <span>{Math.round(state.level * 100)} %</span>
               {spatial && (
                  <button
                     title="Sonido espacial"
                     aria-label="Sonido espacial"
                     aria-pressed={state.spatial}
                     onClick={() => audio.set({ spatial: !state.spatial })}
                  >
                     <Headphones size={18} />
                  </button>
               )}
            </div>
         </div>
         {state.warning && (
            <p className="sound-warning" role="alert">
               {state.warning}
            </p>
         )}
      </>
   );
}

/** Audition an individual event including compositions without animation.
 * @param props Inspector inputs.
 * @param props.audio Local player.
 * @param props.eventId Declarative event, omitted for the selected state alone.
 * @param props.label Optional action label for a known event.
 * @param props.selection Appearance used for preview.
 * @returns Play or stop button.
 */
export function EventSound({
   audio,
   eventId,
   label,
   selection,
}: {
   audio: WorkshopAudio;
   eventId?: string;
   label?: string;
   selection: Appearance;
}) {
   const state = useSyncExternalStore(audio.subscribe, audio.get);
   const active = state.label === (eventId ?? selection.stateId) && state.status !== 'idle';
   return (
      <button onClick={() => (active ? audio.stop() : void audio.start({ eventId }, selection))}>
         {active ? <Square size={16} /> : <AudioLines size={16} />}
         {active ? 'Detener' : (label ?? (eventId ? 'Escuchar evento' : 'Escuchar estado'))}
      </button>
   );
}

/** Explore the published library and compare appearances using one orbit and audio context.
 * @param props Inspector inputs.
 * @param props.initial Sound selected on the design sheet.
 * @param props.model Family with at least one published definition.
 * @param props.audio Transport shared with events and motion.
 * @param props.selection Currently displayed form.
 * @param props.select Update the displayed appearance.
 * @returns Audition controls, origin and related actions.
 */
export function ModelSounds({
   initial,
   model,
   audio,
   selection,
   select,
}: {
   initial?: string;
   model: WorkshopModel;
   audio: WorkshopAudio;
   selection: Appearance;
   select: (next: Appearance) => void;
}) {
   const player = useSyncExternalStore(audio.subscribe, audio.get);
   const library = model.sounds ?? [];
   const { variantId = 'base', stateId } = selection;
   const [id, choose] = useState(
      () => initial ?? library.find((s) => inScope(s, variantId, stateId))?.id
   );
   const [sample, pick] = useState(0);
   const sound = library.find((s) => s.id === id) ?? library[0];
   const [wave, setWave] = useState<{ id: string; pcm?: Recording }>();
   const asset = sound.samples[sample].assetId;
   useEffect(() => {
      let visible = true;
      void audio.recording(asset).then((pcm) => {
         if (visible) setWave({ id: asset, pcm });
      });
      return () => {
         visible = false;
      };
   }, [audio, asset]);
   const matches = availableSounds(model, selection).filter((p) => p.sound.id === sound.id);
   const { structure } = appearance(model, selection);
   const playing = player.status === 'playing' || player.status === 'loading';
   const events = new Set<string>(),
      clips = new Set<string>(),
      origins = new Set<string>();
   for (const { link } of matches) {
      const t = link.trigger;
      if ('eventId' in t) events.add(model.events?.find((e) => e.id === t.eventId)?.name ?? '');
      else if ('animationId' in t) {
         const clip = model.animations?.find((c) => c.id === t.animationId);
         const marker = clip?.markers?.find((m) => m.id === t.markerId);
         if (clip) clips.add([clip.name, marker?.name].filter(Boolean).join(' · '));
      } else events.add(model.states.find((s) => s.id === t.stateId)?.name ?? '');
   }
   for (const o of [sound.origin, ...matches.map((v) => v.link.origin)]) {
      if (!o) continue;
      const part = structure?.parts.find(
         (p) => p.id === o.partId || p.anchors?.some((a) => a.id === o.anchorId)
      );
      const anchor = part?.anchors?.find((a) => a.id === o.anchorId);
      origins.add(
         part
            ? [part.name, anchor?.name].filter(Boolean).join(' · ')
            : o.position
              ? 'Punto del modelo'
              : 'Centro del modelo'
      );
   }
   const variants = [{ id: 'base', name: 'Modelo base' }, ...model.variants].filter(
      (v) =>
         inScope(sound, v.id, stateId) &&
         (!stateId || model.states.some((s) => s.id === stateId && compatible(s, v.id)))
   );
   const states = model.states.filter(
      (s) => compatible(s, variantId) && inScope(sound, variantId, s.id)
   );
   /** Stop the old appearance before comparing a different form.
    * @param next Next available appearance.
    * @returns Nothing.
    */
   function compare(next: Appearance) {
      audio.stop();
      select(next);
   }
   /** Play a take immediately or pause and resume the active take.
    * @param index Zero-based index in the current sound.
    * @returns Nothing.
    */
   function toggle(index: number) {
      if (index === sample && playing) audio.pause();
      else if (index === sample && player.status === 'paused') audio.resume();
      else {
         pick(index);
         void audio.start({ soundId: sound.id, sample: index }, selection);
      }
   }
   return (
      <>
         <section className="sound-library">
            <Select
               label="Sonido"
               value={sound.id}
               change={(value) => {
                  const next = library.find((s) => s.id === value);
                  if (!next) return;
                  compare(selectionFor(model, next, selection));
                  choose(value);
                  pick(0);
               }}
            >
               {library.map((s) => (
                  <option key={s.id} value={s.id}>
                     {s.name}
                  </option>
               ))}
            </Select>
            {sound.description && <p>{sound.description}</p>}
            {sound.purpose && <p>{sound.purpose}</p>}
            <div className="sound-takes">
               {sound.samples.map((take, index) => {
                  const active = index === sample && player.status !== 'idle';
                  const action = active ? (playing ? 'Pausar' : 'Reanudar') : 'Reproducir';
                  return (
                     <div className="row cue-row" key={take.assetId + index}>
                        <span className="grow sound-source">
                           Toma {index + 1}
                           <ResourceTip
                              model={model}
                              assetId={take.assetId}
                              label={'Toma ' + (index + 1)}
                           />
                        </span>
                        {active && (
                           <button
                              className="icon"
                              title="Detener"
                              aria-label="Detener"
                              onClick={audio.stop}
                           >
                              <Square size={16} />
                           </button>
                        )}
                        <button
                           className="cue-listen"
                           title={action}
                           aria-label={action + ' toma ' + (index + 1)}
                           onClick={() => toggle(index)}
                        >
                           {active && playing ? <Pause size={16} /> : <Play size={16} />}
                        </button>
                     </div>
                  );
               })}
            </div>
            {!!sound.layers?.length && (
               <div className="sound-layers">
                  {sound.layers.map((layer, index) => (
                     <span className="sound-source" key={layer.assetId + index}>
                        Capa {index + 1}
                        <ResourceTip
                           model={model}
                           assetId={layer.assetId}
                           label={'Capa ' + (index + 1)}
                        />
                     </span>
                  ))}
               </div>
            )}
            {wave?.id === asset &&
               (wave.pcm ? (
                  <Waveform
                     sample={sample}
                     sound={sound}
                     playing={playing}
                     recording={wave.pcm}
                     audio={audio}
                  />
               ) : (
                  <p>Esta muestra no está disponible.</p>
               ))}
         </section>
         {!!(sound.category || origins.size || events.size || clips.size || sound.loop) && (
            <section>
               <dl className="sound-info">
                  {sound.category && (
                     <div>
                        <dt>Categoría</dt>
                        <dd>{sound.category}</dd>
                     </div>
                  )}
                  {sound.loop && (
                     <div>
                        <dt>Reproducción</dt>
                        <dd>Continua</dd>
                     </div>
                  )}
                  {origins.size > 0 && (
                     <div>
                        <dt>Origen</dt>
                        <dd>{[...origins].join(', ')}</dd>
                     </div>
                  )}
                  {events.size > 0 && (
                     <div>
                        <dt>Activación</dt>
                        <dd>{[...events].join(', ')}</dd>
                     </div>
                  )}
                  {clips.size > 0 && (
                     <div>
                        <dt>Animaciones</dt>
                        <dd>{[...clips].join(', ')}</dd>
                     </div>
                  )}
               </dl>
            </section>
         )}
         {(variants.length > 1 || states.length + Number(!sound.stateIds) > 1) && (
            <section className="motion-compare">
               <h2>Comparar</h2>
               {variants.length > 1 && (
                  <Select
                     label="Variante"
                     value={variantId}
                     change={(v) => compare({ variantId: v, stateId })}
                  >
                     {variants.map((v) => (
                        <option key={v.id} value={v.id}>
                           {v.name}
                        </option>
                     ))}
                  </Select>
               )}
               {states.length + Number(!sound.stateIds) > 1 && (
                  <Select
                     label="Estado"
                     value={stateId ?? ''}
                     change={(s) => compare({ variantId, stateId: s || undefined })}
                  >
                     {!sound.stateIds && <option value="">Sin estado</option>}
                     {states.map((s) => (
                        <option key={s.id} value={s.id}>
                           {s.name}
                        </option>
                     ))}
                  </Select>
               )}
            </section>
         )}
      </>
   );
}
