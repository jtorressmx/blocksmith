import { Lightbulb, LightbulbOff, Sun } from 'lucide-react';

import { type DisplayMode, displayModes } from './scene/display.ts';
import './display-options.css';

const modes = {
   unlit: {
      label: 'Sin iluminación',
      detail: 'Texturas originales con brillo constante.',
      Icon: LightbulbOff,
   },
   blocks: {
      label: 'Solo luces de bloques',
      detail: 'Muestra el alcance de antorchas, faroles y otras fuentes sin luz del cielo.',
      Icon: Lightbulb,
   },
   lit: {
      label: 'Minecraft Vanilla',
      detail: 'Luz del cielo y de los bloques.',
      Icon: Sun,
   },
} as const;

/** Choose raw textures, block light alone or combined daylight and block light.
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
         {displayModes.map((mode) => {
            const { label, detail, Icon } = modes[mode];
            return (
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
            );
         })}
      </div>
   );
}
