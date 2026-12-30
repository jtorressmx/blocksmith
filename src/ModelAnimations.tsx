import {
   AudioLines,
   Flag,
   Pause,
   Play,
   Repeat,
   RotateCcw,
   Square,
   StepBack,
   StepForward,
} from 'lucide-react';
import {
   type RefObject,
   useCallback,
   useLayoutEffect,
   useMemo,
   useRef,
   useState,
   useSyncExternalStore,
} from 'react';

import type { Animation } from '../shared/animation-schema.ts';
import {
   compileClip,
   crossfade,
   type Fade,
   localTime,
   loopBreaks,
   motionSamples,
   type Program,
} from '../shared/model-animation.ts';
import {
   type Appearance,
   compatible,
   inScope,
   selectionFor,
   type WorkshopModel,
} from '../shared/model-family.ts';
import type { Pose, Structure } from '../shared/model-parts.ts';
import { programCues } from '../shared/model-time.ts';
import { availableSounds } from '../shared/sound-engine.ts';
import type { VisualSegment } from '../shared/visual-engine.ts';
import { Select } from './Controls.tsx';
import { SoundMix } from './ModelSounds.tsx';
import type { modelView } from './scene/modelView.ts';
import type { WorkshopAudio } from './scene/workshopAudio.ts';
import './model-animations.css';

export type SceneRef = RefObject<ReturnType<typeof modelView> | null>;
type PlayerProps = {
   audio: WorkshopAudio;
   eventId?: string;
   model: WorkshopModel;
   selection: Appearance;
   structure: Structure;
   view: SceneRef;
   initial?: string;
   select: (selection: Appearance) => void;
};
const modes = {
   once: 'Una vez',
   loop: 'En bucle',
   pingPong: 'Ida y vuelta',
   hold: 'Mantener al final',
   rest: 'Volver al reposo',
};

/** Format a playhead position as seconds with millisecond precision.
 * @param ms Elapsed milliseconds.
 * @returns Localized seconds.
 */
function seconds(ms: number) {
   return (ms / 1000).toFixed(3).replace('.', ',') + ' s';
}

/** Collect a bounded set of poses for one stable orbit across all compatible clips.
 * @param programs Clips bound to the selected variant and state.
 * @returns Rest-relative offsets sampled at regular times and authored key instants.
 */
function* framing(programs: Program[]) {
   yield [];
   for (const p of programs) yield* motionSamples(p, programs.length);
}

/** Determine whether authored playback repeats without operator input.
 * @param clip Active animation.
 * @returns Initial repeat switch value.
 */
function looping(clip: Animation) {
   return clip.mode === 'loop' || clip.mode === 'pingPong';
}

/** Observe a private-to-the-viewer clock with no publication or editing capabilities.
 * @param props Player inputs.
 * @param props.model Published family.
 * @param props.audio Synchronized local transport.
 * @param props.eventId Optional event that opened this clip.
 * @param props.selection Current appearance.
 * @param props.structure Effective rig.
 * @param props.view Existing orbit scene.
 * @param props.initial Optional clip selected from an event.
 * @param props.select Switch appearance while preserving the inspected instant.
 * @returns Transport, compatible clips, markers and authored transitions.
 */
export function ModelAnimations({
   audio,
   eventId,
   model,
   selection,
   structure,
   view,
   initial,
   select,
}: PlayerProps) {
   const variantId = selection.variantId ?? 'base';
   const stateId = selection.stateId;
   const programs = useMemo(() => {
      const library = model.animations ?? [];
      return library
         .filter((c) => inScope(c, variantId, stateId))
         .map((c) => compileClip(library, c.id, structure, variantId, stateId));
   }, [model, variantId, stateId, structure]);
   const [id, choose] = useState(initial ?? programs[0].clip.id);
   const program = programs.find((p) => p.clip.id === id) ?? programs[0];
   const { clip } = program;
   const cuesInClip = useMemo(
      () => programCues(program, -0.000001, clip.durationMs, false, 512),
      [program, clip]
   );
   const markers = cuesInClip.hits
      .slice(0, 512)
      .filter((h) => h.atMs !== 0 || h.localMs === 0)
      .map((h) => ({ ...h, id: h.animationId + '.' + h.markerId + '.' + h.atMs, timeMs: h.atMs }));
   const shifted = useRef(false);
   const audition = useSyncExternalStore(audio.subscribe, audio.get).label;
   const links = availableSounds(model, selection).filter(({ link }) => {
      const t = link.trigger;
      return (
         'stateId' in t ||
         ('eventId' in t
            ? t.eventId === eventId && initial === clip.id
            : t.animationId === clip.id || program.layers.some((l) => l.clip.id === t.animationId))
      );
   });
   const [visible, setVisible] = useState(true);
   const history = useRef<VisualSegment[]>([]);
   const base = useRef(0);
   const notice = useRef<HTMLParagraphElement>(null);
   const visualLinks =
      model.visuals?.links?.filter(
         (l) =>
            inScope(l, variantId, stateId) &&
            model.visuals?.effects?.some(
               (e) => e.id === l.effectId && inScope(e, variantId, stateId)
            )
      ) ?? [];
   const [playing, play] = useState(false);
   const [solo, isolate] = useState('');
   const effects = [...new Set(links.map((l) => l.sound))];
   const [speed, setSpeed] = useState(1);
   const [repeat, toggle] = useState(looping(clip));
   const [error, fail] = useState('');
   const renderer = useRef<ReturnType<ReturnType<typeof modelView>['playback']> | undefined>(
      undefined
   );
   const cursor = useRef(0);
   const fade = useRef<Fade | undefined>(undefined);
   const current = useRef<Pose>([]);
   const resting = useRef(false);
   const timeline = useRef<HTMLInputElement>(null);
   const output = useRef<HTMLOutputElement>(null);
   const marker = useRef<HTMLSpanElement>(null);
   const duration = clip.durationMs;
   const cycle = clip.mode === 'pingPong' ? 2 * duration : duration;
   const choices = [{ id: 'base', name: 'Modelo base' }, ...model.variants].filter(
      (v) =>
         inScope(clip, v.id, stateId) &&
         (!stateId || model.states.some((s) => s.id === stateId && compatible(s, v.id)))
   );
   const states = model.states.filter(
      (s) => compatible(s, variantId) && inScope(clip, variantId, s.id)
   );
   const transitions =
      clip.transitions?.filter((t) => programs.some((p) => p.clip.id === t.to)) ?? [];
   const discontinuity = useMemo(
      () => clip.mode === 'loop' && loopBreaks(program).length > 0,
      [clip, program]
   );
   const paint = useCallback(
      (elapsed: number, now?: number) => {
         const previous = cursor.current;
         cursor.current = elapsed;
         const reflected = clip.mode === 'pingPong' && elapsed > duration;
         const cyclic = repeat || reflected;
         const exact = now === undefined && elapsed >= 0 && elapsed <= duration;
         const at = localTime(clip, elapsed, exact ? false : cyclic) ?? duration;
         if (fade.current && elapsed >= fade.current.durationMs) fade.current = undefined;
         const pose = resting.current
            ? []
            : crossfade(structure, program, elapsed, exact ? false : cyclic, fade.current);
         try {
            const changed = renderer.current?.present(pose, now);
            if (changed && model.visuals?.effects?.length) {
               const at =
                  base.current +
                  (elapsed < 0 && cyclic ? ((elapsed % cycle) + cycle) % cycle : elapsed);
               const message = view.current?.effects(
                  model.visuals,
                  variantId,
                  stateId,
                  at,
                  [...history.current, { program, start: base.current, fade: fade.current }],
                  {
                     repeat: exact ? false : cyclic,
                     eventId: initial === clip.id ? eventId : undefined,
                     disabled: !visible || resting.current,
                  }
               );
               if (notice.current) notice.current.textContent = message ?? '';
            }
            current.current = pose;
         } catch {
            play(false);
            fail('Movimiento fuera del intervalo permitido.');
            return;
         }
         if (timeline.current) timeline.current.value = String(at);
         if (output.current) output.current.textContent = seconds(at);
         if (marker.current) {
            const hits =
               now === undefined
                  ? []
                  : programCues(
                       program,
                       elapsed + Math.max(-120, Math.min(120, previous - elapsed)),
                       elapsed,
                       cyclic,
                       128
                    ).hits;
            if (now === undefined || hits.length)
               marker.current.textContent = hits.at(-1)?.name ?? '';
         }
      },
      [
         clip,
         duration,
         cycle,
         repeat,
         program,
         structure,
         model,
         view,
         variantId,
         stateId,
         initial,
         eventId,
         visible,
      ]
   );
   useLayoutEffect(() => {
      const host = view.current;
      try {
         renderer.current = view.current?.playback(framing(programs));
         fail('');
      } catch {
         fail('No se pudo encuadrar el movimiento.');
      }
      return () => {
         renderer.current = undefined;
         host?.clearEffects();
      };
   }, [programs, view]);
   useLayoutEffect(() => {
      if (!playing) paint(cursor.current);
   }, [paint, playing]);
   useLayoutEffect(() => {
      if (!playing) return;
      const host = renderer.current?.host;
      if (!host) return;
      let frame = 0;
      let previous = performance.now();
      /** Pause playback when the tab or model is no longer observable. No inputs.
       * @returns Nothing.
       */
      function stop() {
         audio.pause();
         cancelAnimationFrame(frame);
         play(false);
      }
      /** Advance from real elapsed time rather than a presumed frame frequency.
       * @param now Frame timestamp in milliseconds.
       * @returns Nothing.
       */
      function tick(now: number) {
         if (document.hidden) {
            stop();
            return;
         }
         const next =
            audio.animation() === clip.id
               ? audio.time()
               : cursor.current + Math.max(0, now - previous) * speed;
         previous = now;
         const ended = !repeat && (speed > 0 ? next >= cycle : next <= 0);
         if (ended && speed > 0 && clip.mode === 'once') resting.current = true;
         paint(ended ? (speed > 0 ? cycle : 0) : next, now);
         if (ended) {
            play(false);
            return;
         }
         frame = requestAnimationFrame(tick);
      }
      const observer = new IntersectionObserver((entries) => {
         if (!entries[0].isIntersecting) stop();
      });
      observer.observe(host);
      document.addEventListener('visibilitychange', stop);
      frame = requestAnimationFrame(tick);
      return () => {
         cancelAnimationFrame(frame);
         observer.disconnect();
         document.removeEventListener('visibilitychange', stop);
      };
   }, [playing, paint, repeat, cycle, speed, clip.mode, clip.id, audio]);

   /** Seek silently, with no marker crossings or implicit playback.
    * @param value Local timeline milliseconds.
    * @param rest Whether to display unanimated geometry.
    * @returns Nothing.
    */
   function seek(value: number, rest = false) {
      audio.stop();
      shifted.current = value !== 0;
      history.current = [];
      base.current = 0;
      play(false);
      resting.current = rest;
      fade.current = undefined;
      paint(Math.max(0, Math.min(duration, value)));
   }
   /** Change the primary clip or capture the actual visible pose before a crossfade.
    * @param next Destination clip ID.
    * @param transition Whether to preview an authored crossfade.
    * @returns Nothing.
    */
   function switchTo(next: string, transition = false) {
      const target = model.animations?.find((c) => c.id === next);
      if (!target) return;
      if (!inScope(target, variantId, stateId)) select(selectionFor(model, target, selection));
      const rule = transition ? transitions.find((t) => t.to === next) : undefined;
      if (rule) {
         history.current = [
            ...history.current,
            { program, start: base.current, fade: fade.current },
         ].slice(-12);
         base.current += cursor.current;
      } else {
         history.current = [];
         base.current = 0;
      }
      shifted.current = false;
      isolate('');
      fade.current = rule ? { ...rule, from: current.current } : undefined;
      cursor.current = 0;
      resting.current = false;
      choose(next);
      toggle(looping(target));
      if (rule) setSpeed(Math.abs(speed));
      const run = !!rule && !matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (run && model.soundLinks?.length)
         void audio.start(
            {
               program: programs.find((p) => p.clip.id === next),
               fade: fade.current,
               repeat: looping(target),
            },
            selection,
            0,
            Math.abs(speed)
         );
      else audio.stop();
      play(run);
   }
   /** Start or pause without jumping when direction or speed changes. No inputs.
    * @returns Nothing.
    */
   function togglePlay() {
      if (!playing) {
         resting.current = false;
         if (speed > 0 && !repeat && cursor.current >= cycle) cursor.current = 0;
         if (speed < 0 && cursor.current <= 0) cursor.current = duration;
         if (audio.animation() === clip.id && audio.get().status === 'paused') audio.resume();
         else if (links.length)
            void audio.start(
               {
                  program,
                  fade: fade.current,
                  repeat: repeat || clip.mode === 'pingPong',
                  singleCycle: !repeat,
                  solo,
                  eventId: initial === clip.id ? eventId : undefined,
               },
               selection,
               cursor.current,
               speed,
               !shifted.current
            );
         else audio.stop();
         shifted.current = false;
      } else audio.pause();
      play(!playing);
   }
   /** Preserve the current local position when toggling loops.
    * @returns Nothing. No inputs.
    */
   function repeatMode() {
      fade.current = undefined;
      cursor.current = Number(timeline.current?.value ?? 0);
      if (playing && links.length)
         void audio.start(
            { program, repeat: !repeat || clip.mode === 'pingPong', singleCycle: repeat, solo },
            selection,
            cursor.current,
            speed,
            false
         );
      else audio.stop();
      toggle(!repeat);
   }
   /** Reset transient mixing before comparing the same motion on another compatible model.
    * @param next Published appearance to inspect.
    * @returns Nothing.
    */
   function compare(next: Appearance) {
      audio.stop();
      isolate('');
      shifted.current = true;
      play(false);
      fade.current = undefined;
      history.current = [];
      base.current = 0;
      select(next);
   }
   return (
      <>
         <section className="motion-player">
            <Select label="Animación" value={clip.id} change={switchTo}>
               {model.animations?.map((p) => (
                  <option key={p.id} value={p.id}>
                     {p.name}
                  </option>
               ))}
            </Select>
            {(clip.variantIds || clip.stateIds) && (
               <p className="motion-scope">
                  {[
                     model.variants.find((v) => v.id === variantId)?.name ?? 'Modelo base',
                     model.states.find((s) => s.id === stateId)?.name,
                  ]
                     .filter(Boolean)
                     .join(' · ')}
               </p>
            )}
            <div className="motion-clock row">
               <output ref={output} />
               <span className="grow" />
               <span>{seconds(duration)}</span>
            </div>
            <div className="motion-timeline">
               <input
                  type="range"
                  aria-label="Tiempo de reproducción"
                  min={0}
                  max={duration}
                  step="any"
                  defaultValue={0}
                  ref={timeline}
                  onChange={(e) => seek(e.target.valueAsNumber)}
               />
               {markers.map((m) => (
                  <i key={m.id} style={{ left: (m.timeMs / duration) * 100 + '%' }} />
               ))}
            </div>
            <div className="motion-transport">
               <button title="Reiniciar" aria-label="Reiniciar" onClick={() => seek(0)}>
                  <RotateCcw size={17} />
               </button>
               <button
                  title="Fotograma anterior"
                  aria-label="Fotograma anterior"
                  onClick={() => seek(Number(timeline.current?.value) - 50)}
               >
                  <StepBack size={19} />
               </button>
               <button
                  className="motion-play"
                  disabled={!!error}
                  aria-label={playing ? 'Pausar' : 'Reproducir'}
                  title={playing ? 'Pausar' : 'Reproducir'}
                  onClick={togglePlay}
               >
                  {playing ? <Pause size={21} /> : <Play size={21} />}
               </button>
               <button
                  title="Fotograma siguiente"
                  aria-label="Fotograma siguiente"
                  onClick={() => seek(Number(timeline.current?.value) + 50)}
               >
                  <StepForward size={19} />
               </button>
               <button
                  title="Repetir"
                  aria-label="Repetir"
                  aria-pressed={repeat}
                  onClick={repeatMode}
               >
                  <Repeat size={18} />
               </button>
            </div>
            <div className="motion-options row">
               <button className="rig-toggle" onClick={() => seek(0, true)}>
                  <Square size={16} />
                  Reposo
               </button>
               <span className="grow" />
               <Select
                  label="Velocidad"
                  value={String(speed)}
                  change={(v) => {
                     audio.speed(Number(v));
                     setSpeed(Number(v));
                  }}
               >
                  {[-1, -0.5, 0.1, 0.25, 0.5, 1, 1.5, 2].map((v) => (
                     <option key={v} value={String(v)}>
                        {v.toLocaleString('es')}×
                     </option>
                  ))}
               </Select>
            </div>
            {!!links.length && (
               <SoundMix
                  audio={audio}
                  spatial={links.some(({ link, sound }) => !!(link.origin ?? sound.origin))}
               />
            )}
            {effects.length > 1 && (
               <Select
                  label="Aislar sonido"
                  value={solo}
                  change={(value) => {
                     isolate(value);
                     if (playing)
                        void audio.start(
                           {
                              program,
                              solo: value,
                              repeat: repeat || clip.mode === 'pingPong',
                              singleCycle: !repeat,
                           },
                           selection,
                           cursor.current,
                           speed,
                           false
                        );
                     else audio.stop();
                  }}
               >
                  <option value="">Todos los sonidos</option>
                  {effects.map((s) => (
                     <option key={s.id} value={s.id}>
                        Solo · {s.name}
                     </option>
                  ))}
               </Select>
            )}
            {visualLinks.length > 0 && (
               <div className="model-options">
                  <button aria-pressed={visible} onClick={() => setVisible((v) => !v)}>
                     Efectos visuales
                  </button>
               </div>
            )}
            <p className="visual-warning" role="status" ref={notice} />
            {error && <p role="alert">{error}</p>}
            {discontinuity && (
               <p className="loop-warning">El inicio y el final del bucle no coinciden.</p>
            )}
            <p className="motion-mode">
               {modes[clip.mode]}
               <span ref={marker} />
            </p>
            {clip.description && <p>{clip.description}</p>}
            {clip.purpose && <p>{clip.purpose}</p>}
         </section>
         {transitions.length > 0 && (
            <section>
               <h2>Transiciones</h2>
               <div className="model-options">
                  {transitions.map((t) => (
                     <button key={t.to} onClick={() => switchTo(t.to, true)}>
                        {programs.find((p) => p.clip.id === t.to)?.clip.name} · {t.durationMs} ms
                     </button>
                  ))}
               </div>
            </section>
         )}
         {!!markers.length && (
            <section>
               <h2>Marcadores</h2>
               {cuesInClip.truncated && <p>Se muestran los primeros 512 marcadores.</p>}
               {markers.map((m) => {
                  const visualNames = visualLinks.flatMap((l) => {
                     const t = l.trigger;
                     if (
                        !('markerId' in t) ||
                        t.animationId !== m.animationId ||
                        t.markerId !== m.markerId
                     )
                        return [];
                     return (
                        model.visuals?.effects
                           ?.filter((e) => e.id === l.effectId)
                           .map((e) => e.name) ?? []
                     );
                  });
                  const cues = links.filter(
                     ({ link }) =>
                        'animationId' in link.trigger &&
                        link.trigger.animationId === m.animationId &&
                        link.trigger.markerId === m.markerId
                  );
                  return (
                     <div key={m.id} className="row cue-row">
                        <button className="motion-marker" onClick={() => seek(m.timeMs)}>
                           <Flag size={16} />
                           <span className="grow">
                              {m.name}
                              {m.layerId && (
                                 <small>
                                    {program.layers.find((l) => l.clip.id === m.layerId)?.clip.name}
                                 </small>
                              )}
                              {m.description && <small>{m.description}</small>}
                              {visualNames.length > 0 && (
                                 <small className="cue-name">
                                    Efecto · {visualNames.join(' · ')}
                                 </small>
                              )}
                              {cues.length > 0 && (
                                 <small className="cue-name">
                                    Sonido · {cues.map((c) => c.sound.name).join(' · ')}
                                 </small>
                              )}
                           </span>
                           <span>{seconds(m.timeMs)}</span>
                        </button>
                        {cues.map(({ sound, link }) => (
                           <button
                              key={link.id}
                              className="cue-listen"
                              title={(audition === link.id ? 'Detener ' : 'Escuchar ') + sound.name}
                              aria-label={
                                 (audition === link.id ? 'Detener ' : 'Escuchar ') + sound.name
                              }
                              onClick={() => {
                                 if (audition === link.id) {
                                    audio.stop();
                                    return;
                                 }
                                 seek(m.timeMs);
                                 void audio.start({ linkId: link.id }, selection);
                              }}
                           >
                              {audition === link.id ? (
                                 <Square size={17} />
                              ) : (
                                 <AudioLines size={17} />
                              )}
                           </button>
                        ))}
                     </div>
                  );
               })}
            </section>
         )}
         {(choices.length > 1 || states.length + Number(!clip.stateIds) > 1) && (
            <section className="motion-compare">
               <h2>Comparar</h2>
               {choices.length > 1 && (
                  <Select
                     label="Variante"
                     value={variantId}
                     change={(id) => compare({ variantId: id, stateId })}
                  >
                     {choices.map((v) => (
                        <option key={v.id} value={v.id}>
                           {v.name}
                        </option>
                     ))}
                  </Select>
               )}
               {states.length + Number(!clip.stateIds) > 1 && (
                  <Select
                     label="Estado"
                     value={stateId ?? ''}
                     change={(id) => compare({ variantId, stateId: id || undefined })}
                  >
                     {!clip.stateIds && <option value="">Sin estado</option>}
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
