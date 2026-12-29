import { LightbulbOff, Sun } from 'lucide-react';

import type { DisplayMode } from './scene/display.ts';
import './display-options.css';

const modes = [
   {
      mode: 'unlit',
      label: 'Sin iluminación',
      detail: 'Texturas originales con brillo constante.',
      Icon: LightbulbOff,
   },
   {
      mode: 'lit',
      label: 'Minecraft Vanilla',
      detail: 'Luz del cielo y de los bloques.',
      Icon: Sun,
   },
] as const;

/** Choose shared voxel lighting or raw textures for the viewer and gallery previews.
 * @param props Display preference controls.
 * @param props.display Currently selected lighting mode.
 * @param props.setDisplay Receives the chosen mode for immediate display and persistence.
 * @returns Keyboard-accessible lighting choices for settings and the viewer.
 */
export function DisplayOptions({
   display,
   setDisplay,
}: {
   display: DisplayMode;
   setDisplay: (mode: DisplayMode) => void;
}) {
   return (
      <div className="display-options" role="radiogroup" aria-label="Iluminación">
         {modes.map(({ mode, label, detail, Icon }) => (
            <label key={mode} className="row">
               <Icon size={24} aria-hidden="true" />
               <input
                  type="radio"
                  name="display"
                  value={mode}
                  checked={display === mode}
                  onChange={() => setDisplay(mode)}
               />
               <span>
                  {label}
                  <small className="muted">{detail}</small>
               </span>
            </label>
         ))}
      </div>
   );
}
