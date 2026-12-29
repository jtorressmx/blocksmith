import { Check, ChevronLeft, ChevronRight, Layers, Undo2 } from 'lucide-react';
import {
   type CSSProperties,
   useContext,
   useEffect,
   useEffectEvent,
   useMemo,
   useState,
} from 'react';

import type { Build, Point, Zone } from '../../shared/types.ts';
import { blockLabel, BlockNames } from '../blockNames.ts';
import { SearchBox } from '../Controls.tsx';
import { filterMaterials } from '../inventory.ts';
import { Swatch } from '../Swatch.tsx';
import { number } from '../workspace.ts';
import { guideVersion, type Level, progress, sections } from './levels.ts';
import type { Direction } from './placement.ts';
import { Plan } from './Plan.tsx';
import './guide.css';

/** Browse the current layer's materials and isolate a block type on the plan.
 * @param props Current layer inventory.
 * @param props.build Snapshot used to resolve block previews.
 * @param props.level Indexed cells and item counts for one height.
 * @param props.highlight Active block identifier or an empty string.
 * @param props.filter Receives the identifier to isolate, or an empty string to clear it.
 * @returns A searchable list of required items and generated parts.
 */
function Supplies({
   build,
   level,
   highlight,
   filter,
}: {
   build: Build;
   level: Level;
   highlight: string;
   filter: (id: string) => void;
}) {
   const [query, search] = useState('');
   const titles = useContext(BlockNames);
   const rows = useMemo(() => [...level.counts].sort((a, b) => b[1] - a[1]), [level]);
   const matches = filterMaterials(rows, titles, query);
   return (
      <section
         className="supplies"
         aria-label="Materiales de la capa"
         onKeyDown={(event) => {
            if (
               event.key === 'Escape' &&
               !highlight &&
               query &&
               event.target instanceof HTMLInputElement
            ) {
               event.preventDefault();
               search('');
            }
         }}
      >
         <div className="row">
            <h2 className="grow">Materiales</h2>
            <span className="muted">
               {number(level.cells.size)} {level.cells.size === 1 ? 'bloque' : 'bloques'}
            </span>
         </div>
         <SearchBox
            label="Buscar materiales..."
            value={query}
            change={(value) => {
               if (highlight) filter('');
               search(value);
            }}
         />
         <div className="supply-list">
            {!matches.length && (
               <p className="muted" role="status">
                  Sin resultados
               </p>
            )}
            {matches.map(([id, qty]) => {
               const label = blockLabel(titles, id);
               const active = highlight === id;
               return (
                  <button
                     className="row"
                     key={id}
                     title={(active ? 'Dejar de resaltar ' : 'Resaltar ') + label}
                     aria-pressed={active}
                     onClick={() => filter(active ? '' : id)}
                  >
                     <Swatch build={build} state={id} />
                     <bdi className="grow">{label}</bdi>
                     {active && <Check size={16} aria-hidden="true" />}
                     {qty ? (
                        <strong>{number(qty)}</strong>
                     ) : (
                        <span className="muted">Incluido</span>
                     )}
                  </button>
               );
            })}
         </div>
      </section>
   );
}

/** Follow occupied heights without modifying the source structure.
 * @param props Guide context.
 * @param props.build Nonempty project snapshot.
 * @param props.offset Shared translation from the whole build to world coordinates.
 * @param props.direction Horizontal expansion from the marked base corner on the full plan.
 * @param props.context Full project for the faded layer outside a selected zone.
 * @param props.zone Optional isolated zone with its own instructions and progress.
 * @param props.target Optional destination column and desired height.
 * @param props.pick Receives the selected cell when choosing a map coordinate.
 * @returns Interactive plans, material filters and local progress by occupied height.
 */
export function Guide({
   build,
   offset,
   direction,
   context,
   zone,
   target,
   pick,
}: {
   build: Build;
   offset: Point;
   direction?: Direction;
   context?: Build;
   zone?: Zone;
   target?: Point;
   pick?: (at: Point) => void;
}) {
   const layers = useMemo(
      () => ({ ...sections(build), context: context && sections(context) }),
      [build, context]
   );
   const grid = useMemo(() => ({ ...layers, offset, direction }), [layers, offset, direction]);
   const { levels, heights } = grid;
   const key = 'guide:' + build.id + (zone ? ':zone:' + zone.id : '');
   const revision = useMemo(() => guideVersion(build, zone), [build, zone]);
   const [done, setDone] = useState(() => progress(key, levels, revision));
   const [index, choose] = useState(() => {
      if (target)
         return heights.reduce(
            (best, y, i) =>
               Math.abs(y - target[1]) < Math.abs(heights[best] - target[1]) ? i : best,
            0
         );
      return Math.max(
         0,
         heights.findIndex((y) => !done.has(y))
      );
   });
   const [highlight, filter] = useState('');
   const [draft, edit] = useState<string>();
   const [error, fail] = useState(false);
   const height = heights[index];
   const worldY = height + offset[1];
   const level = levels.get(height);
   const sea = build.layers?.seaLevel;
   const complete = done.has(height);
   const total = heights.length;
   const label = 'Capa ' + (index + 1) + ' de ' + total + ', Y ' + worldY;
   const track: CSSProperties & { '--level': string } = {
      '--level': (index * 100) / Math.max(1, total - 1) + '%',
   };
   /** Move to an occupied height, preserving the current selection at either limit.
    * @param next Zero-based index in the ascending height list.
    * @returns Nothing.
    */
   function go(next: number) {
      edit(undefined);
      if (!Number.isInteger(next) || next < 0 || next >= total || next === index) return;
      choose(next);
      filter('');
   }
   /** Mark the current layer and find the next pending one, or reopen it in place. No inputs.
    * @returns Nothing. Progress remains in memory if local storage fails.
    */
   function mark() {
      const updated = new Set(done);
      if (!updated.delete(height)) {
         updated.add(height);
         const next = heights.findIndex((y, i) => i > index && !updated.has(y));
         go(next < 0 ? heights.findIndex((y) => !updated.has(y)) : next);
      }
      setDone(updated);
      try {
         localStorage.setItem(key, JSON.stringify({ revision, heights: [...updated] }));
         fail(false);
      } catch {
         fail(true);
      }
   }
   /** Navigate the plan unless a field, map or popover owns the shortcut.
    * @param event Key pressed while the guide is open.
    * @returns Nothing. The viewer handles Escape when no filter is active.
    */
   const shortcut = useEffectEvent((event: KeyboardEvent) => {
      if (
         event.defaultPrevented ||
         event.isComposing ||
         event.ctrlKey ||
         event.altKey ||
         event.metaKey
      )
         return;
      if (event.key !== 'Escape' && event.key !== 'PageUp' && event.key !== 'PageDown') return;
      if (document.querySelector('dialog:modal, :popover-open')) return;
      if (event.key === 'Escape') {
         if (highlight && !pick) {
            event.preventDefault();
            filter('');
         }
         return;
      }
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)
         return;
      event.preventDefault();
      go(index + (event.key === 'PageUp' ? 1 : -1));
   });
   useEffect(() => {
      document.addEventListener('keydown', shortcut);
      return () => document.removeEventListener('keydown', shortcut);
   }, []);
   if (!level) return null;
   return (
      <section className="guide">
         <Plan
            build={build}
            context={context}
            grid={grid}
            height={height}
            highlight={highlight}
            clearHighlight={() => filter('')}
            target={target}
            pick={pick}
         />
         <aside aria-label="Construcción por capas">
            <div className="steps stack">
               <div className="layer-title row">
                  <label className="row">
                     Capa
                     <input
                        type="number"
                        aria-label="Número de capa"
                        min={1}
                        max={total}
                        value={draft ?? index + 1}
                        onFocus={(event) => event.currentTarget.select()}
                        onChange={(event) => edit(event.target.value)}
                        onBlur={(event) => go(event.currentTarget.valueAsNumber - 1)}
                        onKeyDown={(event) => {
                           if (event.key === 'Escape') {
                              event.preventDefault();
                              edit(undefined);
                              event.currentTarget.select();
                           } else if (event.key === 'Enter') event.currentTarget.blur();
                        }}
                     />
                  </label>
                  <span className="grow muted">de {number(total)}</span>
                  <span
                     className="layer-height row"
                     title={
                        sea === undefined
                           ? undefined
                           : worldY === sea
                             ? 'Nivel del mar'
                             : worldY < sea
                               ? 'Bajo el nivel del mar'
                               : 'Sobre el nivel del mar'
                     }
                  >
                     <Layers size={17} /> Y {worldY}
                  </span>
               </div>
               <div className="layer-slider row">
                  <button
                     className="icon"
                     title="Capa anterior (Av Pág)"
                     aria-label="Capa anterior"
                     aria-keyshortcuts="PageDown"
                     disabled={!index}
                     onClick={() => go(index - 1)}
                  >
                     <ChevronLeft size={20} />
                  </button>
                  <input
                     className="grow"
                     type="range"
                     aria-label="Capa de la guía"
                     aria-valuetext={label}
                     style={track}
                     value={index + 1}
                     min={1}
                     max={total}
                     disabled={total === 1}
                     onChange={(e) => go(e.target.valueAsNumber - 1)}
                  />
                  <button
                     className="icon"
                     title="Capa siguiente (Re Pág)"
                     aria-label="Capa siguiente"
                     aria-keyshortcuts="PageUp"
                     disabled={index === total - 1}
                     onClick={() => go(index + 1)}
                  >
                     <ChevronRight size={20} />
                  </button>
               </div>
               <button
                  className={complete ? 'btn' : 'btn primary'}
                  disabled={!!pick}
                  onClick={mark}
               >
                  {complete ? <Undo2 size={17} /> : <Check size={18} />}
                  {complete ? 'Reabrir capa' : 'Completar capa'}
               </button>
               {error && (
                  <p className="error">No se pudo guardar el progreso en este dispositivo.</p>
               )}
            </div>
            <Supplies
               key={height}
               build={build}
               level={level}
               highlight={highlight}
               filter={filter}
            />
            <div className="guide-progress stack">
               <div className="row" role="status">
                  <span className="grow">
                     {done.size === total
                        ? 'Guía completada'
                        : number(done.size) +
                          ' de ' +
                          number(total) +
                          (total === 1 ? ' capa completada' : ' capas completadas')}
                  </span>
                  <strong>{Math.floor((done.size * 100) / total)}%</strong>
               </div>
               <progress value={done.size} max={total} aria-label="Progreso de construcción" />
            </div>
         </aside>
      </section>
   );
}
