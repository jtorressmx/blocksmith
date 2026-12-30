import { LightbulbOff, Sun } from 'lucide-react';

import { type DisplayStyle, displayStyles } from './scene/display.ts';
import './display-options.css';

const modes = {
   unlit: {
      label: 'Sin iluminación',
      detail: 'Texturas originales con brillo constante.',
      Icon: LightbulbOff,
   },
   lit: {
      label: 'Minecraft Vanilla',
      detail: 'Luz del cielo y sombras según la hora y el clima.',
      Icon: Sun,
   },
} as const;

/** Choose raw textures or Minecraft lighting for models and previews.
 * @param props Display preference controls.
 * @param props.display Currently selected lighting mode.
 * @param props.setDisplay Receives the chosen mode for immediate display and persistence.
 * @returns Keyboard-accessible lighting choices for settings and the viewer.
 */
export function DisplayOptions({
   display,
   setDisplay,
}: {
   display: DisplayStyle;
   setDisplay: (mode: DisplayStyle) => void;
}) {
   return (
      <div className="display-options" role="radiogroup" aria-label="Iluminación">
         {displayStyles.map((mode) => {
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
