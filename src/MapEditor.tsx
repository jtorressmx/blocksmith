import { Crosshair, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';

import { MAX_COORD, MIN_COORD } from '../shared/map.ts';
import type { Point, Waypoint, Zone } from '../shared/types.ts';
import { Dialog } from './Controls.tsx';

export type Place = Zone | Waypoint;
export type Selection = { label: string; select: (at: Point) => void };
export type Editor = { kind: 'zone' | 'point'; initial?: Place };
type Coordinates = [string, string, string];

/** Represent an optional coordinate as editable fields, preserving empty inputs.
 * @param at Optional initial block position.
 * @param offset Translation from project to display coordinates.
 * @returns Three text values in X, Y, Z order.
 */
function fields(at: Point | undefined, offset: Point): Coordinates {
   return at
      ? [String(at[0] + offset[0]), String(at[1] + offset[1]), String(at[2] + offset[2])]
      : ['', '', ''];
}

/** Convert fields after native integer and range validation.
 * @param values Required X, Y and Z inputs.
 * @param offset Translation to remove before saving the project map.
 * @returns Integer coordinates in the original project.
 */
function position([x, y, z]: Coordinates, offset: Point): Point {
   return [Number(x) - offset[0], Number(y) - offset[1], Number(z) - offset[2]];
}

/** Add a batch of points or edit one place, retaining all values while picking.
 * @param props Editor state and actions.
 * @param props.editor Form mode and optional existing place.
 * @param props.offset Display translation for all coordinates in this editor.
 * @param props.remaining Number of additional points allowed on this map.
 * @param props.picking Whether the canvas is awaiting a selection.
 * @param props.pick Receives a field label and callback accepting the selected voxel.
 * @param props.busy Whether a previous submission is pending.
 * @param props.error Public error from the last submission.
 * @param props.close Returns to the place list without arguments.
 * @param props.submit Receives ordered definitions or an empty list to remove the original.
 * @returns The coordinate editor or delete confirmation, hidden while choosing on the canvas.
 */
export function MapEditor({
   editor,
   offset,
   remaining,
   picking,
   pick,
   busy,
   error,
   close,
   submit,
}: {
   editor: Editor;
   offset: Point;
   remaining: number;
   picking: boolean;
   pick?: (request: Selection) => void;
   busy: boolean;
   error: string;
   close: () => void;
   submit: (entries: Place[]) => void;
}) {
   const { initial, kind } = editor;
   const [rows, setRows] = useState(() => [
      {
         key: 'first',
         name: initial?.name ?? '',
         at: fields(initial && ('at' in initial ? initial.at : initial.from), offset),
      },
   ]);
   const [second, setSecond] = useState(() =>
      fields(initial && 'to' in initial ? initial.to : undefined, offset)
   );
   const [remove, confirm] = useState(false);
   const zone = kind === 'zone';
   const title = zone
      ? initial
         ? 'Editar zona'
         : 'Nueva zona'
      : initial
        ? 'Editar punto'
        : rows.length > 1
          ? 'Nuevos puntos'
          : 'Nuevo punto';
   if (picking) return null;
   if (remove && initial)
      return (
         <Dialog
            side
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
               <button
                  className="btn"
                  onClick={(event) => event.currentTarget.closest('dialog')?.requestClose()}
               >
                  Cancelar
               </button>
               <button className="btn danger" disabled={busy} onClick={() => submit([])}>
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
            <legend className="row">
               <span className="grow">{label}</span>
               {pick && (
                  <button
                     type="button"
                     title={'Seleccionar en la vista · ' + label}
                     aria-label={'Seleccionar en la vista · ' + label}
                     onClick={() => pick({ label, select: (at) => change(fields(at, offset)) })}
                  >
                     <Crosshair size={15} /> Elegir
                  </button>
               )}
            </legend>
            <div className="row">
               {(['X', 'Y', 'Z'] as const).map((axis, index) => (
                  <label key={axis} className="grow">
                     <span>{axis}</span>
                     <input
                        required
                        type="number"
                        step={1}
                        min={MIN_COORD + offset[index]}
                        max={MAX_COORD + offset[index]}
                        value={values[index]}
                        onChange={(e) => {
                           const next: Coordinates = [...values];
                           next[index] = e.target.value;
                           change(next);
                        }}
                     />
                  </label>
               ))}
            </div>
         </fieldset>
      );
   }

   return (
      <Dialog side title={title} close={close} variant="back">
         <form
            className="stack map-form"
            onSubmit={(e) => {
               e.preventDefault();
               if (busy) return;
               const common = {
                  id: initial?.id ?? '',
                  note: initial?.note,
               };
               submit(
                  rows.map(({ name, at }) =>
                     zone
                        ? {
                             ...common,
                             name: name.trim(),
                             from: position(at, offset),
                             to: position(second, offset),
                          }
                        : { ...common, name: name.trim(), at: position(at, offset) }
                  )
               );
            }}
         >
            {rows.map((row, index) => (
               <div key={row.key} className="stack map-entry">
                  {rows.length > 1 && (
                     <div className="row">
                        <strong className="grow">Punto {index + 1}</strong>
                        <button
                           type="button"
                           className="icon"
                           disabled={busy}
                           aria-label={'Quitar punto ' + (index + 1)}
                           onClick={() => setRows(rows.filter((entry) => entry !== row))}
                        >
                           <X size={16} />
                        </button>
                     </div>
                  )}
                  <label>
                     Nombre
                     <input
                        value={row.name}
                        required
                        pattern=".*\S.*"
                        title="Escribe un nombre que incluya algún carácter distinto de un espacio."
                        maxLength={80}
                        placeholder={zone ? 'Casa del lago' : 'Entrada principal'}
                        onChange={(e) =>
                           setRows(
                              rows.map((entry) =>
                                 entry === row ? { ...row, name: e.target.value } : entry
                              )
                           )
                        }
                     />
                  </label>
                  {coordinates(
                     zone ? 'Esquina 1' : rows.length > 1 ? 'Posición ' + (index + 1) : 'Posición',
                     row.at,
                     (at) => setRows(rows.map((entry) => (entry === row ? { ...row, at } : entry)))
                  )}
               </div>
            ))}
            {zone && coordinates('Esquina 2', second, setSecond)}
            {!initial && !zone && rows.length < remaining && (
               <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                     setRows([
                        ...rows,
                        { key: crypto.randomUUID(), name: '', at: fields(undefined, offset) },
                     ])
                  }
               >
                  <Plus size={16} /> Añadir otro punto
               </button>
            )}
            {error && (
               <p role="alert" className="error">
                  {error}
               </p>
            )}
            <div className="row map-save">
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
               <button className="btn primary grow" disabled={busy}>
                  {initial
                     ? 'Guardar cambios'
                     : zone
                       ? 'Crear zona'
                       : rows.length > 1
                         ? 'Crear ' + rows.length + ' puntos'
                         : 'Crear punto'}
               </button>
            </div>
         </form>
      </Dialog>
   );
}
