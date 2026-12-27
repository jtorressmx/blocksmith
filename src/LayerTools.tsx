import { BookOpen, ChevronUp, Grid3x3, Layers, Minus, Plus, RotateCcw } from 'lucide-react';
import { useId } from 'react';

import './layer-tools.css';

/** Group the grid, height cutoff and construction guide in one floating toolbar.
 * @param props Layer settings and navigation.
 * @param props.grid Whether the floor grid is visible.
 * @param props.toggleGrid Switch grid visibility without arguments.
 * @param props.bottom Lowest occupied Y coordinate.
 * @param props.top Highest occupied Y coordinate.
 * @param props.layer Current inclusive height cutoff.
 * @param props.change Set the cutoff to the supplied Y coordinate.
 * @param props.openGuide Open the step-by-step guide without arguments.
 * @returns View toggles and a dismissible height control with one-block increments.
 */
export function LayerTools({
   grid,
   toggleGrid,
   bottom,
   top,
   layer,
   change,
   openGuide,
}: {
   grid: boolean;
   toggleGrid: () => void;
   bottom: number;
   top: number;
   layer: number;
   change: (height: number) => void;
   openGuide: () => void;
}) {
   const id = useId();
   return (
      <div className="layers float row" role="group" aria-label="Cuadrícula y capas">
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
            disabled={bottom === top}
            data-clipped={layer < top}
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
               <strong className="grow">Capa superior</strong>
               <span>Y {layer}</span>
               <button
                  title="Mostrar todas las capas"
                  aria-label="Mostrar todas las capas"
                  disabled={layer === top}
                  onClick={() => change(top)}
               >
                  <RotateCcw size={16} />
               </button>
            </div>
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
         </div>
         <button className="open-guide" onClick={openGuide}>
            <BookOpen size={17} />
            Guía por capas
         </button>
      </div>
   );
}
