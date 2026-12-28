import {
   ArrowLeft,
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
   Pause,
   Play,
   Plus,
   Send,
} from 'lucide-react';
import {
   useEffect,
   useEffectEvent,
   useId,
   useLayoutEffect,
   useMemo,
   useRef,
   useState,
} from 'react';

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

type Panel = 'pause' | 'controls' | 'appearance';

/** Describe the active movement keys and how to look around when the pointer is free.
 * @param props Immersive view state.
 * @param props.mode Active first-person camera mode.
 * @returns Mode-specific shortcuts and a mouse hint when capture is unavailable.
 */
function MovementHints({ mode }: { mode: Exclude<Mode, 'orbit'> }) {
   const keys = useBindings();
   const [free, setFree] = useState(false);
   useEffect(() => {
      /** Reflect the browser's current capture state. No inputs.
       * @returns Nothing.
       */
      function sync() {
         setFree(!document.pointerLockElement);
      }
      sync();
      document.addEventListener('pointerlockchange', sync);
      return () => document.removeEventListener('pointerlockchange', sync);
   }, []);
   return (
      <div className="instructions float">
         {free && <span>Haz clic para capturar el ratón o arrastra para mirar</span>}
         <span>{movement.map((action) => keyLabel(keys[action])).join(' ')} para moverte</span>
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
 * @returns A 3D view with controls and appearance settings accessible from orbit and pause.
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
   const [panel, setPanel] = useState<Panel | null>(null);
   const [grid, toggle] = useState(true);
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
      if (!grid) instance.grid(false);
      if (layer !== top) instance.layer(layer);
      select('orbit');
      setPanel(null);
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
            mountScene(node, build, initialDisplay.current, pick, () => setPanel('pause'))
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
   useLayoutEffect(() => {
      if (!panel) scene?.mode(mode);
   }, [mode, panel, scene]);
   /** Dismiss settings to the originating view or resume from the pause menu. No inputs.
    * @returns Nothing.
    */
   function back() {
      setPanel(mode === 'orbit' || panel === 'pause' ? null : 'pause');
   }
   /** Close the menu and return to the saved orbit position. No inputs.
    * @returns Nothing.
    */
   function exit() {
      select('orbit');
      setPanel(null);
   }
   /** Leave a fullscreen canvas before switching to the guide. No inputs.
    * @returns Completion once the guide can be displayed.
    */
   async function guide() {
      if (document.fullscreenElement) await document.exitFullscreen();
      openGuide();
   }
   const appearance = scene && (
      <>
         <DisplayOptions display={display} setDisplay={setDisplay} />
         <ClimateControls climate={scene.climate} lit={display === 'lit'} />
      </>
   );
   const returnToMenu = mode !== 'orbit' && (
      <button className="btn" onClick={back}>
         <ArrowLeft size={18} />
         Volver al menú
      </button>
   );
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
                              onClick={() => select(value)}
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
                           {appearanceOpen && appearance}
                        </div>
                        <button
                           title="Controles"
                           aria-label="Controles"
                           onClick={() => setPanel('controls')}
                        >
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
                  !panel && (
                     <>
                        <button
                           className="escape float"
                           onClick={scene.pause}
                           aria-keyshortcuts="Escape"
                        >
                           <Pause size={16} />
                           Pausa · Esc
                        </button>
                        <div className="crosshair" aria-hidden="true" />
                        <MovementHints mode={mode} />
                     </>
                  )
               )}
               <BlockPanel build={build} block={inspect} immersive={mode !== 'orbit'} />
            </>
         )}
         {panel === 'pause' && (
            <Dialog variant="menu" title="Pausa" close={back}>
               <button className="btn primary" onClick={back}>
                  <Play size={18} />
                  Reanudar
               </button>
               <div className="pause-settings">
                  <button className="btn" onClick={() => setPanel('controls')}>
                     <Keyboard size={18} />
                     Controles
                  </button>
                  <button className="btn" onClick={() => setPanel('appearance')}>
                     <Palette size={18} />
                     Apariencia
                  </button>
               </div>
               <button className="btn" onClick={exit}>
                  <Orbit size={18} />
                  Salir a órbita
               </button>
            </Dialog>
         )}
         {panel === 'appearance' && (
            <Dialog title="Apariencia" close={back}>
               <div>{appearance}</div>
               {returnToMenu}
            </Dialog>
         )}
         {panel === 'controls' && (
            <Dialog title="Controles de la vista" close={back}>
               <KeyBindings />
               <details className="view-help">
                  <summary>Ratón y cámara</summary>
                  <p>
                     En órbita, arrastra para girar y usa el botón derecho para desplazar la vista.
                     Usa la rueda para acercarte o haz doble clic en un bloque para centrarlo.
                  </p>
                  <p>
                     Al caminar o volar, mueve el ratón para mirar. Si el cursor sigue visible, haz
                     clic en la escena para capturarlo o arrastra para mirar. En vuelo puedes
                     atravesar los bloques. Pulsa Esc para pausar. Desde el menú puedes reanudar o
                     salir a órbita.
                  </p>
               </details>
               {returnToMenu}
            </Dialog>
         )}
      </section>
   );
}
