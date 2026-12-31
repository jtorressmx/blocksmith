import { Pause, Play, RotateCcw } from 'lucide-react';
import {
   useCallback,
   type Ref,
   useLayoutEffect,
   useMemo,
   useRef,
   useState,
   useSyncExternalStore,
} from 'react';

import { compileClip, evaluate, motionSamples } from '@shared/model-animation.ts';
import { type Appearance, inScope, type WorkshopModel } from '@shared/model-family.ts';
import type { Structure } from '@shared/model-parts.ts';
import { availableSounds } from '@shared/sound-engine.ts';
import { Select } from '@/components/Controls.tsx';
import type { SceneRef } from './ModelAnimations.tsx';
import type { WorkshopAudio } from '@/scene/workshop/workshopAudio.ts';

/** Preview a temporary action sequence on the workshop clock.
 * @param props Current appearance and shared playback resources.
 * @param props.model Published family.
 * @param props.selection Active variant and state.
 * @param props.structure Bound joint hierarchy.
 * @param props.view Orbit renderer shared with the inspector.
 * @param props.audio Marker and event transport.
 * @param props.transport Shared play button for the viewport shortcut.
 * @param props.onRunning Report changes to the viewport indicator.
 * @returns Editable steps and synchronized playback controls.
 */
export function ModelSequence({
   transport,
   onRunning,
   model,
   selection,
   structure,
   view,
   audio,
}: {
   transport: Ref<HTMLButtonElement>;
   onRunning: (playing: boolean) => void;
   model: WorkshopModel;
   selection: Appearance;
   structure: Structure;
   view: SceneRef;
   audio: WorkshopAudio;
}) {
   const variant = selection.variantId ?? 'base';
   const state = selection.stateId;
   const programs = useMemo(() => {
      const library = model.animations ?? [];
      return library
         .filter((c) => inScope(c, variant, state))
         .map((c) => compileClip(library, c.id, structure, variant, state));
   }, [model, variant, state, structure]);
   const events = availableSounds(model, selection).flatMap(({ link }) =>
      'eventId' in link.trigger ? [link.trigger.eventId] : []
   );
   const [steps, setSteps] = useState(() => {
      const walk = programs.find((p) => /^(walk|stroll|caminar|andar)$/i.test(p.clip.id));
      const look =
         programs.find((p) => ['look', 'listen'].includes(p.clip.id)) ??
         programs.find((p) => p !== walk) ??
         programs[0];
      const call = events.find((id) => ['moo', 'call'].includes(id));
      return walk
         ? [
              { program: walk, cycles: 2, event: '' },
              { program: look, cycles: 1, event: call ?? '' },
              { program: walk, cycles: 2, event: '' },
           ]
         : programs.slice(0, 3).map((program) => ({ program, cycles: 1, event: '' }));
   });
   const [index, select] = useState(0);
   const [running, run] = useState(false);
   useLayoutEffect(() => {
      onRunning(running);
      return () => onRunning(false);
   }, [running, onRunning]);
   const [error, fail] = useState('');
   const { warning } = useSyncExternalStore(audio.subscribe, audio.get);
   const elapsed = useRef(0);
   const meter = useRef<HTMLProgressElement>(null);
   const done = index === steps.length;
   const renderer = useRef<ReturnType<NonNullable<SceneRef['current']>['playback']> | undefined>(
      undefined
   );
   useLayoutEffect(() => {
      const scene = view.current;
      if (!scene) return;
      try {
         const poses = programs.flatMap((p) => Array.from(motionSamples(p, programs.length)));
         renderer.current = scene.playback(poses);
         renderer.current.present(evaluate(steps[0].program, 0));
      } catch {
         fail('No se pudo preparar la secuencia.');
      }
      return () => {
         audio.stop();
         scene.clearEffects();
         renderer.current = undefined;
      };
   }, [view, programs, audio, steps]);

   /** Start a step or resume the paused audio clock.
    * @param at Zero-based step index.
    * @returns Nothing.
    */
   const start = useCallback(
      (at: number) => {
         const step = steps[at];
         select(at);
         if (audio.get().status === 'paused') audio.resume();
         else if (model.soundLinks?.length)
            void audio.start(
               {
                  program: step.program,
                  eventId: step.event || undefined,
                  repeat: step.cycles > 1 || step.program.clip.mode === 'pingPong',
               },
               selection,
               elapsed.current,
               1,
               elapsed.current === 0
            );
         run(true);
      },
      [steps, audio, model, selection]
   );

   /** Freeze both clocks without returning to the first step. No inputs.
    * @returns Nothing.
    */
   const pause = useCallback(() => {
      audio.pause();
      run(false);
   }, [audio]);

   /** Restore the starting pose and release scheduled audio. No inputs.
    * @returns Nothing.
    */
   function reset() {
      audio.stop();
      run(false);
      select(0);
      elapsed.current = 0;
      view.current?.clearEffects();
      renderer.current?.present(evaluate(steps[0].program, 0));
      if (meter.current) meter.current.value = 0;
   }

   useLayoutEffect(() => {
      const player = renderer.current;
      if (!running || !player) return;
      const step = steps[index];
      const { program, event, cycles } = step;
      const { clip } = program;
      const repeat = cycles > 1 || clip.mode === 'pingPong';
      const duration = clip.durationMs * cycles * (clip.mode === 'pingPong' ? 2 : 1);
      let frame = 0;
      let last = performance.now();
      /** Synchronize transforms and authored effects to the audio sample clock.
       * @param now Browser animation timestamp.
       * @returns Nothing.
       */
      function tick(now: number) {
         const time =
            audio.animation() === clip.id
               ? audio.time()
               : elapsed.current + Math.max(0, now - last);
         last = now;
         elapsed.current = Math.min(duration, time);
         const fraction = elapsed.current / duration;
         if (meter.current) meter.current.value = index + fraction;
         try {
            if (
               player?.present(
                  evaluate(program, elapsed.current, repeat),
                  fraction === 1 ? undefined : now
               ) &&
               model.visuals?.effects?.length
            )
               view.current?.effects(
                  model.visuals,
                  variant,
                  state,
                  elapsed.current,
                  [{ program, start: 0 }],
                  { repeat, eventId: event || undefined }
               );
         } catch {
            audio.stop();
            run(false);
            fail('No se pudo reproducir este paso.');
            return;
         }
         if (fraction < 1) {
            frame = requestAnimationFrame(tick);
            return;
         }
         elapsed.current = 0;
         audio.stop();
         view.current?.clearEffects();
         if (index + 1 < steps.length) start(index + 1);
         else {
            select(steps.length);
            run(false);
         }
      }
      const observer = new IntersectionObserver((entries) => {
         if (!entries[0].isIntersecting) pause();
      });
      observer.observe(player.host);
      document.addEventListener('visibilitychange', pause);
      frame = requestAnimationFrame(tick);
      return () => {
         observer.disconnect();
         document.removeEventListener('visibilitychange', pause);
         cancelAnimationFrame(frame);
      };
   }, [running, index, steps, model, audio, view, variant, state, start, pause]);

   return (
      <section className="stack motion-player">
         <h2>Secuencia</h2>
         <div className="row">
            <button
               ref={transport}
               className="btn primary grow"
               disabled={!!error}
               onClick={() => {
                  if (running) pause();
                  else start(done ? 0 : index);
               }}
            >
               {running ? <Pause size={17} /> : <Play size={17} />}
               {running
                  ? 'Pausar'
                  : done
                    ? 'Repetir'
                    : index || elapsed.current
                      ? 'Continuar'
                      : 'Reproducir'}
            </button>
            <button
               className="icon"
               title="Reiniciar secuencia"
               aria-label="Reiniciar secuencia"
               onClick={reset}
            >
               <RotateCcw size={18} />
            </button>
         </div>
         <progress
            ref={meter}
            max={steps.length}
            defaultValue={0}
            aria-label="Avance de la secuencia"
            style={{ width: '100%', accentColor: 'var(--green)' }}
         />
         {(warning || error) && <p role="alert">{error || warning}</p>}
         {steps.map((step, i) => {
            /** Replace a single action and reset playback.
             * @param patch Updated step settings.
             * @returns Nothing.
             */
            function update(patch: Partial<typeof step>) {
               reset();
               setSteps(steps.map((s, j) => (i === j ? { ...s, ...patch } : s)));
            }
            return (
               <section key={i} className="stack">
                  <div className="row">
                     <strong
                        className="grow"
                        style={{ color: index === i ? 'var(--green)' : undefined }}
                     >
                        Paso {i + 1}
                     </strong>
                     {!running && steps.length > 1 && (
                        <button
                           className="library-filter"
                           onClick={() => {
                              reset();
                              setSteps(steps.filter((_, j) => i !== j));
                           }}
                        >
                           Quitar
                        </button>
                     )}
                  </div>
                  {running ? (
                     <span>
                        {step.program.clip.name} · ×{step.cycles}
                     </span>
                  ) : (
                     <>
                        <Select
                           label={'Acción del paso ' + (i + 1)}
                           value={step.program.clip.id}
                           change={(id) =>
                              update({
                                 program: programs.find((p) => p.clip.id === id),
                                 cycles: 1,
                              })
                           }
                        >
                           {programs.map((p) => (
                              <option key={p.clip.id} value={p.clip.id}>
                                 {p.clip.name}
                              </option>
                           ))}
                        </Select>
                        <div className="row">
                           <span>Ciclos</span>
                           <Select
                              label="Ciclos"
                              value={String(step.cycles)}
                              change={(v) => update({ cycles: Number(v) })}
                           >
                              {[1, 2, 3, 4].map((n) => (
                                 <option key={n} value={n}>
                                    ×{n}
                                 </option>
                              ))}
                           </Select>
                        </div>
                        {!!events.length && (
                           <Select
                              label="Sonido adicional"
                              value={step.event}
                              change={(event) => update({ event })}
                           >
                              <option value="">Audio de la animación</option>
                              {model.events
                                 ?.filter((e) => events.includes(e.id))
                                 .map((e) => (
                                    <option key={e.id} value={e.id}>
                                       + {e.name}
                                    </option>
                                 ))}
                           </Select>
                        )}
                     </>
                  )}
               </section>
            );
         })}
         {!running && steps.length < 12 && (
            <button
               className="btn"
               onClick={() => {
                  reset();
                  setSteps([...steps, steps[steps.length - 1]]);
               }}
            >
               Añadir paso
            </button>
         )}
      </section>
   );
}
