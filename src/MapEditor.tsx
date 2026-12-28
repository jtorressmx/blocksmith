import { Crosshair, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { MAX_COORD, MIN_COORD } from '../shared/map.ts';
import type { Point, Waypoint, Zone } from '../shared/types.ts';
import { Dialog } from './Controls.tsx';

export type Place = Zone | Waypoint;
export type Selection = { label: string; select: (at: Point) => void };
export type Editor = { kind: 'zone' | 'point' | 'go'; initial?: Place };
type Coordinates = [string, string, string];

/** Represent an optional coordinate as editable fields, preserving empty inputs.
 * @param at Optional initial block position.
 * @returns Three text values in X, Y, Z order.
 */
function fields(at?: Point): Coordinates {
   return at ? [String(at[0]), String(at[1]), String(at[2])] : ['', '', ''];
}

/** Convert fields after native integer and range validation.
 * @param values Required X, Y and Z inputs.
 * @returns Absolute integer coordinates.
 */
function position([x, y, z]: Coordinates): Point {
   return [Number(x), Number(y), Number(z)];
}

/** Edit one destination or both inclusive corners and retain the form while picking.
 * @param props Editor state and actions.
 * @param props.editor Form mode and optional existing place.
 * @param props.picking Whether the canvas is awaiting a selection.
 * @param props.pick Receives a field label and callback accepting the selected voxel.
 * @param props.busy Whether a previous submission is pending.
 * @param props.error Public error from the last submission.
 * @param props.close Returns to the place list without arguments.
 * @param props.submit Receives a complete place or no value to remove the original.
 * @returns The coordinate editor or delete confirmation, hidden while choosing on the canvas.
 */
export function MapEditor({
   editor,
   picking,
   pick,
   busy,
   error,
   close,
   submit,
}: {
   editor: Editor;
   picking: boolean;
   pick?: (request: Selection) => void;
   busy: boolean;
   error: string;
   close: () => void;
   submit: (entry?: Place) => void;
}) {
   const { initial, kind } = editor;
   const [name, rename] = useState(initial?.name ?? '');
   const [note, annotate] = useState(initial?.note ?? '');
   const [first, setFirst] = useState(() =>
      fields(initial && ('at' in initial ? initial.at : initial.from))
   );
   const [second, setSecond] = useState(() =>
      fields(initial && 'to' in initial ? initial.to : undefined)
   );
   const [remove, confirm] = useState(false);
   const zone = kind === 'zone';
   const go = kind === 'go';
   const title = go
      ? 'Ir a coordenadas'
      : zone
        ? initial
           ? 'Editar zona'
           : 'Nueva zona'
        : initial
          ? 'Editar punto'
          : 'Nuevo punto';
   if (picking) return null;
   if (remove && initial)
      return (
         <Dialog
            key="remove"
            title={zone ? 'Eliminar zona' : 'Eliminar punto'}
            close={() => confirm(false)}
         >
            <p>Se quitará «{initial.name}» del mapa. Los bloques se conservarán.</p>
            {error && (
               <p role="alert" className="error">
                  {error}
               </p>
            )}
            <div className="actions">
               <button className="btn" onClick={() => confirm(false)}>
                  Cancelar
               </button>
               <button className="btn danger" disabled={busy} onClick={() => submit()}>
                  Eliminar
               </button>
            </div>
         </Dialog>
      );

   /** Render one labeled group of signed integer fields.
    * @param label Name of the destination or corner.
    * @param values Editable coordinate strings.
    * @param change Receives the updated three-field tuple.
    * @returns An accessible coordinate group with an optional picker.
    */
   function coordinates(label: string, values: Coordinates, change: (next: Coordinates) => void) {
      return (
         <fieldset className="map-coordinates">
            <legend>{label}</legend>
            <div className="row">
               {(['X', 'Y', 'Z'] as const).map((axis, index) => (
                  <label key={axis} className="grow">
                     {axis}
                     <input
                        required
                        type="number"
                        step={1}
                        min={MIN_COORD}
                        max={MAX_COORD}
                        value={values[index]}
                        onChange={(e) => {
                           const next: Coordinates = [...values];
                           next[index] = e.target.value;
                           change(next);
                        }}
                     />
                  </label>
               ))}
               {pick && (
                  <button
                     type="button"
                     className="btn"
                     title={'Seleccionar en la vista · ' + label}
                     aria-label={'Seleccionar en la vista · ' + label}
                     onClick={() => pick({ label, select: (at) => change(fields(at)) })}
                  >
                     <Crosshair size={18} /> <span className="wide">Elegir</span>
                  </button>
               )}
            </div>
         </fieldset>
      );
   }

   return (
      <Dialog title={title} close={close} variant="back">
         <form
            className="stack map-form"
            onSubmit={(e) => {
               e.preventDefault();
               if (busy) return;
               const common = {
                  id: initial?.id ?? '',
                  name: name.trim(),
                  note: note.trim() || undefined,
               };
               submit(
                  zone
                     ? { ...common, from: position(first), to: position(second) }
                     : { ...common, at: position(first) }
               );
            }}
         >
            {!go && (
               <label>
                  Nombre
                  <input
                     value={name}
                     required
                     pattern=".*\S.*"
                     title="Escribe un nombre que incluya algún carácter distinto de un espacio."
                     maxLength={80}
                     placeholder={zone ? 'Casa del lago' : 'Entrada principal'}
                     onChange={(e) => rename(e.target.value)}
                  />
               </label>
            )}
            <div className="stack">
               <p className="muted">
                  {zone
                     ? 'Indica dos esquinas opuestas. Ambas se incluyen en la zona.'
                     : 'Usa coordenadas del proyecto. Y indica la altura.'}
               </p>
               {coordinates(zone ? 'Primera esquina' : 'Posición', first, setFirst)}
               {zone && coordinates('Segunda esquina', second, setSecond)}
            </div>
            {!go && (
               <label>
                  {zone ? 'Instrucciones de construcción' : 'Nota'} (opcional)
                  <textarea
                     value={note}
                     rows={2}
                     maxLength={240}
                     onChange={(e) => annotate(e.target.value)}
                  />
               </label>
            )}
            {error && (
               <p role="alert" className="error">
                  {error}
               </p>
            )}
            <div className="row">
               {initial && (
                  <button
                     type="button"
                     className="icon"
                     aria-label={zone ? 'Eliminar zona' : 'Eliminar punto'}
                     title="Eliminar"
                     disabled={busy}
                     onClick={() => confirm(true)}
                  >
                     <Trash2 size={18} />
                  </button>
               )}
               <div className="actions grow">
                  <button type="button" className="btn" onClick={close}>
                     Cancelar
                  </button>
                  <button className="btn primary" disabled={busy}>
                     {go ? 'Ir al punto' : zone ? 'Guardar zona' : 'Guardar punto'}
                  </button>
               </div>
            </div>
         </form>
      </Dialog>
   );
}
