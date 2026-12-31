import { RotateCcw } from 'lucide-react';
import { type KeyboardEvent, useState, useSyncExternalStore } from 'react';

import {
   actions,
   defaults,
   getAutoJump,
   setAutoJump,
   setBindings,
   subscribeBindings,
} from './bindings.ts';
import { useBindings } from './useBindings.ts';
import { Percentage } from '@/components/Controls.tsx';
import { KeyBindings } from './KeyBindings.tsx';
import {
   defaultSensitivity,
   getSensitivity,
   maximumSensitivity,
   minimumSensitivity,
   type Sensitivity,
   setSensitivity,
} from './mouse.ts';

const tabs = ['General', 'Teclado', 'Mouse', 'Cámara'];
const modes = [
   ['orbit', 'Al girar alrededor de la construcción'],
   ['look', 'Al caminar o volar'],
] as const;

/** Manage all four control tabs. No inputs.
 * @returns Control preferences with a single reset action.
 */
export function ControlSettings() {
   const [selected, select] = useState(0);
   const keys = useBindings();
   const autoJump = useSyncExternalStore(subscribeBindings, getAutoJump);
   const [speeds, setSpeeds] = useState(getSensitivity);
   const [saved, setSaved] = useState(true);

   /** Apply and persist both speeds.
    * @param next Mouse sensitivity percentages.
    * @returns Nothing.
    */
   function update(next: Sensitivity) {
      setSpeeds(next);
      setSaved(setSensitivity(next));
   }

   const changed =
      autoJump ||
      actions.some((action) => keys[action] !== defaults[action]) ||
      modes.some(([key]) => speeds[key] !== defaultSensitivity[key]);

   /** Restore keys, automatic jumping and mouse speeds together. No inputs.
    * @returns Nothing.
    */
   function reset() {
      const results = [
         setBindings(defaults),
         setAutoJump(false),
         setSensitivity(defaultSensitivity),
      ];
      setSpeeds(defaultSensitivity);
      setSaved(results.every(Boolean));
   }

   /** Move focus and selection together across the tabs.
    * @param event Navigation key pressed within the tab list.
    * @returns Nothing.
    */
   function navigate(event: KeyboardEvent<HTMLDivElement>) {
      if (!['Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      const offset = event.key === 'ArrowLeft' ? -1 : 1;
      let index = (selected + offset + tabs.length) % tabs.length;
      if (event.key === 'Home') index = 0;
      if (event.key === 'End') index = tabs.length - 1;
      select(index);
      event.currentTarget.querySelectorAll('button')[index]?.focus();
   }

   return (
      <section className="settings-panel stack" aria-labelledby="controls-title">
         <h2 id="controls-title">Controles</h2>
         <div className="settings-surface controls-card">
            <div className="row settings-card-heading">
               <div
                  className="device-tabs"
                  role="tablist"
                  aria-label="Controles"
                  onKeyDown={navigate}
               >
                  {tabs.map((tab, index) => (
                     <button
                        type="button"
                        key={tab}
                        role="tab"
                        id={'device-' + index}
                        aria-controls={'controls-' + index}
                        aria-selected={selected === index}
                        tabIndex={selected === index ? 0 : -1}
                        onClick={() => select(index)}
                     >
                        {tab}
                     </button>
                  ))}
               </div>

               <button
                  type="button"
                  className="btn"
                  aria-label="Restablecer todos los controles"
                  title="Restablecer todos los controles"
                  disabled={!changed}
                  onClick={reset}
               >
                  <RotateCcw size={16} /> <span>Restablecer</span>
               </button>
            </div>
            {!saved && (
               <p role="status" className="error">
                  Los cambios solo se guardarán durante esta sesión.
               </p>
            )}
            <div role="tabpanel" id="controls-0" aria-labelledby="device-0" hidden={selected !== 0}>
               <p className="settings-description">
                  Elige si quieres saltar automáticamente al subir un bloque.
               </p>
               <KeyBindings section="General" />
            </div>
            <div role="tabpanel" id="controls-1" aria-labelledby="device-1" hidden={selected !== 1}>
               <p className="settings-description">
                  Selecciona una acción y pulsa la tecla que quieras asignarle.
               </p>
               <KeyBindings section="Teclado" />
            </div>
            <div role="tabpanel" id="controls-2" aria-labelledby="device-2" hidden={selected !== 2}>
               <p className="settings-description">
                  Ajusta qué tan rápido gira la cámara al mover el mouse.
               </p>
               <div className="mouse-settings">
                  {modes.map(([key, label]) => (
                     <Percentage
                        key={key}
                        label={label}
                        min={(minimumSensitivity * 100) / maximumSensitivity}
                        step={100 / maximumSensitivity}
                        value={speeds[key] / maximumSensitivity}
                        change={(value) =>
                           update({ ...speeds, [key]: Math.round(value * maximumSensitivity) })
                        }
                     />
                  ))}
               </div>
            </div>
            <div role="tabpanel" id="controls-3" aria-labelledby="device-3" hidden={selected !== 3}>
               <p className="settings-description">
                  Elige la tecla para volver a la posición inicial de la cámara.
               </p>
               <KeyBindings section="Cámara" />
            </div>
         </div>
      </section>
   );
}
