import { RotateCcw } from 'lucide-react';
import { type KeyboardEvent, useId, useRef, useState } from 'react';

import {
   type Action,
   actions,
   type Bindings,
   conflict,
   defaults,
   keyCode,
   keyLabel,
   setBindings,
} from './bindings.ts';
import { useBindings } from './useBindings.ts';
import './key-bindings.css';

const labels: Record<Action, string> = {
   forward: 'Avanzar',
   back: 'Retroceder',
   left: 'Izquierda',
   right: 'Derecha',
   jump: 'Saltar',
   run: 'Correr',
   up: 'Subir',
   upAlt: 'Subir (alternativa)',
   down: 'Bajar',
   downAlt: 'Bajar (alternativa)',
};

/** Edit movement bindings from settings or the viewer's controls dialog. No inputs.
 * @returns Accessible key capture controls with conflict feedback and reset.
 */
export function KeyBindings() {
   const keys = useBindings();
   const hint = useId();
   const capturedSpace = useRef(false);
   const [active, listen] = useState<Action | null>(null);
   const [error, fail] = useState('');
   const [saved, persist] = useState(true);
   const changed = actions.some((action) => keys[action] !== defaults[action]);

   /** Start or cancel capture without applying a key.
    * @param action Target action, or null to leave capture mode.
    * @returns Nothing.
    */
   function capture(action: Action | null) {
      listen(action);
      fail('');
   }

   /** Apply a validated edit and report whether persistence succeeded.
    * @param next Updated movement layout.
    * @returns Nothing.
    */
   function apply(next: Bindings) {
      capture(null);
      persist(setBindings(next));
   }

   /** Assign one key while preserving Tab navigation and Escape cancellation.
    * @param event Key press on the focused binding button.
    * @returns Nothing.
    */
   function assign(event: KeyboardEvent<HTMLButtonElement>) {
      const code = keyCode(event.code, event.key);
      if (code === 'Space' && capturedSpace.current) {
         event.preventDefault();
         return;
      }
      if (!active || event.key === 'Tab') return;
      event.stopPropagation();
      event.preventDefault();
      if (code === 'Space') capturedSpace.current = true;
      if (event.repeat) return;
      if (event.key === 'Escape') {
         capture(null);
         return;
      }
      if (
         !keyLabel(code) ||
         event.altKey ||
         event.metaKey ||
         (event.ctrlKey && code !== 'Control') ||
         (event.shiftKey && code !== 'Shift')
      ) {
         fail('Elige una letra, un número, una flecha, Espacio, Shift o Ctrl.');
         return;
      }
      const other = conflict(keys, active, code);
      if (other) {
         fail(keyLabel(code) + ' ya se usa para «' + labels[other] + '». Elige otra tecla.');
         return;
      }
      apply({ ...keys, [active]: code });
   }

   /** Prevent a captured Space release from reopening the editor as a button click.
    * @param event Key release on the binding button.
    * @returns Nothing. Space still activates the button when it was not being edited.
    */
   function release(event: KeyboardEvent<HTMLButtonElement>) {
      if (keyCode(event.code, event.key) !== 'Space' || !capturedSpace.current) return;
      event.preventDefault();
      capturedSpace.current = false;
   }

   /** Render a focused, keyboard-operable binding target.
    * @param action Movement or alternative input being edited.
    * @returns A button labeled with its current key and action.
    */
   function key(action: Action) {
      const editing = active === action;
      const label = keyLabel(keys[action]);
      return (
         <button
            key={action}
            type="button"
            className="btn"
            aria-label={labels[action] + ', ' + label}
            aria-describedby={hint}
            aria-pressed={editing}
            title={labels[action]}
            onClick={() => capture(editing ? null : action)}
            onBlur={() => {
               capturedSpace.current = false;
               capture(null);
            }}
            onKeyDown={assign}
            onKeyUp={release}
         >
            {editing ? 'Pulsa…' : label}
         </button>
      );
   }

   /** Pair an action label with its primary and optional alternative key.
    * @param action Primary input.
    * @param alternate Secondary input available in free flight.
    * @returns A single control row.
    */
   function row(action: Action, alternate?: Action) {
      return (
         <div className="row">
            <span className="grow">{labels[action]}</span>
            {key(action)}
            {alternate && key(alternate)}
         </div>
      );
   }

   return (
      <div className="key-bindings stack">
         <div className="binding-hint row">
            <p className={error ? 'error grow' : 'muted grow'} id={hint} role="status">
               {error ||
                  (active
                     ? 'Pulsa una tecla para «' + labels[active] + '» o Esc para cancelar.'
                     : 'Selecciona una acción y pulsa la nueva tecla.')}
            </p>
            <button type="button" disabled={!changed} onClick={() => apply(defaults)}>
               <RotateCcw size={16} /> Restablecer
            </button>
         </div>
         <div className="binding-groups">
            <fieldset>
               <legend>Movimiento</legend>
               {row('forward')}
               {row('back')}
               {row('left')}
               {row('right')}
            </fieldset>
            <fieldset>
               <legend>Caminar</legend>
               {row('jump')}
               {row('run')}
            </fieldset>
            <fieldset>
               <legend>Vuelo libre</legend>
               {row('up', 'upAlt')}
               {row('down', 'downAlt')}
            </fieldset>
         </div>
         {!saved && (
            <p role="alert" className="error">
               Las teclas solo se conservarán durante esta sesión.
            </p>
         )}
      </div>
   );
}
