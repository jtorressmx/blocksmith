import {
   CloudLightning,
   CloudRain,
   Moon,
   Pause,
   Play,
   RotateCcw,
   Snowflake,
   Sun,
   Sunrise,
   Sunset,
} from 'lucide-react';
import { useSyncExternalStore } from 'react';

import { Select } from './Controls.tsx';
import { cycleSeconds, dayMinutes, skyColors } from './scene/climate.ts';
import type { Scene } from './scene/index.ts';
import './climate-controls.css';

const phases = [
   { name: 'Amanecer', hour: 6, icon: Sunrise },
   { name: 'Día', hour: 12, icon: Sun },
   { name: 'Atardecer', hour: 18, icon: Sunset },
   { name: 'Noche', hour: 0, icon: Moon },
];
const weatherPresets = [
   ['clear', 'Despejado', Sun],
   ['rain', 'Lluvia', CloudRain],
   ['thunder', 'Tormenta', CloudLightning],
   ['snow', 'Nieve', Snowflake],
] as const;
const stops = skyColors.map(([hour, [, horizon]]) => horizon + ' ' + (hour / 24) * 100 + '%');
const timeline = { backgroundImage: 'linear-gradient(to right, ' + stops.join(', ') + ')' };

/** Identify the phase of the sky around the two twilight intervals.
 * @param minute Whole minutes since midnight.
 * @returns The active preset, including night on both sides of midnight.
 */
function phaseAt(minute: number) {
   const hour = minute / 60;
   if (hour < 5 || hour >= 19) return phases[3];
   if (hour < 7) return phases[0];
   if (hour < 17) return phases[1];
   return phases[2];
}

/** Format a full-day clock without depending on the device's time zone.
 * @param minute Minutes since midnight, from 0 through 1439.
 * @returns Two-digit hours and minutes.
 */
function clock(minute: number) {
   return (
      String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0')
   );
}

/** Adjust a normalized appearance setting with a visible percentage.
 * @param props Appearance parameter.
 * @param props.label Name of the slider.
 * @param props.value Current fraction from zero to one.
 * @param props.change Receives the selected fraction.
 * @returns A labeled slider in one-percent increments.
 */
function Percentage({
   label,
   value,
   change,
}: {
   label: string;
   value: number;
   change: (value: number) => void;
}) {
   const percent = Math.round(value * 100);
   return (
      <label className="climate-level">
         {label}
         <input
            type="range"
            min={0}
            max={100}
            value={percent}
            aria-label={label}
            aria-valuetext={percent + ' %'}
            onChange={(event) => change(event.target.valueAsNumber / 100)}
         />
         <span className="muted">{percent} %</span>
      </label>
   );
}

/** Control time, light and weather while the appearance panel is open.
 * @param props View-specific controls.
 * @param props.climate Current scene's clock, brightness and weather store.
 * @param props.lit Whether the block lightmap is active.
 * @returns Presets, playback controls and the applicable light and weather adjustments.
 */
export function ClimateControls({ climate, lit }: { climate: Scene['climate']; lit: boolean }) {
   const { change, read, subscribe } = climate;
   const { minute, playing, speed, brightness, weather, intensity, clouds, animate } =
      useSyncExternalStore(subscribe, read);
   const phase = phaseAt(minute);
   const time = clock(minute);
   const action = playing ? 'Pausar ciclo día y noche' : 'Reproducir ciclo día y noche';
   return (
      <>
         <div className="climate" role="group" aria-label="Ciclo día y noche">
            <div className="row">
               <strong>Hora</strong>
               <time className="grow">{time}</time>
               <button
                  title={action}
                  aria-label={action}
                  onClick={() => change({ playing: !playing })}
               >
                  {playing ? <Pause size={17} /> : <Play size={17} />}
               </button>
               <Select
                  label="Velocidad y duración del ciclo"
                  value={String(speed)}
                  change={(value) => change({ speed: Number(value) })}
               >
                  {[1, 10, 60].map((factor) => {
                     const duration = cycleSeconds / factor;
                     return (
                        <option key={factor} value={factor}>
                           {factor}× · {duration >= 60 ? duration / 60 + ' min' : duration + ' s'}
                        </option>
                     );
                  })}
               </Select>
            </div>
            <input
               className="time-slider"
               style={timeline}
               type="range"
               aria-label="Hora del día"
               aria-valuetext={time + ', ' + phase.name}
               min={0}
               max={dayMinutes - 1}
               value={minute}
               onChange={(event) => change({ minute: event.target.valueAsNumber, playing: false })}
            />
            <div className="climate-presets">
               {phases.map((item) => (
                  <button
                     key={item.name}
                     title={item.name + ' · ' + clock(item.hour * 60)}
                     aria-pressed={phase === item}
                     onClick={() => change({ minute: item.hour * 60, playing: false })}
                  >
                     <item.icon size={18} />
                     {item.name}
                  </button>
               ))}
            </div>
            {lit && (
               <Percentage
                  label="Brillo"
                  value={brightness}
                  change={(brightness) => change({ brightness })}
               />
            )}
         </div>
         <div className="climate" role="group" aria-label="Clima">
            <div className="row">
               <strong className="grow">Clima</strong>
               {weather !== 'clear' && (
                  <label className="row animate-weather">
                     <input
                        type="checkbox"
                        checked={animate}
                        onChange={(event) => change({ animate: event.target.checked })}
                     />
                     Animar precipitación
                  </label>
               )}
            </div>
            <div className="climate-presets">
               {weatherPresets.map(([value, label, Icon]) => (
                  <button
                     key={value}
                     aria-pressed={weather === value}
                     onClick={() => change({ weather: value })}
                  >
                     <Icon size={18} />
                     {label}
                  </button>
               ))}
            </div>
            <Percentage label="Nubosidad" value={clouds} change={(clouds) => change({ clouds })} />
            {weather !== 'clear' && (
               <Percentage
                  label="Intensidad"
                  value={intensity}
                  change={(intensity) => change({ intensity })}
               />
            )}
            <button className="climate-reset" onClick={climate.reset}>
               <RotateCcw size={16} />
               Restablecer hora, brillo y clima
            </button>
         </div>
      </>
   );
}
