import { useId } from 'react';

import { Percentage, Select } from '@/components/Controls.tsx';
import {
   type DisplayMode,
   type Graphics,
   profiles,
   shadowSizes,
   smoothing,
} from '@/scene/display.ts';
import './graphics-controls.css';

const filters = { off: 'Desactivado', fxaa: 'FXAA', msaa: 'MSAA 4×' };

/** Edit the same rendering preferences in settings, orbit and pause.
 * @param props Viewer quality controls.
 * @param props.display Lighting mode determining whether solar shadows are available.
 * @param props.graphics Validated preferences for this device.
 * @param props.change Receives all preferences after a profile or individual edit.
 * @param props.supportsMSAA Whether the active viewer can use four samples, unknown outside it.
 * @returns A profile picker, live controls and guidance on their rendering cost.
 */
export function GraphicsControls({
   display,
   graphics,
   change,
   supportsMSAA,
}: {
   display: DisplayMode;
   graphics: Graphics;
   change: (next: Graphics) => void;
   supportsMSAA?: boolean;
}) {
   const id = useId();
   const { scale, antialias, shadows, strength } = graphics;
   const profile = profiles.find(
      ({ settings }) =>
         settings.scale === scale &&
         settings.antialias === antialias &&
         settings.shadows === shadows &&
         settings.strength === strength
   );
   return (
      <div className="graphics-controls">
         <div className="graphics-choice">
            <label htmlFor={id}>Perfil</label>
            <Select
               id={id}
               label="Perfil"
               value={profile?.name ?? ''}
               change={(value) => {
                  const selected = profiles.find(({ name }) => name === value);
                  if (selected) change(selected.settings);
               }}
            >
               {!profile && (
                  <option value="" disabled>
                     Personalizado
                  </option>
               )}
               {profiles.map(({ name }) => (
                  <option key={name}>{name}</option>
               ))}
            </Select>
         </div>
         <Percentage
            label="Escala de resolución"
            value={scale}
            min={50}
            step={5}
            change={(scale) => change({ ...graphics, scale })}
         />
         <div className="graphics-choice">
            <label htmlFor={id + '-filter'}>Antialiasing</label>
            <Select
               id={id + '-filter'}
               label="Antialiasing"
               value={antialias}
               change={(value) => {
                  const choice = smoothing.find((mode) => mode === value);
                  if (choice) change({ ...graphics, antialias: choice });
               }}
            >
               {smoothing.map((mode) => (
                  <option key={mode} value={mode}>
                     {filters[mode]}
                  </option>
               ))}
            </Select>
         </div>
         {antialias === 'msaa' && supportsMSAA === false ? (
            <p className="muted" role="status">
               Este dispositivo usa FXAA porque no admite MSAA 4×.
            </p>
         ) : (
            <p className="muted">
               FXAA suaviza la imagen. MSAA conserva más detalle y usa más memoria.
            </p>
         )}
         {display !== 'unlit' ? (
            <>
               <div className="graphics-choice">
                  <label htmlFor={id + '-shadows'}>Sombras solares</label>
                  <Select
                     id={id + '-shadows'}
                     label="Sombras solares"
                     value={String(shadows)}
                     change={(value) => {
                        const size = shadowSizes.find((size) => String(size) === value);
                        if (size !== undefined) change({ ...graphics, shadows: size });
                     }}
                  >
                     {shadowSizes.map((size) => (
                        <option key={size} value={size}>
                           {size ? size + ' px' : 'Desactivadas'}
                        </option>
                     ))}
                  </Select>
               </div>
               {shadows > 0 && (
                  <Percentage
                     label="Intensidad de sombras"
                     value={strength}
                     change={(strength) => change({ ...graphics, strength })}
                  />
               )}
            </>
         ) : (
            <p className="muted">
               Activa Minecraft Vanilla en Ajustes de gráficos para ver sombras solares.
            </p>
         )}
      </div>
   );
}
