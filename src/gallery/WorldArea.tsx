import {
   ArrowDown,
   ArrowLeft,
   ArrowRight,
   ArrowUp,
   Crosshair,
   LocateFixed,
   Map as MapIcon,
   Plus,
   RefreshCw,
} from 'lucide-react';
import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react';

import {
   maxRadius,
   selectedTarget,
   terrainWidth,
   type WorldInfo,
   type WorldSelection,
} from '@shared/overworld.ts';
import { Select } from '@/components/Controls.tsx';
import type { Tile, useWorldArea } from './useWorldArea.ts';
import './world-area.css';

/** Choose a square half-width in chunks with explicit block dimensions.
 * @param props Radius control state.
 * @param props.value Current radius.
 * @param props.change Update the selected radius.
 * @returns Labeled native select using the shared terrain limits.
 */
export function Radius({ value, change }: { value: number; change: (radius: number) => void }) {
   return (
      <label>
         Radio de carga
         <Select label="Radio de carga" value={String(value)} change={(v) => change(Number(v))}>
            {Array.from({ length: maxRadius }, (_, i) => {
               const radius = i + 1;
               const width = terrainWidth({ radius });
               return (
                  <option value={radius} key={radius}>
                     {radius} {radius === 1 ? 'chunk' : 'chunks'} · {width} × {width} bloques
                  </option>
               );
            })}
         </Select>
      </label>
   );
}

const arrows = {
   ArrowLeft: [-1, 0],
   ArrowRight: [1, 0],
   ArrowUp: [0, -1],
   ArrowDown: [0, 1],
};
const filters = [
   ['all', 'Todos'],
   ['saved', 'Solo guardados'],
   ['none', 'Ninguno'],
] as const;
type Drag = {
   id: number;
   x: number;
   z: number;
   left: number;
   top: number;
   step: number;
   moved: boolean;
};

/** Describe one absolute chunk for keyboard users and the pointer readout.
 * @param tile Current cell in the selectable grid.
 * @returns Position, source and load status.
 */
function describe(tile: Tile) {
   return (
      'Chunk ' +
      tile.x +
      ', ' +
      tile.z +
      ' · ' +
      (tile.saved
         ? 'Guardado'
         : tile.prepared
           ? 'Ya generado'
           : tile.included
             ? 'Por generar'
             : 'Sin guardar') +
      (tile.included ? '' : ' · Excluido')
   );
}

/** Pan over a buffered map and independently toggle the visible project chunks.
 * @param props Selected world and controls.
 * @param props.info Metadata for the initial center and validation.
 * @param props.target Absolute center and load radius.
 * @param props.result Window and selection produced by useWorldArea.
 * @param props.move Callback receiving X and Z block coordinates after navigation.
 * @returns Interactive north-up picker, quick selection and exact counts.
 */
export function WorldArea({
   info,
   target,
   result,
   move,
}: {
   info: WorldInfo;
   target?: WorldSelection;
   result: ReturnType<typeof useWorldArea>;
   move: (x: number, z: number) => void;
}) {
   const { map, west, north, side, tiles, ready, generate, chunks, mode, preset, toggle } = result;
   const error = info.issue ?? result.error;
   const drag = useRef<Drag | null>(null);
   const [moving, setMoving] = useState(false);
   const [hover, setHover] = useState<number>();
   const focused = hover === undefined ? undefined : tiles[hover];
   const marker = target && selectedTarget(target.x, target.z, chunks);
   const span = side + 2;
   const size = 100 / span;
   const limit = Math.min(32736, 32768 - side * 8);
   /** Keep navigation inside the supported coordinate range.
    * @param x Absolute X coordinate.
    * @param z Absolute Z coordinate.
    * @returns Nothing.
    */
   function center(x: number, z: number) {
      move(Math.min(limit, Math.max(-limit, x)), Math.min(limit, Math.max(-limit, z)));
   }
   /** Move the map continuously while crossing chunk boundaries in whole steps.
    * @param event Captured mouse, pen or touch position relative to the initial press.
    * @returns Nothing.
    */
   function pan(event: PointerEvent<HTMLDivElement>) {
      const d = drag.current;
      if (!d || event.pointerId !== d.id) return;
      const dx = event.clientX - d.left,
         dz = event.clientY - d.top;
      if (!d.moved && Math.hypot(dx, dz) < 5) return;
      d.moved = true;
      setMoving(true);
      const cx = Math.round(dx / d.step),
         cz = Math.round(dz / d.step);
      center(d.x - cx * 16, d.z - cz * 16);
      event.currentTarget.style.setProperty('--pan-x', dx - cx * d.step + 'px');
      event.currentTarget.style.setProperty('--pan-z', dz - cz * d.step + 'px');
   }
   /** Snap the view to the nearest chunk and release the gesture.
    * @param event Pointer release or cancellation.
    * @returns Nothing.
    */
   function finish(event: PointerEvent<HTMLDivElement>) {
      if (event.pointerId !== drag.current?.id) return;
      event.currentTarget.style.removeProperty('--pan-x');
      event.currentTarget.style.removeProperty('--pan-z');
      setMoving(false);
      setHover(undefined);
      drag.current.id = -1;
   }
   /** Use the arrow keys to translate the selected area in single-chunk steps.
    * @param event Key pressed within the map.
    * @returns Nothing.
    */
   function navigate(event: KeyboardEvent<HTMLDivElement>) {
      if (!target || !Object.hasOwn(arrows, event.key)) return;
      const [dx, dz] = arrows[event.key as keyof typeof arrows];
      event.preventDefault();
      center(target.x + dx * 16, target.z + dz * 16);
   }
   return (
      <section className="area-preview" aria-label="Selección de chunks">
         <div className="row area-heading">
            <strong className="grow">Selecciona el terreno</strong>
            <button
               type="button"
               className="icon"
               aria-label="Volver a leer los chunks guardados"
               title="Volver a leer los chunks guardados"
               disabled={!target || result.pending}
               onClick={result.reload}
            >
               <RefreshCw size={17} className={result.pending ? 'spin' : undefined} />
            </button>
            <button
               type="button"
               className="icon"
               aria-label="Volver al centro inicial"
               title="Volver al centro inicial"
               onClick={() => center(...info.spawn)}
            >
               <LocateFixed size={17} />
            </button>
         </div>
         <div
            className={'area-map' + (moving ? ' dragging' : '')}
            role="group"
            aria-label="Mapa de chunks. Arrastra o usa las flechas para moverlo."
            aria-busy={result.pending}
            onKeyDown={navigate}
            onPointerDown={(event) => {
               if (!target || !event.isPrimary || event.button !== 0) return;
               const el = event.target instanceof Element ? event.target : event.currentTarget;
               el.setPointerCapture(event.pointerId);
               drag.current = {
                  id: event.pointerId,
                  x: target.x,
                  z: target.z,
                  left: event.clientX,
                  top: event.clientY,
                  step: event.currentTarget.getBoundingClientRect().width / span,
                  moved: false,
               };
            }}
            onPointerMove={pan}
            onPointerUp={finish}
            onPointerCancel={finish}
            onLostPointerCapture={finish}
            onPointerLeave={() => setHover(undefined)}
         >
            {map && target ? (
               <div className="area-plane">
                  <img
                     src={'data:image/png;base64,' + map.image}
                     alt=""
                     draggable={false}
                     style={{
                        width: (map.width / 16) * size + '%',
                        left: (map.x / 16 - west + 1) * size + '%',
                        top: (map.z / 16 - north + 1) * size + '%',
                     }}
                  />
                  {ready && (
                     <div
                        className="area-box"
                        style={{
                           inset: size + '%',
                           gridTemplateColumns: 'repeat(' + side + ',1fr)',
                        }}
                     >
                        {tiles.map((tile, i) => (
                           <button
                              key={i}
                              type="button"
                              className="area-cell"
                              aria-label={describe(tile)}
                              aria-pressed={tile.included}
                              onFocus={() => setHover(i)}
                              onBlur={() => setHover(undefined)}
                              onPointerEnter={() => setHover(i)}
                              onClick={(event) => {
                                 if (!event.detail || !drag.current?.moved) toggle(tile);
                              }}
                           >
                              {!tile.included && <Plus size={16} />}
                           </button>
                        ))}
                        {marker && (
                           <Crosshair
                              className="area-pin"
                              size={18}
                              style={{
                                 left: (100 * (marker[0] - west * 16 + 0.5)) / (16 * side) + '%',
                                 top: (100 * (marker[1] - north * 16 + 0.5)) / (16 * side) + '%',
                              }}
                           />
                        )}
                     </div>
                  )}
               </div>
            ) : (
               <div className="area-empty muted" role="status">
                  <MapIcon size={30} />
                  <p className={error ? 'error' : undefined}>
                     {error ?? (target ? 'Leyendo terreno…' : 'Revisa las coordenadas y el radio.')}
                  </p>
               </div>
            )}
            {map && !ready && <div className="area-wait">Leyendo terreno…</div>}
            {map && (
               <span className="area-north">
                  <ArrowUp size={15} />N
               </span>
            )}
            {target && map && (
               <div className="area-pan">
                  {(
                     [
                        ['Oeste', -1, 0, ArrowLeft],
                        ['Norte', 0, -1, ArrowUp],
                        ['Sur', 0, 1, ArrowDown],
                        ['Este', 1, 0, ArrowRight],
                     ] as const
                  ).map(([name, x, z, Icon]) => (
                     <button
                        key={name}
                        className={'area-' + name}
                        aria-label={'Mover al ' + name}
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => center(target.x + x * 16, target.z + z * 16)}
                     >
                        <Icon size={17} />
                     </button>
                  ))}
               </div>
            )}
         </div>
         <p className="muted area-help">
            {!moving && focused
               ? describe(focused)
               : 'Arrastra para moverte. Pulsa para elegir chunks.'}
         </p>
         <div className="area-filters" role="group" aria-label="Selección rápida">
            {filters.map(([value, label]) => (
               <button
                  key={value}
                  type="button"
                  className="btn"
                  aria-pressed={mode === value}
                  disabled={!ready}
                  onClick={() => preset(value)}
               >
                  {label}
               </button>
            ))}
         </div>
         <div className="area-legend" role="status">
            <span>
               <i className="area-saved" />
               {ready ? chunks.length - generate : '…'}{' '}
               {result.prepared
                  ? chunks.length - generate === 1
                     ? 'listo'
                     : 'listos'
                  : ready && chunks.length - generate === 1
                    ? 'guardado'
                    : 'guardados'}
            </span>
            <span>
               <i className="area-hatch" />
               {ready ? generate : '…'} por generar
            </span>
            <span>
               <i className="area-off" />
               {ready ? tiles.length - chunks.length : '…'} fuera
            </span>
         </div>
         {generate > 0 && !map?.canGenerate && (
            <p className="error">
               Elige «Solo guardados»
               {info.edition === 'bedrock'
                  ? ' o instala el servidor de Bedrock en Ajustes → Librería'
                  : ''}
               .
            </p>
         )}
      </section>
   );
}
