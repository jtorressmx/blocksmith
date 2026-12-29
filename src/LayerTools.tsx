import { Minus, Plus, RotateCcw } from 'lucide-react';
import { useId, useState } from 'react';

import './layer-tools.css';

export type LayerSelection = {
   bottom: number;
   top: number;
   selected?: number;
   change: (height: number | undefined) => void;
};

/** Number layers from one at the lowest Y coordinate and select one or all layers in the material list.
 * @param props Layer selection and presentation.
 * @param props.bottom Lowest available height.
 * @param props.top Highest available height.
 * @param props.selected Active height, omitted for the entire model.
 * @param props.change Receives a height or undefined to show all layers.
 * @returns A height field, a reset button and a slider with one-block steps.
 */
export function LayerSelector({ bottom, top, selected, change }: LayerSelection) {
   const id = useId();
   const count = top - bottom + 1;
   const max = count + 1;
   const all = selected === undefined;
   const position = all ? max : selected - bottom + 1;
   const [draft, edit] = useState<string>();
   const invalid =
      draft !== undefined && (!/^\d+$/.test(draft) || Number(draft) < 1 || Number(draft) > count);

   /** Commit a typed layer number when it belongs to the occupied range. No inputs.
    * @returns Nothing. Discards uncommitted text after validation.
    */
   function commit() {
      if (draft !== undefined && !invalid) select(Number(draft));
      edit(undefined);
   }

   /** Convert a layer number to world Y or restore all materials at the last slider stop.
    * @param value One-based layer number or the final stop for all layers.
    * @returns Nothing.
    */
   function select(value: number) {
      change(value > count ? undefined : bottom + value - 1);
   }

   return (
      <div className="layer-selector inventory-selector">
         <div className="row">
            <label className="row grow" htmlFor={id + '-height'}>
               <strong className="grow">Capa</strong>
               <input
                  id={id + '-height'}
                  type="number"
                  min={1}
                  max={count}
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
               Elige una capa entera entre 1 y {count}.
            </p>
         )}
         <div className="row">
            <button
               aria-label="Bajar una capa"
               disabled={position === 1}
               onClick={() => select(position - 1)}
            >
               <Minus size={17} />
            </button>
            <input
               className="grow"
               aria-label="Capa de materiales"
               aria-valuetext={all ? 'Todas las capas' : 'Capa ' + position}
               type="range"
               min={1}
               max={max}
               value={position}
               onChange={(event) => select(event.target.valueAsNumber)}
            />
            <button
               aria-label={position === count ? 'Ver todas las capas' : 'Subir una capa'}
               disabled={position === max}
               onClick={() => select(position + 1)}
            >
               <Plus size={17} />
            </button>
         </div>
      </div>
   );
}
