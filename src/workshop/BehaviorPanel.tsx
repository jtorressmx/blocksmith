import { Play, RotateCcw } from 'lucide-react';
import { useState } from 'react';

import {
   type Behavior,
   type BehaviorEvent,
   type BehaviorState,
   initialState,
   pixels,
   runEvent,
   testEvent,
} from '@shared/behavior.ts';
import { surface } from '@shared/cuboids.ts';
import type { ModKind } from '@shared/mod-rules.ts';
import type { StaticDesign } from '@shared/model-family.ts';
import { Select } from '@/components/Controls.tsx';

const labels = {
   tick: 'Tick del juego',
   hurt: 'Recibir daño',
   use: 'Interactuar',
   inventoryTick: 'Tick de inventario',
} satisfies Record<BehaviorEvent, string>;

/** Repaint only addressed face cells for a rehearsal, without changing the published palette.
 * @param design Effective static geometry.
 * @param program Validated rules with up to four pixel switches.
 * @param state Last simulated values or undefined at rest.
 * @returns Original design or an independent set of temporary painted surfaces.
 */
export function behaviorDesign(design: StaticDesign, program?: Behavior, state?: BehaviorState) {
   if (!state || !program || !design.cuboids) return design;
   const active = pixels(program).filter((p) => state[p.id + '.painted']);
   if (!active.length) return design;
   const palette = { ...design.palette };
   const cuboids = design.cuboids.map((box) => {
      const faces = { ...box.faces };
      for (const [i, p] of active.entries()) {
         if (!p.at.every((v, j) => v === box.at[j])) continue;
         const { width, height, rows } = surface({ ...box, faces }, p.face);
         const painted = rows ? [...rows] : Array<string>(height).fill(box.color.repeat(width));
         const key = String.fromCharCode(33 + i);
         palette[key] = p.color;
         const row = painted[p.v];
         painted[p.v] = row.slice(0, p.u) + key + row.slice(p.u + 1);
         faces[p.face] = painted;
      }
      return { ...box, faces };
   });
   return { ...design, cuboids, palette };
}

/** Rehearse rules one event batch at a time on a disposable instance.
 * @param props Published configuration and viewport feedback.
 * @param props.program Complete authored object program.
 * @param props.kind Registered parent.
 * @param props.result Previous trace and simulated state.
 * @param props.show Receives the next trace, or undefined to reset.
 * @returns Event controls and the rules and changes for the last batch.
 */
export function BehaviorPanel({
   program,
   kind,
   result,
   show,
}: {
   program: Behavior;
   kind: ModKind;
   result?: ReturnType<typeof runEvent>;
   show: (next?: ReturnType<typeof runEvent>) => void;
}) {
   const events = [...new Set(program.objects.flatMap((o) => o.rules.map((r) => r.event)))];
   const [event, choose] = useState(events[0]);
   const [repeat, count] = useState(1);
   const [near, player] = useState(true);
   const [distance, move] = useState(3);
   const [visible, sight] = useState(true);
   const [held, hold] = useState('empty');
   const [hit, aim] = useState('');
   const [selected, select] = useState(true);
   const addresses = pixels(program);
   const texel = addresses.find((p) => p.id === hit);
   const use = event === 'use',
      creature = kind === 'entity';
   const input = testEvent.safeParse({
      event,
      repeat,
      ...(use ? { held: held.trim() || 'empty' } : {}),
      ...(creature && near ? { playerDistance: distance, visible } : {}),
      ...(event === 'inventoryTick' ? { selected } : {}),
      ...(use && texel ? { hit: { face: texel.face, u: texel.u, v: texel.v } } : {}),
   });
   const applied = Object.entries(result?.rules ?? {});
   const effects = Object.entries(result?.requests ?? {});
   return (
      <section className="behavior-panel stack">
         <h2>Probar comportamiento</h2>
         <div className="row behavior-event">
            <label className="grow">
               Evento
               <Select
                  label="Evento"
                  value={event}
                  change={(id) => {
                     const next = events.find((e) => e === id);
                     if (next) {
                        choose(next);
                        count(1);
                     }
                  }}
               >
                  {events.map((e) => (
                     <option key={e} value={e}>
                        {labels[e]}
                     </option>
                  ))}
               </Select>
            </label>
            <label>
               Repeticiones
               <input
                  type="number"
                  min={1}
                  max={2000}
                  value={Number.isFinite(repeat) ? repeat : ''}
                  onChange={(e) => count(e.target.valueAsNumber)}
               />
            </label>
         </div>
         {creature && (
            <>
               <label className="row">
                  <input
                     type="checkbox"
                     className="switch"
                     checked={near}
                     onChange={(e) => player(e.target.checked)}
                  />
                  Jugador presente
               </label>
               {near && (
                  <>
                     <label>
                        Distancia en bloques
                        <input
                           type="number"
                           min={0}
                           max={1024}
                           step="any"
                           value={Number.isFinite(distance) ? distance : ''}
                           onChange={(e) => move(e.target.valueAsNumber)}
                        />
                     </label>
                     <label className="row">
                        <input
                           type="checkbox"
                           className="switch"
                           checked={visible}
                           onChange={(e) => sight(e.target.checked)}
                        />
                        En línea de visión
                     </label>
                  </>
               )}
            </>
         )}
         {use && (
            <label>
               Mano principal (vacía o una unidad)
               <input
                  placeholder="minecraft:sugar_cane"
                  value={held === 'empty' ? '' : held}
                  onChange={(e) => hold(e.target.value)}
               />
            </label>
         )}
         {event === 'inventoryTick' && (
            <label className="row">
               <input
                  className="switch"
                  type="checkbox"
                  checked={selected}
                  onChange={(e) => select(e.target.checked)}
               />
               Ranura seleccionada
            </label>
         )}
         {use && kind === 'block' && !!addresses.length && (
            <label>
               Punto de contacto
               <Select label="Punto de contacto" value={hit} change={aim}>
                  <option value="">Otro punto</option>
                  {addresses.map((p) => (
                     <option key={p.id} value={p.id}>
                        {p.id} · {p.face} ({p.u}, {p.v})
                     </option>
                  ))}
               </Select>
            </label>
         )}
         <p>
            20 ticks equivalen a un segundo de juego. Las solicitudes de movimiento, daño, curación
            y animación se muestran sin simular la física.
         </p>
         {!!addresses.length && creature && (
            <p>
               El color responde al evento de la criatura. No se puede apuntar a un píxel de su
               textura.
            </p>
         )}
         {!input.success && (
            <span role="alert" className="error">
               Revisa las repeticiones (1 a 2000), la distancia (0 a 1024) y el formato del
               artículo.
            </span>
         )}
         <div className="row">
            <button
               className="btn primary grow"
               disabled={!input.success}
               onClick={() => {
                  if (input.success)
                     show(
                        runEvent(program, result?.state ?? initialState(program, kind), input.data)
                     );
               }}
            >
               <Play size={16} />
               Aplicar evento
            </button>
            <button className="btn" disabled={!result} onClick={() => show()}>
               <RotateCcw size={16} />
               Reiniciar
            </button>
         </div>
         {result && (
            <div aria-live="polite" className="behavior-result">
               <strong>{applied.length ? 'Reglas ejecutadas' : 'Ninguna regla se ejecutó'}</strong>
               {applied.map(([name, n]) => (
                  <p key={name}>
                     {name} × {n}
                  </p>
               ))}
               <strong>
                  {result.changes.length ? 'Cambios de estado' : 'Sin cambios de estado'}
               </strong>
               {result.changes.map((c) => (
                  <p key={c.key}>
                     {c.key} · {String(c.before)} → {String(c.after)}
                  </p>
               ))}
               {!!effects.length && <strong>Solicitudes</strong>}
               {effects.map(([name, n]) => (
                  <p key={name}>
                     {name} × {n}
                  </p>
               ))}
            </div>
         )}
         <details>
            <summary>Estado de la prueba</summary>
            {Object.entries(result?.state ?? initialState(program, kind)).map(([key, value]) => (
               <p key={key}>
                  {key} · {String(value)}
               </p>
            ))}
         </details>
      </section>
   );
}
