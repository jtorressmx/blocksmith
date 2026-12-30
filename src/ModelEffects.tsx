import { Eye, EyeOff, Pause, Play, RotateCcw } from 'lucide-react';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { compileClip, evaluate, motionSamples } from '../shared/model-animation.ts';
import {
   type Appearance,
   appearance,
   compatible,
   inScope,
   selectionFor,
   type WorkshopModel,
} from '../shared/model-family.ts';
import { Select } from './Controls.tsx';
import type { SceneRef } from './ModelAnimations.tsx';

const kinds = {
   material: 'Material emisivo',
   light: 'Luz',
   trail: 'Estela',
   emitter: 'Emisor',
   effect: 'Composición',
};

/** Explore an isolated effect or the persistent bindings of a state, without editing.
 * @param props Published viewer inputs.
 * @param props.model Complete family.
 * @param props.selection Current appearance.
 * @param props.select Display a compatible appearance.
 * @param props.view Shared orbit viewport.
 * @param props.initial Optional effect or empty string for state bindings.
 * @returns Transport, accessible comparisons and named attachments.
 */
export function ModelEffects({
   model,
   selection,
   select,
   view,
   initial,
}: {
   model: WorkshopModel;
   selection: Appearance;
   select: (choice: Appearance) => void;
   view: SceneRef;
   initial?: string;
}) {
   const lib = model.visuals;
   const variant = selection.variantId ?? 'base',
      state = selection.stateId;
   const available = lib?.effects?.filter((e) => inScope(e, variant, state)) ?? [];
   const persistent =
      lib?.links?.filter(
         (l) =>
            'stateId' in l.trigger &&
            l.trigger.stateId === state &&
            inScope(l, variant, state) &&
            available.some((e) => e.id === l.effectId)
      ) ?? [];
   const [id, choose] = useState(initial ?? available[0]?.id);
   const group = id === '' && persistent.length > 0;
   const effect = available.find((e) => e.id === id) ?? available[0];
   const [visible, show] = useState(true);
   const [playing, play] = useState(false);
   const range = useRef<HTMLInputElement>(null),
      time = useRef<HTMLOutputElement>(null),
      warning = useRef<HTMLParagraphElement>(null);
   const cursor = useRef(0);
   const duration = group
      ? Math.max(
           ...available
              .filter((e) => persistent.some((l) => l.effectId === e.id))
              .map((e) => e.durationMs)
        )
      : (effect?.durationMs ?? 1);
   const loop = group
      ? available.some((e) => persistent.some((l) => l.effectId === e.id) && e.mode === 'loop')
      : effect?.mode === 'loop';
   const { design, structure } = useMemo(() => appearance(model, selection), [model, selection]);
   const program = useMemo(() => {
      if (!structure || !effect || group) return;
      const source = lib?.links?.find((l) => {
         const t = l.trigger;
         return (
            l.effectId === effect.id &&
            inScope(l, variant, state) &&
            'animationId' in t &&
            model.animations?.some((c) => c.id === t.animationId && inScope(c, variant, state))
         );
      })?.trigger;
      if (!source || !('animationId' in source)) return;
      return compileClip(model.animations ?? [], source.animationId, structure, variant, state);
   }, [lib, effect, structure, model, variant, state, group]);
   const renderer = useRef<ReturnType<NonNullable<SceneRef['current']>['playback']> | undefined>(
      undefined
   );
   useLayoutEffect(() => {
      const scene = view.current;
      if (!scene || !program) return;
      renderer.current = scene.playback(motionSamples(program, 1));
      return () => {
         renderer.current = undefined;
         if (view.current === scene)
            scene.show(design, structure, { pose: [], isolate: false, markers: false });
      };
   }, [view, program, design, structure]);
   const draw = useCallback(
      (at: number, now?: number) => {
         if (!lib || !effect) return;
         if (program && renderer.current && !renderer.current.present(evaluate(program, at), now))
            return;
         const note = view.current?.effects(
            lib,
            variant,
            state,
            at,
            program ? [{ program, start: 0 }] : [],
            { disabled: !visible, effectIds: group ? undefined : [effect.id] }
         );
         if (warning.current) warning.current.textContent = note ?? '';
      },
      [lib, variant, state, program, view, visible, group, effect]
   );
   useLayoutEffect(() => {
      const scene = view.current;
      if (!scene || !lib || !effect) return;
      let frame = 0,
         previous = performance.now();
      /** Paint one exact instant and update the transport.
       * @param now Browser clock or omitted for a manual seek.
       * @returns Nothing.
       */
      function paint(now?: number) {
         if (now !== undefined) {
            cursor.current += Math.max(0, now - previous);
            previous = now;
            if (!loop && cursor.current >= duration) {
               cursor.current = duration;
               play(false);
            } else frame = requestAnimationFrame(paint);
         }
         const t = loop && cursor.current > duration ? cursor.current % duration : cursor.current;
         if (range.current) range.current.value = String(t);
         if (time.current) time.current.textContent = (t / 1000).toFixed(2) + ' s';
         draw(cursor.current, now);
      }
      /** Suspend the preview before losing visibility. No inputs.
       * @returns Nothing.
       */
      function suspend() {
         if (document.hidden) {
            cancelAnimationFrame(frame);
            play(false);
         }
      }
      paint();
      if (playing) frame = requestAnimationFrame(paint);
      document.addEventListener('visibilitychange', suspend);
      return () => {
         cancelAnimationFrame(frame);
         document.removeEventListener('visibilitychange', suspend);
      };
   }, [view, playing, effect, lib, duration, loop, draw]);
   useLayoutEffect(() => {
      const scene = view.current;
      return () => scene?.clearEffects();
   }, [view]);
   if (!lib || !effect) return null;
   const parts = structure?.parts ?? [];
   const states = model.states.filter(
      (s) => compatible(s, variant) && inScope(effect, variant, s.id)
   );
   const choices = [{ id: 'base', name: 'Modelo base' }, ...model.variants].filter(
      (v) =>
         inScope(effect, v.id, state) &&
         (!state || model.states.some((s) => s.id === state && compatible(s, v.id)))
   );
   const active = group
      ? available.filter((e) => persistent.some((l) => l.effectId === e.id))
      : [effect];
   const links =
      lib.links?.filter(
         (l) => active.some((e) => e.id === l.effectId) && inScope(l, variant, state)
      ) ?? [];
   const associations = links.map((l) => {
      const t = l.trigger;
      if ('stateId' in t) return model.states.find((s) => s.id === t.stateId)?.name;
      if ('eventId' in t) return model.events?.find((e) => e.id === t.eventId)?.name;
      const clip = model.animations?.find((c) => c.id === t.animationId);
      return [
         clip?.name,
         'markerId' in t ? clip?.markers?.find((m) => m.id === t.markerId)?.name : undefined,
      ]
         .filter(Boolean)
         .join(' · ');
   });
   /** Pause without resetting the chosen camera.
    * @param at Milliseconds to inspect.
    * @returns Nothing.
    */
   function seek(at: number) {
      play(false);
      cursor.current = at;
      draw(at);
      if (range.current) range.current.value = String(at);
      if (time.current) time.current.textContent = (at / 1000).toFixed(2) + ' s';
   }
   return (
      <>
         <section className="motion-player">
            <Select
               label="Efecto"
               value={group ? '' : effect.id}
               change={(next) => {
                  play(false);
                  cursor.current = 0;
                  choose(next);
                  const target = lib.effects?.find((e) => e.id === next);
                  if (target && !inScope(target, variant, state))
                     select(selectionFor(model, target, selection));
               }}
            >
               {persistent.length > 0 && <option value="">Conjunto del estado</option>}
               {lib.effects?.map((e) => (
                  <option value={e.id} key={e.id}>
                     {e.name}
                  </option>
               ))}
            </Select>
            <div className="row motion-clock">
               <output className="grow" ref={time} />
               <span>{(duration / 1000).toFixed(2)} s</span>
            </div>
            <div className="motion-timeline">
               <input
                  ref={range}
                  aria-label="Instante del efecto"
                  type="range"
                  min={0}
                  max={duration}
                  step="any"
                  defaultValue={0}
                  onChange={(e) => seek(e.target.valueAsNumber)}
               />
            </div>
            <div className="motion-transport">
               <button aria-label="Reiniciar efecto" title="Reiniciar" onClick={() => seek(0)}>
                  <RotateCcw size={18} />
               </button>
               <button
                  className="motion-play"
                  aria-label={playing ? 'Pausar efecto' : 'Reproducir efecto'}
                  onClick={() => {
                     if (!playing && cursor.current >= duration && !loop) cursor.current = 0;
                     play(!playing);
                  }}
               >
                  {playing ? <Pause size={20} /> : <Play size={20} />}
               </button>
               <button
                  aria-label="Mostrar efectos"
                  title={visible ? 'Ocultar efectos' : 'Mostrar efectos'}
                  aria-pressed={visible}
                  onClick={() => show(!visible)}
               >
                  {visible ? <Eye size={18} /> : <EyeOff size={18} />}
               </button>
            </div>
            <p className="visual-warning" ref={warning} role="status" />
            {!group && effect.description && <p>{effect.description}</p>}
            {!group && effect.purpose && <p>{effect.purpose}</p>}
         </section>
         {(choices.length > 1 || states.length > 0) && (
            <section className="motion-compare">
               <h2>Comparar apariencias</h2>
               {choices.length > 1 && (
                  <Select
                     label="Variante"
                     value={variant}
                     change={(variantId) => {
                        play(false);
                        select({ variantId, stateId: state });
                     }}
                  >
                     {choices.map((v) => (
                        <option value={v.id} key={v.id}>
                           {v.name}
                        </option>
                     ))}
                  </Select>
               )}
               {states.length > 0 && (
                  <Select
                     label="Estado"
                     value={state ?? ''}
                     change={(stateId) => {
                        play(false);
                        select({ variantId: variant, stateId: stateId || undefined });
                     }}
                  >
                     {!effect.stateIds && <option value="">Sin estado</option>}
                     {states.map((s) => (
                        <option value={s.id} key={s.id}>
                           {s.name}
                        </option>
                     ))}
                  </Select>
               )}
            </section>
         )}
         <section>
            <h2>Componentes</h2>
            <dl>
               {active.flatMap((e) =>
                  e.components.map((c, i) => {
                     const d =
                        c.kind === 'effect'
                           ? lib.effects?.find((v) => v.id === c.id)
                           : c.kind === 'material'
                             ? lib.materials?.find((v) => v.id === c.id)
                             : c.kind === 'light'
                               ? lib.lights?.find((v) => v.id === c.id)
                               : c.kind === 'trail'
                                 ? lib.trails?.find((v) => v.id === c.id)
                                 : lib.emitters?.find((v) => v.id === c.id);
                     const o = c.origin ?? (d && 'origin' in d ? d.origin : undefined);
                     const names = parts
                        .filter(
                           (p) =>
                              p.id === o?.partId ||
                              p.anchors?.some((a) => a.id === o?.anchorId) ||
                              (d && 'regions' in d && d.regions.some((r) => r.partId === p.id))
                        )
                        .flatMap((p) => [
                           p.name,
                           p.anchors?.find((a) => a.id === o?.anchorId)?.name,
                        ])
                        .filter(Boolean);
                     return (
                        <div key={e.id + i}>
                           <dt>{kinds[c.kind]}</dt>
                           <dd>
                              {[d?.name, ...names].filter(Boolean).join(' · ') ||
                                 (o?.position
                                    ? 'Posición local'
                                    : c.kind === 'material'
                                      ? 'Superficie'
                                      : 'Centro')}
                           </dd>
                        </div>
                     );
                  })
               )}
            </dl>
         </section>
         {associations.length > 0 && (
            <section>
               <h2>Asociaciones</h2>
               <ul>
                  {[...new Set(associations)].map((a) => (
                     <li key={a}>{a}</li>
                  ))}
               </ul>
            </section>
         )}
      </>
   );
}
