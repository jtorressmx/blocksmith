import { RotateCcw } from 'lucide-react';
import { type KeyboardEvent, useId, useRef, useState, useSyncExternalStore } from 'react';

import {
   type Action,
   actions,
   type Bindings,
   canShare,
   defaults,
   duplicates,
   getAutoJump,
   keyCode,
   keyLabel,
   setAutoJump,
   setBindings,
   subscribeBindings,
} from './bindings.ts';
import { useBindings } from './useBindings.ts';
import './key-bindings.css';

const labels: Record<Action, string> = {
   forward: 'Avanzar',
   back: 'Retroceder',
   left: 'Izquierda',
   right: 'Derecha',
   jump: 'Saltar / Subir en vuelo',
   crouch: 'Agacharse / Bajar en vuelo',
   run: 'Correr',
   interact: 'Interactuar',
   reset: 'Restablecer posición',
};

type Section = 'General' | 'Teclado' | 'Cámara';

/** Edit movement and camera shortcuts and automatic jumping in both control panels.
 * @param props Layout options for the editor.
 * @param props.section Settings tab, omitted for the combined viewer panel.
 * @returns Direction and action groups with keyboard capture and conflict feedback.
 */
export function KeyBindings({ section }: { section?: Section }) {
   const keys = useBindings();
   const autoJump = useSyncExternalStore(subscribeBindings, getAutoJump);
   const [jumpSaved, setJumpSaved] = useState(true);
   const hint = useId();
   const warning = useId();
   const shared = !section || section === 'Teclado' ? duplicates(keys, 'jump', keys.jump) : [];
   const capturedSpace = useRef(false);
   const [active, listen] = useState<Action | null>(null);
   const [failure, reject] = useState<{ message: string; conflicts: Action[] } | null>(null);
   const error = failure?.message;
   const [saved, persist] = useState(true);
   const changed = !section && actions.some((action) => keys[action] !== defaults[action]);

   /** Start or cancel capture and clear any rejected key.
    * @param action Target action, or null to leave capture mode.
    * @returns Nothing.
    */
   function capture(action: Action | null) {
      listen(action);
      reject(null);
   }

   /** Apply a validated edit and report whether persistence succeeded.
    * @param next Updated movement layout.
    * @returns Nothing.
    */
   function apply(next: Bindings) {
      capture(null);
      persist(setBindings(next));
   }

   /** Capture single keys including Alt while preserving Tab navigation and Escape cancellation.
    * @param event Key press on the focused binding button.
    * @returns Nothing.
    */
   function assign(event: KeyboardEvent<HTMLButtonElement>) {
      const code = keyCode(event.code, event.key);
      if ((code === 'Space' && capturedSpace.current) || (code === 'Enter' && event.repeat)) {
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
         (event.altKey && code !== 'Alt') ||
         event.metaKey ||
         (event.ctrlKey && code !== 'Control') ||
         (event.shiftKey && code !== 'Shift')
      ) {
         reject({
            message: 'Elige otra tecla o pulsa una sola tecla sin combinaciones.',
            conflicts: [],
         });
         return;
      }
      const conflicts = duplicates(keys, active, code).filter((item) => !canShare(active, item));
      if (conflicts.length) {
         const names = conflicts.map((item) => '«' + labels[item] + '»').join(' y ');
         reject({
            message: keyLabel(code) + ' ya se usa para ' + names + '. Elige otra tecla.',
            conflicts,
         });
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

   /** Mark shared keys and rejected assignments on keyboard-operable controls.
    * @param action Movement action being edited.
    * @returns A button labeled with its current key and action.
    */
   function key(action: Action) {
      const editing = active === action;
      const duplicate = shared.length > 0 && (action === 'jump' || shared.includes(action));
      const blocked = failure?.conflicts.includes(action) || (editing && !!error);
      const descriptions = [(!section || editing) && hint, duplicate && warning].filter(Boolean);
      const label = keyLabel(keys[action]);
      return (
         <button
            key={action}
            type="button"
            className="btn"
            aria-label={labels[action] + ', ' + label}
            aria-describedby={descriptions.join(' ') || undefined}
            aria-invalid={editing && !!error}
            data-conflict={blocked ? 'blocked' : duplicate ? 'shared' : undefined}
            aria-pressed={editing}
            title={'Cambiar tecla de ' + labels[action]}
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

   /** Pair each movement label with its editable key.
    * @param action Primary input.
    * @returns A single control row.
    */
   function row(action: Action) {
      return (
         <div className="row">
            <span className="grow">
               {labels[action]}
               {section && active === action && (
                  <small className={error ? 'error' : 'muted'} id={hint} role="status">
                     {error || 'Pulsa una tecla o Esc para cancelar.'}
                  </small>
               )}
            </span>
            {key(action)}
         </div>
      );
   }

   const jump = (
      <label className="row auto-jump">
         <span className="grow">Salto automático</span>
         <input
            className="switch"
            type="checkbox"
            checked={autoJump}
            onChange={(event) => setJumpSaved(setAutoJump(event.currentTarget.checked))}
         />
      </label>
   );

   return (
      <div className="key-bindings stack">
         {!section && (
            <div className="binding-hint row">
               <p className="muted grow">Elige una acción y pulsa otra tecla.</p>
               <button
                  type="button"
                  aria-label="Restablecer teclas"
                  title="Restablecer teclas"
                  disabled={!changed}
                  onClick={() => apply(defaults)}
               >
                  <RotateCcw size={16} /> <span>Restablecer teclas</span>
               </button>
            </div>
         )}
         {section === 'General' ? (
            jump
         ) : section === 'Cámara' ? (
            <div className="binding-groups single-binding">{row('reset')}</div>
         ) : (
            <div className="binding-groups">
               <fieldset>
                  <legend>Dirección</legend>
                  {row('forward')}
                  {row('back')}
                  {row('left')}
                  {row('right')}
               </fieldset>
               <fieldset>
                  <legend>Acciones</legend>
                  {row('run')}
                  {row('jump')}
                  {row('crouch')}
                  {row('interact')}
                  {!section && row('reset')}
                  {!section && jump}
               </fieldset>
            </div>
         )}
         {!section && (
            <p className={error ? 'error' : 'muted'} id={hint} role="status" hidden={!active}>
               {error ||
                  (active
                     ? 'Pulsa una tecla para «' + labels[active] + '» o Esc para cancelar.'
                     : 'Selecciona una acción y pulsa la nueva tecla.')}
            </p>
         )}
         {shared.length > 0 && (
            <p id={warning} role="status" className="binding-warning">
               {keyLabel(keys.jump)} también activa «{labels[shared[0]]}»{' '}
               {shared[0] === 'run' ? 'al caminar' : 'al caminar y al volar'}.
            </p>
         )}
         {!saved && (
            <p role="alert" className="error">
               Las teclas solo se conservarán durante esta sesión.
            </p>
         )}
         {!jumpSaved && (
            <p role="alert" className="error">
               El ajuste de salto automático solo se conservará durante esta sesión.
            </p>
         )}
      </div>
   );
}
