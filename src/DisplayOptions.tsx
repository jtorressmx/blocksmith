import type { DisplayMode } from './scene/display.ts';
import './display-options.css';

/** Choose the shared appearance of the viewer and gallery previews.
 * @param props Display preference controls.
 * @param props.display Currently selected lighting mode.
 * @param props.setDisplay Receives the chosen mode for immediate display and persistence.
 * @returns A keyboard-accessible group of lighting options.
 */
export function DisplayOptions({
   display,
   setDisplay,
}: {
   display: DisplayMode;
   setDisplay: (mode: DisplayMode) => void;
}) {
   return (
      <div className="display-options" role="radiogroup" aria-label="Apariencia">
         {(
            [
               ['lit', 'Básico: Luces y sombras', 'La iluminación da profundidad a los bloques.'],
               ['vanilla', 'Minecraft Vanilla', 'Texturas originales sin luces ni sombras.'],
            ] as const
         ).map(([mode, label, detail]) => (
            <label key={mode} className="row">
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
