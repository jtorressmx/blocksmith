import { ChevronUp, Grid3x3, Layers, Minus, Plus, RotateCcw, Waves } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';

import './layer-tools.css';

/** Group the map, grid and height cutoff in one floating toolbar.
 * @param props Layer settings.
 * @param props.mapAction Map launcher or active coordinate selection controls.
 * @param props.grid Whether the floor grid is visible.
 * @param props.toggleGrid Switch grid visibility without arguments.
 * @param props.bottom Lowest occupied Y coordinate.
 * @param props.top Highest occupied Y coordinate.
 * @param props.selected Selected inventory height, including the top layer, or undefined for all.
 * @param props.seaLevel Absolute terrain reference, absent for local schematics.
 * @param props.change Receives a height or undefined to restore the complete inventory.
 * @returns View toggles and a dismissible height control with one-block increments.
 */
export function LayerTools({
   mapAction,
   grid,
   toggleGrid,
   bottom,
   top,
   selected,
   seaLevel,
   change,
}: {
   mapAction: ReactNode;
   grid: boolean;
   toggleGrid: () => void;
   bottom: number;
   top: number;
   selected?: number;
   seaLevel?: number;
   change: (height: number | undefined) => void;
}) {
   const id = useId();
   const layer = selected ?? top;
   const [draft, edit] = useState<string>();
   const invalid =
      draft !== undefined &&
      (!/^-?\d+$/.test(draft) || Number(draft) < bottom || Number(draft) > top);

   /** Commit a typed inclusive cutoff when it belongs to the occupied range. No inputs.
    * @returns Nothing. Discards uncommitted text after validation.
    */
   function commit() {
      if (draft !== undefined && !invalid) change(Number(draft));
      edit(undefined);
   }

   return (
      <div className="layers float row" role="group" aria-label="Mapa, cuadrícula y capas">
         {mapAction}
         <button
            title="Cuadrícula"
            aria-label="Cuadrícula"
            aria-pressed={grid}
            onClick={toggleGrid}
         >
            <Grid3x3 size={18} />
         </button>
         <button
            className="layer-trigger"
            title="Ajustar la capa superior visible"
            disabled={bottom === top && selected === undefined}
            data-clipped={selected !== undefined}
            popoverTarget={id}
         >
            <Layers size={17} />
            Capa Y {layer}
            {bottom !== top && <ChevronUp size={16} />}
         </button>
         <div
            className="layer-slice float"
            id={id}
            popover="auto"
            role="group"
            aria-label="Corte por altura"
         >
            <div className="row">
               <label className="row grow" htmlFor={id + '-height'}>
                  <strong className="grow">Capa superior</strong>
                  Y
                  <input
                     id={id + '-height'}
                     type="number"
                     min={bottom}
                     max={top}
                     value={draft ?? layer}
                     aria-invalid={invalid}
                     aria-describedby={invalid ? id + '-error' : undefined}
                     onFocus={(event) => event.currentTarget.select()}
                     onChange={(event) => edit(event.currentTarget.value)}
                     onBlur={commit}
                     onKeyDown={(event) => {
                        if (event.key === 'Enter' && !invalid) event.currentTarget.blur();
                        if (event.key === 'Escape') {
                           event.preventDefault();
                           edit(undefined);
                        }
                     }}
                  />
               </label>
               <button
                  title="Mostrar todas las capas"
                  aria-label="Mostrar todas las capas"
                  disabled={selected === undefined}
                  onClick={() => change(undefined)}
               >
                  <RotateCcw size={16} />
               </button>
            </div>
            {invalid && (
               <p className="error" id={id + '-error'} role="alert">
                  Elige una capa entera entre {bottom} y {top}.
               </p>
            )}
            <div className="row">
               <button
                  aria-label="Bajar una capa"
                  disabled={layer === bottom}
                  onClick={() => change(layer - 1)}
               >
                  <Minus size={17} />
               </button>
               <input
                  className="grow"
                  aria-label="Capa superior visible"
                  aria-valuetext={'Y ' + layer}
                  type="range"
                  min={bottom}
                  max={top}
                  value={layer}
                  onChange={(event) => change(event.target.valueAsNumber)}
               />
               <button
                  aria-label="Subir una capa"
                  disabled={layer === top}
                  onClick={() => change(layer + 1)}
               >
                  <Plus size={17} />
               </button>
            </div>
            <div className="row layer-shortcuts">
               <button title="Ver la primera capa" onClick={() => change(bottom)}>
                  Y {bottom}
               </button>
               {seaLevel !== undefined &&
                  (seaLevel >= bottom && seaLevel <= top ? (
                     <button
                        title="Cortar al nivel del mar"
                        aria-pressed={layer === seaLevel}
                        onClick={() => change(seaLevel)}
                     >
                        <Waves size={16} />
                        Nivel del mar · Y {seaLevel}
                     </button>
                  ) : (
                     <span className="muted">Nivel del mar · Y {seaLevel}</span>
                  ))}
               <button title="Ver la última capa" onClick={() => change(top)}>
                  Y {top}
               </button>
            </div>
         </div>
      </div>
   );
}
