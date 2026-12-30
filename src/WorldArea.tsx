import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Crosshair, Map as MapIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
   maxRadius,
   terrainWidth,
   type WorldInfo,
   type WorldPreview,
   type WorldSelection,
} from '../shared/overworld.ts';
import { message, worldArea } from './client.ts';
import { Select } from './Controls.tsx';
import './world-area.css';

/** Debounce disk reads and prevent submitting an obsolete preview.
 * @param selection Current valid selection, or undefined while fields are incomplete.
 * @returns Preview, pending state or a recoverable source error for this selection only.
 */
export function useWorldArea(selection?: WorldSelection) {
   const [result, setResult] = useState<{ key: string; data?: WorldPreview; error?: string }>();
   const { save, version, x, z, radius } = selection ?? {};
   const key = JSON.stringify([version, save, x, z, radius]);
   useEffect(() => {
      if (!save || !version || x === undefined || z === undefined || !radius) return;
      const controller = new AbortController();
      const timer = setTimeout(() => {
         void worldArea({ save, version, x, z, radius }, controller.signal).then(
            (data) => {
               if (!controller.signal.aborted) setResult({ key, data });
            },
            (error: unknown) => {
               if (!controller.signal.aborted) setResult({ key, error: message(error) });
            }
         );
      }, 220);
      return () => {
         clearTimeout(timer);
         controller.abort();
      };
   }, [key, version, save, x, z, radius]);
   return result?.key === key ? result : undefined;
}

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

const directions = [
   ['Oeste', -1, 0, ArrowLeft],
   ['Norte', 0, -1, ArrowUp],
   ['Sur', 0, 1, ArrowDown],
   ['Este', 1, 0, ArrowRight],
] as const;

/** Render a north-up map of saved columns, keeping ungenerated chunks visibly distinct.
 * @param props Selected source and map interaction.
 * @param props.info Original version, spawn and supported generator.
 * @param props.target Valid position and radius, if entered.
 * @param props.result Preview matching the current inputs.
 * @param props.move Set a new absolute center.
 * @param props.release Generator version of the selected edition.
 * @returns Map controls, generation estimate and availability.
 */
export function WorldArea({
   info,
   target,
   result,
   move,
   release,
}: {
   info: WorldInfo;
   target?: WorldSelection;
   result: ReturnType<typeof useWorldArea>;
   move: (x: number, z: number) => void;
   release: string;
}) {
   const map = result?.data;
   const error = info.issue ?? result?.error;
   const missing = map?.missing.length ?? 0;
   return (
      <section className="area-preview" aria-label="Vista del terreno">
         <div className="row">
            <strong className="grow">Vista del terreno</strong>
            <span className="muted">Norte ↑</span>
         </div>
         {map && target ? (
            <button
               type="button"
               className="area-map"
               aria-label="Centrar la zona en el mapa"
               title="Haz clic para centrar la zona"
               onClick={(event) => {
                  if (!event.detail) return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  move(
                     map.x + Math.floor(((event.clientX - rect.left) / rect.width) * map.width),
                     map.z + Math.floor(((event.clientY - rect.top) / rect.height) * map.width)
                  );
               }}
            >
               <img alt="" src={'data:image/png;base64,' + map.image} draggable={false} />
               <span
                  className="area-grid"
                  style={{ backgroundSize: 1600 / map.width + '% ' + 1600 / map.width + '%' }}
               />
               <Crosshair
                  size={20}
                  style={{
                     left: (100 * (target.x - map.x + 0.5)) / map.width + '%',
                     top: (100 * (target.z - map.z + 0.5)) / map.width + '%',
                  }}
               />
            </button>
         ) : (
            <div className="area-map muted" role="status">
               <MapIcon size={36} />
               <p className={error ? 'error' : undefined}>
                  {error ?? (target ? 'Leyendo terreno…' : 'Revisa las coordenadas y el radio.')}
               </p>
            </div>
         )}
         <div className="row area-nav">
            {directions.map(([label, dx, dz, Icon]) => (
               <button
                  key={label}
                  className="icon"
                  type="button"
                  disabled={!target}
                  aria-label={'Mover 16 bloques al ' + label}
                  title={label}
                  onClick={() => target && move(target.x + dx * 16, target.z + dz * 16)}
               >
                  <Icon size={17} />
               </button>
            ))}
            <button type="button" className="btn" onClick={() => move(...info.spawn)}>
               Aparición
            </button>
         </div>
         {map && (
            <div className="area-legend" role="status">
               <div className="row">
                  <strong>
                     {map.saved} {map.saved === 1 ? 'chunk guardado' : 'chunks guardados'}
                  </strong>
                  <span className="area-hatch" />
                  {missing} por generar
               </div>
               <p className="muted">
                  {missing
                     ? map.canGenerate
                        ? info.flat
                           ? 'Las zonas rayadas usarán las capas del mundo plano.'
                           : 'Las zonas rayadas usarán la semilla original en ' +
                             (info.edition === 'bedrock' ? 'Bedrock Server ' : 'Java ') +
                             release +
                             '. Los bordes pueden variar.'
                        : 'Elige una zona completa o reduce el radio. ' +
                          (info.edition === 'bedrock'
                             ? 'Para mundos normales, instala el servidor de Bedrock en Ajustes → Librería.'
                             : 'Este mundo no tiene un generador compatible.')
                     : 'Toda la zona se leerá de tu partida.'}
               </p>
            </div>
         )}
      </section>
   );
}
