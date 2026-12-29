import {
   Box,
   CloudRain,
   Footprints,
   PawPrint,
   RotateCcw,
   SlidersHorizontal,
   Volume2,
   VolumeX,
} from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';

import { Percentage, ViewPanel } from './Controls.tsx';
import { changeVolume, channels, defaults, setVolume, subscribeVolume, volume } from './volume.ts';
import './sound-controls.css';

const channelIcons = {
   master: SlidersHorizontal,
   weather: CloudRain,
   blocks: Box,
   entities: PawPrint,
   steps: Footprints,
};

/** Adjust the shared mix in settings or over the live view.
 * @param props Sound panel options.
 * @param props.detailed Show the volume heading and channel icons in application settings.
 * @returns Labeled sliders, mute and reset actions, and any storage warning.
 */
export function SoundControls({ detailed = false }: { detailed?: boolean }) {
   const mix = useSyncExternalStore(subscribeVolume, volume);
   const [saved, persist] = useState(true);
   const reset = (
      <button type="button" className="btn" onClick={() => persist(setVolume(defaults))}>
         <RotateCcw size={16} />
         Restablecer
      </button>
   );
   return (
      <>
         {detailed && (
            <div className="row settings-card-heading">
               <h3 id="volume-title">Volumen</h3>
               {reset}
            </div>
         )}
         <div className="sound-controls">
            {channels.map(([key, label]) => {
               const Icon = channelIcons[key];
               const silent = !mix[key] || (key === 'master' && mix.muted);
               const action = (silent ? 'Activar ' : 'Silenciar ') + label.toLowerCase();
               return (
                  <div className="sound-level" key={key} data-silent={silent}>
                     <Percentage
                        label={label}
                        caption={
                           detailed ? (
                              <span className="sound-channel">
                                 <Icon size={36} aria-hidden="true" />
                                 {label}
                              </span>
                           ) : undefined
                        }
                        value={mix[key] || mix.previous[key] || 0}
                        change={(value) => persist(changeVolume(key, value))}
                     />
                     <button
                        type="button"
                        className="icon"
                        title={action}
                        aria-label={action}
                        onClick={() => persist(changeVolume(key))}
                     >
                        {silent ? <VolumeX size={18} /> : <Volume2 size={18} />}
                     </button>
                  </div>
               );
            })}
            {!detailed && <div className="row">{reset}</div>}
            {!saved && <p role="status">Los cambios solo se guardarán durante esta sesión.</p>}
         </div>
      </>
   );
}

/** Show the sound controls alongside the other orbit tools.
 * @param props Sound state.
 * @param props.issue Localized playback issue, empty when available.
 * @returns A native popover with a trigger reflecting silent output.
 */
export function SoundPanel({ issue }: { issue: string }) {
   const mix = useSyncExternalStore(subscribeVolume, volume);
   const silent =
      mix.muted || !mix.master || !channels.some(([key]) => key !== 'master' && mix[key]);
   const label = silent ? 'Sonido silenciado' : 'Sonido';
   return (
      <ViewPanel
         title="Sonido"
         label={label}
         icon={silent ? <VolumeX size={19} /> : <Volume2 size={19} />}
      >
         <SoundControls />
         {issue && (
            <p className="muted" role="status">
               {issue}
            </p>
         )}
      </ViewPanel>
   );
}
