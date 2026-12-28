import {
   BookOpen,
   Footprints,
   Keyboard,
   LoaderCircle,
   LocateFixed,
   Maximize,
   Minimize,
   Minus,
   Orbit,
   Palette,
   Plus,
   Send,
   Volume2,
   VolumeX,
   X,
} from 'lucide-react';
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState } from 'react';

import type { Build } from '../shared/types.ts';
import { keyLabel, movement } from './bindings.ts';
import { BlockPanel } from './BlockPanel.tsx';
import { message } from './client.ts';
import { ClimateControls } from './ClimateControls.tsx';
import { Dialog } from './Controls.tsx';
import { DisplayOptions } from './DisplayOptions.tsx';
import { KeyBindings } from './KeyBindings.tsx';
import { LayerTools } from './LayerTools.tsx';
import type { DisplayMode } from './scene/display.ts';
import type { Scene } from './scene/index.ts';
import type { Inspection } from './scene/inspection.ts';
import type { Mode } from './scene/motion.ts';
import { useBindings } from './useBindings.ts';

/** Describe the primary keys for each movement mode while the cursor is captured.
 * @param props Immersive view state.
 * @param props.mode Active first-person camera mode.
 * @returns The primary keyboard shortcuts for the selected mode.
 */
function MovementHints({ mode }: { mode: Exclude<Mode, 'orbit'> }) {
   const keys = useBindings();
   return (
      <div className="instructions float">
         <span>{movement.map((action) => keyLabel(keys[action])).join(' ')} para moverte</span>
         <span>Clic o {keyLabel(keys.interact)} para interactuar</span>
         {mode === 'walk' ? (
            <>
               <span>{keyLabel(keys.jump)} para saltar</span>
               <span>{keyLabel(keys.crouch)} para agacharte</span>
               <span>{keyLabel(keys.run)} para correr</span>
            </>
         ) : (
            <>
               <span>{keyLabel(keys.jump)} para subir</span>
               <span>{keyLabel(keys.crouch)} para bajar</span>
            </>
         )}
      </div>
   );
}

/** Mount the interactive model and display camera, environment, grid and layer controls.
 * @param props View context.
 * @param props.build Snapshot to visualize, never mutated.
 * @param props.display Lighting mode for the 3D model and its brightness controls.
 * @param props.setDisplay Receives the new viewer and gallery lighting mode.
 * @param props.hidden Keep the orbit and layer controls mounted while consulting the guide.
 * @param props.openGuide Show the layer guide without arguments.
 * @returns A resizable 3D view with navigation help.
 */
export function Viewport({
   build,
   display,
   setDisplay,
   hidden,
   openGuide,
}: {
   build: Build;
   display: DisplayMode;
   setDisplay: (mode: DisplayMode) => void;
   hidden: boolean;
   openGuide: () => void;
}) {
   const host = useRef<HTMLDivElement>(null);
   const appearanceId = useId();
   const [appearanceOpen, setAppearanceOpen] = useState(false);
   const initialDisplay = useRef(display);
   const [scene, set] = useState<Scene>();
   const [mode, select] = useState<Mode>('orbit');
   const [muted, setMuted] = useState(false);
   const [grid, toggle] = useState(true);
   const [help, show] = useState(false);
   const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement);
   const [error, fail] = useState('');
   const [inspect, pick] = useState<Inspection | null>(null);
   const top = useMemo(
      () => build.blocks.reduce((max, b) => Math.max(max, b[1]), -32768),
      [build.blocks]
   );
   const [layer, slice] = useState(top);
   useEffect(() => {
      /** Reflect fullscreen changes, including leaving with Escape. No inputs.
       * @returns Nothing.
       */
      function sync() {
         setFullscreen(!!document.fullscreenElement);
      }
      document.addEventListener('fullscreenchange', sync);
      return () => document.removeEventListener('fullscreenchange', sync);
   }, []);
   /** Reapply retained controls when a refreshed renderer replaces its WebGL canvas.
    * @param instance Newly mounted scene in orbit mode.
    * @returns Nothing.
    */
   const attach = useEffectEvent((instance: Scene) => {
      if (muted) instance.mute(true);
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
         .then(({ mountScene }) =>
            mountScene(node, build, initialDisplay.current, pick, () => select('orbit'))
         )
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
   }, [build]);
   useEffect(() => {
      scene?.appearance(display);
   }, [scene, display]);
   /** Enter navigation and request pointer lock on a direct click.
    * @param next Desired mode.
    * @returns Nothing.
    */
   function switchMode(next: Mode) {
      scene?.mode(next);
      select(next);
   }
   /** Leave a fullscreen canvas before switching to the guide. No inputs.
    * @returns Completion once the guide can be displayed.
    */
   async function guide() {
      if (document.fullscreenElement) await document.exitFullscreen();
      openGuide();
   }
   return (
      <section className="viewport" hidden={hidden}>
         <div ref={host} className="canvas" />
         {error ? (
            <div className="center overlay">
               <p className="error">{error}</p>
               <button className="btn" onClick={openGuide}>
                  <BookOpen size={18} />
                  Guía por capas
               </button>
            </div>
         ) : !scene ? (
            <div className="center overlay">
               <LoaderCircle className="spin" />
               Cargando modelo
            </div>
         ) : (
            <>
               {mode === 'orbit' ? (
                  <>
                     <div className="mode float row" role="group" aria-label="Movimiento">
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
                     <div className="camera float" role="group" aria-label="Zoom">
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
                     </div>
                     <div className="view-tools float row" role="group" aria-label="Vista">
                        <button
                           title="Centrar modelo"
                           aria-label="Centrar modelo"
                           onClick={() => scene.reset()}
                        >
                           <LocateFixed size={19} />
                        </button>
                        {document.fullscreenEnabled && (
                           <button
                              title={
                                 fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'
                              }
                              aria-label={
                                 fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'
                              }
                              onClick={(e) => {
                                 if (document.fullscreenElement) void document.exitFullscreen();
                                 else void e.currentTarget.closest('section')?.requestFullscreen();
                              }}
                           >
                              {fullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
                           </button>
                        )}
                        <button
                           className="appearance-trigger"
                           title="Apariencia"
                           aria-label="Apariencia"
                           popoverTarget={appearanceId}
                        >
                           <Palette size={19} />
                        </button>
                        <div
                           className="appearance float"
                           id={appearanceId}
                           popover="auto"
                           role="group"
                           aria-label="Apariencia"
                           onBeforeToggle={(event) => setAppearanceOpen(event.newState === 'open')}
                        >
                           <strong>Apariencia</strong>
                           <DisplayOptions display={display} setDisplay={setDisplay} />
                           {appearanceOpen && (
                              <ClimateControls climate={scene.climate} lit={display === 'lit'} />
                           )}
                        </div>
                        <button
                           title={muted ? 'Activar sonidos' : 'Silenciar sonidos'}
                           aria-label="Silenciar sonidos"
                           aria-pressed={muted}
                           onClick={() => {
                              scene.mute(!muted);
                              setMuted(!muted);
                           }}
                        >
                           {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
                        </button>
                        <button title="Controles" aria-label="Controles" onClick={() => show(true)}>
                           <Keyboard size={19} />
                        </button>
                     </div>
                     <LayerTools
                        grid={grid}
                        toggleGrid={() => {
                           scene.grid(!grid);
                           toggle(!grid);
                        }}
                        bottom={top - build.size[1] + 1}
                        top={top}
                        layer={layer}
                        change={(y) => {
                           scene.layer(y);
                           slice(y);
                        }}
                        openGuide={guide}
                     />
                  </>
               ) : (
                  <>
                     <button className="escape float" onClick={() => switchMode('orbit')}>
                        <X size={16} />
                        Salir (Esc)
                     </button>
                     <div className="crosshair" aria-hidden="true" />
                     <MovementHints mode={mode} />
                  </>
               )}
               <BlockPanel build={build} block={inspect} immersive={mode !== 'orbit'} />
            </>
         )}
         {help && (
            <Dialog title="Controles de la vista" close={() => show(false)}>
               <KeyBindings />
               <details className="view-help">
                  <summary>Ratón y cámara</summary>
                  <p>
                     Haz clic con el botón izquierdo o derecho para abrir puertas, accionar palancas
                     o usar otros bloques. Los cambios duran hasta que cierres el modelo.
                  </p>
                  <p>
                     En órbita, arrastra para girar o arrastra con el botón derecho para desplazar
                     la vista. Usa la rueda para acercarte o haz doble clic en un bloque para
                     centrarlo.
                  </p>
                  <p>
                     Al caminar o volar, mueve el ratón para mirar. Si el cursor sigue visible,
                     arrastra para mirar. En vuelo puedes atravesar los bloques. Pulsa Esc para
                     volver a la órbita.
                  </p>
               </details>
            </Dialog>
         )}
      </section>
   );
}
