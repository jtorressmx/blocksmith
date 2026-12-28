import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { type ReactNode, useContext, useMemo, useState } from 'react';

import type { Build, Point, Zone } from '../../shared/types.ts';
import { blockLabel, BlockNames } from '../blockNames.ts';
import { Select } from '../Controls.tsx';
import { Swatch } from '../Swatch.tsx';
import { number } from '../workspace.ts';
import { guideVersion, progress, sections } from './levels.ts';
import { Plan } from './Plan.tsx';
import './guide.css';

/** Follow occupied heights without modifying the source structure.
 * @param props Guide context.
 * @param props.mapAction Map launcher or active coordinate selection controls.
 * @param props.build Nonempty project snapshot.
 * @param props.context Full project for the faded layer outside a selected zone.
 * @param props.cut Optional viewer cutoff to open at the highest visible occupied layer.
 * @param props.zones Distinct navigation scopes measured against the full project.
 * @param props.zone Optional isolated zone with its own instructions and progress.
 * @param props.visit Switches to the selected zone or the full map when passed undefined.
 * @param props.target Optional destination column and desired height.
 * @param props.pick Receives the selected cell when choosing a map coordinate.
 * @returns Interactive plans, filters for required items and included parts, and local progress.
 */
export function Guide({
   mapAction,
   build,
   context,
   cut,
   zones,
   zone,
   visit,
   target,
   pick,
}: {
   mapAction: ReactNode;
   build: Build;
   context?: Build;
   cut?: number;
   zones: Zone[];
   zone?: Zone;
   visit: (zone?: Zone) => void;
   target?: Point;
   pick?: (at: Point) => void;
}) {
   const grid = useMemo(
      () => ({ ...sections(build), context: context && sections(context) }),
      [build, context]
   );
   const { levels, heights } = grid;
   const key = 'guide:' + build.id + (zone ? ':zone:' + zone.id : '');
   const revision = useMemo(() => guideVersion(build, zone), [build, zone]);
   const [done, set] = useState(() => progress(key, levels, revision));
   const [index, choose] = useState(() => {
      if (target)
         return heights.reduce(
            (best, y, i) =>
               Math.abs(y - target[1]) < Math.abs(heights[best] - target[1]) ? i : best,
            0
         );
      return Math.max(
         0,
         cut === undefined
            ? heights.findIndex((y) => !done.has(y))
            : heights.findLastIndex((y) => y <= cut)
      );
   });
   const [highlight, filter] = useState('');
   const titles = useContext(BlockNames);
   const [error, fail] = useState(false);
   const height = heights[index];
   const sea = build.layers?.seaLevel;
   const level = levels.get(height);
   /** Move to the chosen occupied height and clear the previous filter.
    * @param next Index in the ascending height list.
    * @returns Nothing.
    */
   function go(next: number) {
      choose(next);
      filter('');
   }
   /** Mark the current layer and advance once, or reopen it without moving. No inputs.
    * @returns Nothing. Progress remains in memory if local storage fails.
    */
   function mark() {
      const updated = new Set(done);
      if (!updated.delete(height)) {
         updated.add(height);
         if (index + 1 < heights.length) go(index + 1);
      }
      set(updated);
      try {
         localStorage.setItem(key, JSON.stringify({ revision, heights: [...updated] }));
         fail(false);
      } catch {
         fail(true);
      }
   }
   if (!level) return null;
   return (
      <section className="guide">
         <Plan
            build={build}
            context={context}
            grid={grid}
            height={height}
            highlight={highlight}
            target={target}
            pick={pick}
         />
         <aside>
            <div className="steps stack">
               <div className="row">
                  <h2 className="grow">Guía por capas</h2>
                  {mapAction}
               </div>
               {!!zones.length && !pick && (
                  <Select
                     label="Zona de construcción"
                     value={zone?.id ?? ''}
                     change={(id) => visit(zones.find((item) => item.id === id))}
                  >
                     <option value="">Mapa completo</option>
                     {zones.map((item) => (
                        <option key={item.id} value={item.id}>
                           {item.name}
                        </option>
                     ))}
                  </Select>
               )}
               <div className="row">
                  <span className="grow muted">
                     {number(done.size)} de {number(heights.length)} completadas
                  </span>
                  <strong>{Math.round((done.size * 100) / heights.length)}%</strong>
               </div>
               <progress
                  value={done.size}
                  max={heights.length}
                  aria-label="Progreso de construcción"
               />
               <div className="row level">
                  <button
                     className="btn"
                     aria-label="Capa anterior"
                     disabled={!index}
                     onClick={() => go(index - 1)}
                  >
                     <ChevronLeft size={18} />
                  </button>
                  <strong className="grow" aria-live="polite">
                     Capa Y {height}
                     {sea !== undefined && (
                        <span className="muted">
                           {height === sea
                              ? 'Nivel del mar'
                              : height < sea
                                ? 'Bajo el nivel del mar'
                                : 'Sobre el nivel del mar'}
                        </span>
                     )}
                  </strong>
                  <button
                     className="btn"
                     aria-label="Capa siguiente"
                     disabled={index === heights.length - 1}
                     onClick={() => go(index + 1)}
                  >
                     <ChevronRight size={18} />
                  </button>
               </div>
               <input
                  type="range"
                  aria-label="Capa de la guía"
                  aria-valuetext={'Y ' + height}
                  value={index}
                  min={0}
                  max={heights.length - 1}
                  onChange={(e) => go(e.target.valueAsNumber)}
               />
               <button
                  className={'btn ' + (done.has(height) ? '' : 'primary')}
                  aria-pressed={done.has(height)}
                  disabled={!!pick}
                  onClick={mark}
               >
                  <Check size={17} />
                  {done.has(height) ? 'Capa completada' : 'Marcar como completada'}
               </button>
               {error && <p className="error">No se pudo guardar el progreso en este navegador.</p>}
            </div>
            <div className="supplies">
               <div className="row">
                  <h3 className="grow">Materiales</h3>
                  <span className="muted">
                     {number(level.cells.size)} {level.cells.size === 1 ? 'bloque' : 'bloques'}
                  </span>
               </div>
               {[...level.counts]
                  .sort((a, b) => b[1] - a[1])
                  .map(([id, qty]) => (
                     <button
                        className="row"
                        key={id}
                        title={'Resaltar ' + blockLabel(titles, id)}
                        aria-pressed={highlight === id}
                        onClick={() => filter(highlight === id ? '' : id)}
                     >
                        <Swatch build={build} state={id} />
                        <bdi className="grow">{blockLabel(titles, id)}</bdi>
                        {qty ? (
                           <strong>{number(qty)}</strong>
                        ) : (
                           <span className="muted">Incluido</span>
                        )}
                     </button>
                  ))}
            </div>
         </aside>
      </section>
   );
}
