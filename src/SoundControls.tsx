import { RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { useId, useState, useSyncExternalStore } from 'react';

import { Percentage } from './Controls.tsx';
import { channels, defaults, setVolume, subscribeVolume, volume } from './volume.ts';
import './sound-controls.css';

/** Adjust the shared mix in settings or over the live view. No inputs.
 * @returns Labeled sliders, mute and reset actions, and any storage warning.
 */
export function SoundControls() {
   const mix = useSyncExternalStore(subscribeVolume, volume);
   const [saved, persist] = useState(true);
   return (
      <div className="sound-controls">
         {channels.map(([key, label]) => (
            <Percentage
               key={key}
               label={label}
               value={mix[key]}
               change={(level) => persist(setVolume({ ...mix, [key]: level }))}
            />
         ))}
         <div className="row">
            <button
               className="btn"
               onClick={() => persist(setVolume({ ...mix, muted: !mix.muted }))}
            >
               {mix.muted ? <Volume2 size={16} /> : <VolumeX size={16} />}
               {mix.muted ? 'Activar sonido' : 'Silenciar todo'}
            </button>
            <button className="btn" onClick={() => persist(setVolume(defaults))}>
               <RotateCcw size={16} />
               Restablecer
            </button>
         </div>
         {!saved && <p role="status">Los cambios solo se guardarán durante esta sesión.</p>}
      </div>
   );
}

/** Show the sound controls alongside the other orbit tools.
 * @param props Sound state.
 * @param props.issue Localized playback issue, empty when available.
 * @returns A native popover with a trigger reflecting silent output.
 */
export function SoundPanel({ issue }: { issue: string }) {
   const id = useId();
   const mix = useSyncExternalStore(subscribeVolume, volume);
   const silent =
      mix.muted || !mix.master || !channels.some(([key]) => key !== 'master' && mix[key]);
   const label = silent ? 'Sonido silenciado' : 'Sonido';
   return (
      <>
         <button title={label} aria-label={label} popoverTarget={id}>
            {silent ? <VolumeX size={19} /> : <Volume2 size={19} />}
         </button>
         <div className="view-panel float" id={id} popover="auto" role="group" aria-label="Sonido">
            <strong>Sonido</strong>
            <SoundControls />
            {issue && (
               <p className="muted" role="status">
                  {issue}
               </p>
            )}
         </div>
      </>
   );
}
