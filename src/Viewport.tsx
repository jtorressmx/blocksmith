import {
   CircleHelp,
   Footprints,
   Grid3x3,
   Layers,
   LoaderCircle,
   Maximize,
   Minus,
   Orbit,
   Plus,
   Scan,
   Send,
   X,
} from 'lucide-react';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';

import type { Build, Point } from '../shared/types.ts';
import { message } from './client.ts';
import { Dialog } from './Controls.tsx';
import type { DisplayMode } from './scene/display.ts';
import type { Scene } from './scene/index.ts';

type Mode = 'orbit' | 'walk' | 'fly';

/** Mount the interactive model and display camera, grid and layer controls.
 * @param props View context.
 * @param props.build Snapshot to visualize, never mutated.
 * @param props.display Lighting mode for the 3D model.
 * @returns A resizable 3D view with navigation help.
 */
export function Viewport({ build, display }: { build: Build; display: DisplayMode }) {
   const host = useRef<HTMLDivElement>(null);
   const [scene, set] = useState<Scene>();
   const [mode, select] = useState<Mode>('orbit');
   const [grid, toggle] = useState(true);
   const [help, show] = useState(false);
   const [error, fail] = useState('');
   const [inspect, pick] = useState<{ state: string; position: Point } | null>(null);
   const top = useMemo(
      () => build.blocks.reduce((max, b) => Math.max(max, b[1]), -32768),
      [build.blocks]
   );
   const [layer, slice] = useState(top);
   /** Reapply retained controls when a refreshed renderer replaces its WebGL canvas.
    * @param instance Newly mounted scene in orbit mode.
    * @returns Nothing.
    */
   const attach = useEffectEvent((instance: Scene) => {
      if (!grid) instance.grid(false);
      if (layer !== top) instance.layer(layer);
      select('orbit');
      pick(null);
      fail('');
      set(instance);
   });
   useEffect(() => {
      const node = host.current;
      if (!node) return;
      let active = true,
         view: Scene | undefined;
      void import('./scene/index.ts')
         .then(({ mountScene }) => mountScene(node, build, display, pick, () => select('orbit')))
         .then((instance) => {
            if (!active) {
               instance.dispose();
               return;
            }
            view = instance;
            attach(instance);
         })
         .catch((e) => {
            if (active) fail(message(e));
         });
      return () => {
         active = false;
         view?.dispose();
      };
   }, [build, display]);
   /** Enter navigation and request pointer lock on a direct click.
    * @param next Desired mode.
    * @returns Nothing.
    */
   function switchMode(next: Mode) {
      scene?.mode(next);
      select(next);
   }
   return (
      <section className="viewport">
         <div ref={host} className="canvas" />
         {error ? (
            <div className="center overlay">{error}</div>
         ) : !scene ? (
            <div className="center overlay">
               <LoaderCircle className="spin" />
               Cargando modelo
            </div>
         ) : (
            <>
               {mode === 'orbit' ? (
                  <>
                     <div className="mode float row">
                        {(
                           [
                              ['orbit', 'Órbita', Orbit],
                              ['walk', 'Caminar', Footprints],
                              ['fly', 'Vuelo libre', Send],
                           ] as const
                        ).map(([value, label, Icon]) => (
                           <button
                              key={value}
                              aria-pressed={mode === value}
                              onClick={() => switchMode(value)}
                           >
                              <Icon size={17} />
                              {label}
                           </button>
                        ))}
                     </div>
                     <div className="camera float">
                        <button
                           title="Acercar"
                           aria-label="Acercar"
                           onClick={() => scene.zoom(1.25)}
                        >
                           <Plus size={19} />
                        </button>
                        <button title="Alejar" aria-label="Alejar" onClick={() => scene.zoom(0.8)}>
                           <Minus size={19} />
                        </button>
                        <button
                           title="Centrar modelo"
                           aria-label="Centrar modelo"
                           onClick={() => scene.reset()}
                        >
                           <Scan size={19} />
                        </button>
                        <button
                           title="Cuadrícula"
                           aria-label="Cuadrícula"
                           aria-pressed={grid}
                           onClick={() => {
                              scene.grid(!grid);
                              toggle(!grid);
                           }}
                        >
                           <Grid3x3 size={18} />
                        </button>
                        {document.fullscreenEnabled && (
                           <button
                              title="Pantalla completa"
                              aria-label="Pantalla completa"
                              onClick={(e) => {
                                 if (document.fullscreenElement) void document.exitFullscreen();
                                 else void e.currentTarget.closest('section')?.requestFullscreen();
                              }}
                           >
                              <Maximize size={18} />
                           </button>
                        )}
                        <button title="Controles" aria-label="Controles" onClick={() => show(true)}>
                           <CircleHelp size={19} />
                        </button>
                     </div>
                     <div className="layers float row">
                        <Layers size={18} />
                        <span>Capa Y {layer}</span>
                        <input
                           aria-label="Capa superior visible"
                           type="range"
                           min={top - build.size[1] + 1}
                           max={top}
                           value={layer}
                           onChange={(e) => {
                              const y = e.target.valueAsNumber;
                              scene.layer(y);
                              slice(y);
                           }}
                        />
                     </div>
                  </>
               ) : (
                  <>
                     <button className="escape float" onClick={() => switchMode('orbit')}>
                        <X size={16} />
                        Salir · Esc
                     </button>
                     <div className="crosshair" aria-hidden="true" />
                     <div className="instructions float">
                        WASD para moverte ·{' '}
                        {mode === 'walk'
                           ? 'Espacio para saltar · Shift para correr'
                           : 'Espacio para subir · Shift para bajar · Atraviesa los bloques'}
                     </div>
                  </>
               )}
               {inspect && (
                  <div className="readout float">
                     <strong>{inspect.state.split('[')[0]}</strong>
                     <span>XYZ &nbsp; {inspect.position.join(' / ')}</span>
                  </div>
               )}
            </>
         )}
         {help && (
            <Dialog title="Controles de la vista" close={() => show(false)}>
               <p>
                  <b>Órbita.</b> Arrastra para rotar, usa el botón derecho para desplazar y la rueda
                  para acercarte. Haz doble clic en un bloque para centrarlo.
               </p>
               <p>
                  <b>Caminar.</b> Mueve el ratón para mirar y pulsa W, A, S o D para avanzar o
                  moverte de lado. Salta con Espacio y corre con Shift.
               </p>
               <p>
                  <b>Vuelo libre.</b> Atraviesa paredes con WASD. Sube con Espacio o E y baja con
                  Shift o Q. Si el navegador no permite capturar el ratón, arrastra para mirar.
               </p>
               <p>
                  Esc vuelve a la órbita. El control de capa oculta los bloques superiores sin
                  modificar la construcción.
               </p>
            </Dialog>
         )}
      </section>
   );
}
