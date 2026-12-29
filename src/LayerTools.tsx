import { Minus, Plus, RotateCcw } from 'lucide-react';
import { useId, useState } from 'react';

import './layer-tools.css';

export type LayerSelection = {
   bottom: number;
   top: number;
   selected?: number;
   change: (height: number | undefined) => void;
};

/** Select one height or all layers in the material list.
 * @param props Layer selection and presentation.
 * @param props.bottom Lowest available height.
 * @param props.top Highest available height.
 * @param props.selected Active height, omitted for the entire model.
 * @param props.change Receives a height or undefined to show all layers.
 * @returns A height field, a reset button and a slider with one-block steps.
 */
export function LayerSelector({ bottom, top, selected, change }: LayerSelection) {
   const id = useId();
   const max = top + 1;
   const position = selected ?? max;
   const all = position > top;
   const [draft, edit] = useState<string>();
   const invalid =
      draft !== undefined &&
      (!/^-?\d+$/.test(draft) || Number(draft) < bottom || Number(draft) > top);

   /** Commit a typed height when it belongs to the occupied range. No inputs.
    * @returns Nothing. Discards uncommitted text after validation.
    */
   function commit() {
      if (draft !== undefined && !invalid) change(Number(draft));
      edit(undefined);
   }

   /** Select a height or restore all materials at the last slider stop.
    * @param value Slider position between the bottom and the final stop.
    * @returns Nothing.
    */
   function select(value: number) {
      change(value > top ? undefined : value);
   }

   return (
      <div className="layer-selector inventory-selector">
         <div className="row">
            <label className="row grow" htmlFor={id + '-height'}>
               <strong className="grow">Capa</strong>
               {(!all || draft !== undefined) && 'Y'}
               <input
                  id={id + '-height'}
                  type="number"
                  min={bottom}
                  max={top}
                  value={draft ?? (all ? '' : position)}
                  placeholder={all && draft === undefined ? 'Todas' : undefined}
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
               disabled={position === bottom}
               onClick={() => select(position - 1)}
            >
               <Minus size={17} />
            </button>
            <input
               className="grow"
               aria-label="Capa de materiales"
               aria-valuetext={all ? 'Todas las capas' : 'Y ' + position}
               type="range"
               min={bottom}
               max={max}
               value={position}
               onChange={(event) => select(event.target.valueAsNumber)}
            />
            <button
               aria-label={position === top ? 'Ver todas las capas' : 'Subir una capa'}
               disabled={position === max}
               onClick={() => select(position + 1)}
            >
               <Plus size={17} />
            </button>
         </div>
      </div>
   );
}
