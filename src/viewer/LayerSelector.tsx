import { ChevronLeft, ChevronRight, Layers, Waves } from 'lucide-react';
import { type CSSProperties, type KeyboardEvent, useId, useState } from 'react';

import { number } from '@/app/workspace.ts';
import './layer-selector.css';

/** Navigate selectable layers from the base with a one-based field and a slider.
 * @param props Layer controls for the guide or the 3D viewer.
 * @param props.index Zero-based position in ascending selectable heights.
 * @param props.total Number of selectable heights, at least one.
 * @param props.worldY Display coordinate after applying the project placement.
 * @param props.sea Optional world reference for the height tooltip.
 * @param props.seaIndex Selectable index at sea level, when the range includes that height.
 * @param props.name Accessible name describing what the slider changes.
 * @param props.go Receives a zero-based selection within the occupied range.
 * @returns Layer navigation controls and the matching world height.
 */
export function LayerSelector({
   index,
   total,
   worldY,
   sea,
   seaIndex,
   name,
   go,
}: {
   index: number;
   total: number;
   worldY: number;
   sea?: number;
   seaIndex?: number;
   name: string;
   go: (index: number) => void;
}) {
   const [draft, edit] = useState<string>();
   const error = useId();
   const invalid =
      draft !== undefined &&
      (!Number.isInteger(Number(draft)) || Number(draft) < 1 || Number(draft) > total);
   const label = 'Capa ' + (index + 1) + ' de ' + total + ', Y ' + worldY;
   const track: CSSProperties & { '--level': string } = {
      '--level': (index * 100) / Math.max(1, total - 1) + '%',
   };
   /** Step to the next selectable height even when a field or the slider owns focus.
    * @param event Keyboard input inside either layer control.
    * @returns Nothing. A pending edit is discarded when stepping.
    */
   function step(event: KeyboardEvent<HTMLInputElement>) {
      if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key !== 'PageDown' && event.key !== 'PageUp') return;
      event.preventDefault();
      edit(undefined);
      go(Math.max(0, Math.min(total - 1, index + (event.key === 'PageUp' ? 1 : -1))));
   }
   return (
      <>
         <div className="layer-title row">
            <label className="row">
               Capa
               <input
                  type="number"
                  aria-label="Número de capa"
                  aria-invalid={invalid}
                  aria-describedby={invalid ? error : undefined}
                  min={1}
                  max={total}
                  value={draft ?? index + 1}
                  onFocus={(event) => event.currentTarget.select()}
                  onChange={(event) => edit(event.target.value)}
                  onBlur={() => {
                     if (draft !== undefined && !invalid) go(Number(draft) - 1);
                     edit(undefined);
                  }}
                  onKeyDown={(event) => {
                     if (event.key === 'Escape' && draft !== undefined) {
                        event.preventDefault();
                        edit(undefined);
                        event.currentTarget.select();
                     } else if (event.key === 'Enter' && !invalid) event.currentTarget.blur();
                     else step(event);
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
         {invalid && (
            <p id={error} role="status" className="error">
               Elige una capa entre 1 y {total}.
            </p>
         )}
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
               aria-label={name}
               aria-valuetext={label}
               style={track}
               value={index + 1}
               min={1}
               max={total}
               disabled={total === 1}
               onKeyDown={step}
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
         {seaIndex !== undefined && seaIndex >= 0 && (
            <div className="row">
               <button
                  className="btn"
                  aria-pressed={index === seaIndex}
                  onClick={() => {
                     edit(undefined);
                     go(seaIndex);
                  }}
               >
                  <Waves size={16} />
                  Nivel del mar
               </button>
            </div>
         )}
      </>
   );
}
