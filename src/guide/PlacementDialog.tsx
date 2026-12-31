import {
   ArrowDownLeft,
   ArrowDownRight,
   ArrowUpLeft,
   ArrowUpRight,
   Check,
   MapPin,
} from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';

import type { Layers } from '@shared/layers.ts';
import type { Point } from '@shared/types.ts';
import { Dialog } from '@/components/Controls.tsx';
import {
   type Bounds,
   type Direction,
   opposite,
   type Placement,
   validCoordinate,
} from './placement.ts';

const directions = [
   ['nw', 'Noroeste', '−X, −Z', ArrowUpLeft],
   ['ne', 'Noreste', '+X, −Z', ArrowUpRight],
   ['sw', 'Suroeste', '−X, +Z', ArrowDownLeft],
   ['se', 'Sureste', '+X, +Z', ArrowDownRight],
] as const;

/** Choose a world anchor for all layers and preview the inclusive far corner.
 * @param props Guide location and actions.
 * @param props.bounds Full project minimum and dimensions.
 * @param props.layers Optional world height limits for the project's Java version.
 * @param props.value Current choice, absent on first entry.
 * @param props.guide Optional coordinates to copy into the first-person form.
 * @param props.immersive Show the pause menu controls when setting a first-person location.
 * @param props.save Receives a new placement or the original coordinate system.
 * @param props.close Dismisses the form without saving. Takes no inputs.
 * @returns A coordinate form with four compass directions.
 */
export function PlacementDialog({
   bounds,
   layers,
   value,
   guide,
   immersive = false,
   save,
   close,
}: {
   bounds: Bounds;
   layers?: Layers;
   value?: Placement;
   guide?: Placement;
   immersive?: boolean;
   save: (next: Placement) => void;
   close: () => void;
}) {
   const current = value && value !== 'original' ? value : undefined;
   const [fields, edit] = useState(() => (current?.start ?? bounds.min).map(String));
   const [direction, choose] = useState<Direction>(current?.direction ?? 'se');
   const first = useRef<HTMLInputElement>(null);
   useLayoutEffect(() => {
      first.current?.focus();
   }, []);
   const start: Point = [Number(fields[0]), Number(fields[1]), Number(fields[2])];
   const valid = fields.every((field) => field !== '') && start.every(validCoordinate);
   const end = opposite(start, direction, bounds.size);
   const outside = layers && (start[1] < layers.minY || end[1] > layers.maxY);
   return (
      <Dialog
         title={immersive ? 'Ubicación' : 'Ubicación de la construcción'}
         variant={immersive ? 'submenu' : 'panel'}
         close={close}
      >
         <form
            className="placement stack"
            onSubmit={(event) => {
               event.preventDefault();
               if (valid) save({ start, direction });
            }}
         >
            <fieldset className="map-coordinates">
               <legend className="row">
                  <span className="grow">Esquina inicial</span>
                  {guide && guide !== 'original' && (
                     <button
                        type="button"
                        onClick={() => {
                           edit(guide.start.map(String));
                           choose(guide.direction);
                        }}
                     >
                        Copiar de la guía
                     </button>
                  )}
               </legend>
               <p className="muted">
                  Usa una esquina de la base del proyecto. Y indica la altura inicial.
               </p>
               <div className="row">
                  {['X', 'Y', 'Z'].map((axis, index) => (
                     <label className="grow" key={axis}>
                        {axis}
                        <input
                           ref={index === 0 ? first : undefined}
                           type="number"
                           required
                           step={1}
                           value={fields[index]}
                           onFocus={(event) => event.currentTarget.select()}
                           onChange={(event) => {
                              const next = [...fields];
                              next[index] = event.target.value;
                              edit(next);
                           }}
                        />
                     </label>
                  ))}
               </div>
            </fieldset>
            <fieldset className="placement-directions">
               <legend>Extender hacia</legend>
               <div>
                  {directions.map(([code, label, axes, Icon]) => (
                     <label key={code}>
                        <input
                           type="radio"
                           name="direction"
                           value={code}
                           checked={code === direction}
                           onChange={() => choose(code)}
                        />
                        <Icon size={21} aria-hidden="true" />
                        <span>
                           {label}
                           <small>{axes}</small>
                        </span>
                        {code === direction && <Check size={17} aria-hidden="true" />}
                     </label>
                  ))}
               </div>
            </fieldset>
            <div className="placement-preview row" role="status">
               <MapPin size={20} aria-hidden="true" />
               <div className="grow">
                  {valid ? (
                     <>
                        <span className="muted">Esquina superior opuesta</span>
                        <strong className="row">
                           <span>X {end[0]}</span>
                           <span>Y {end[1]}</span>
                           <span>Z {end[2]}</span>
                        </strong>
                        {outside && (
                           <p>
                              La construcción sobrepasa el rango de Y de este mundo ({layers.minY} a{' '}
                              {layers.maxY}).
                           </p>
                        )}
                     </>
                  ) : (
                     <span>Escribe tres coordenadas enteras válidas.</span>
                  )}
               </div>
            </div>
            <div className="actions">
               <button type="button" className="btn" onClick={() => save('original')}>
                  Usar coordenadas originales
               </button>
               <button className="btn primary" type="submit" disabled={!valid}>
                  Aplicar ubicación
               </button>
            </div>
         </form>
      </Dialog>
   );
}
