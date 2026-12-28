import {
   ArrowLeft,
   BookOpen,
   Footprints,
   Keyboard,
   LoaderCircle,
   Maximize,
   Minimize,
   Minus,
   Orbit,
   Palette,
   Pause,
   Play,
   Plus,
   RotateCcw,
   Send,
   Volume2,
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

import type { Build, Point } from '../shared/types.ts';
import { keyLabel } from './bindings.ts';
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
import { SoundControls, SoundPanel } from './SoundControls.tsx';
import { useBindings } from './useBindings.ts';

type Panel = 'pause' | 'controls' | 'appearance' | 'sound';

/** Mount the interactive model and display camera, environment, grid and layer controls.
 * @param props View context.
 * @param props.build Snapshot to visualize, never mutated.
 * @param props.display Lighting mode for the 3D model and its brightness controls.
 * @param props.setDisplay Receives the new viewer and gallery lighting mode.
 * @param props.hidden Keep the orbit and layer controls mounted while consulting the guide.
 * @param props.openGuide Show the layer guide without arguments.
 * @param props.target Optional destination to frame and use for first-person navigation.
 * @param props.pick Receives a clicked voxel while editing map coordinates.
 * @returns A 3D view with first-person controls available through the pause menu.
 */
export function Viewport({
   build,
   display,
   setDisplay,
   hidden,
   openGuide,
   target,
   pick: choose,
}: {
   build: Build;
   display: DisplayMode;
   setDisplay: (mode: DisplayMode) => void;
   hidden: boolean;
   openGuide: () => void;
   target?: Point;
   pick?: (at: Point) => void;
}) {
   const host = useRef<HTMLDivElement>(null);
   const { reset: resetKey } = useBindings();
   const appearanceId = useId();
   const [appearanceOpen, setAppearanceOpen] = useState(false);
   const initialDisplay = useRef(display);
   const [scene, set] = useState<Scene>();
   const [mode, select] = useState<Mode>('orbit');
   const [panel, setPanel] = useState<Panel | null>(null);
   const [soundIssue, setSoundIssue] = useState('');
   const [grid, toggle] = useState(true);
   const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement);
   const [error, fail] = useState('');
   const [inspect, pick] = useState<Inspection | null>(null);
   const top = useMemo(
      () => build.blocks.reduce((max, b) => Math.max(max, b[1]), -32768),
      [build.blocks]
   );
   const [layer, slice] = useState(top);
   const choosing = !!choose;
   /** Capture a cell on request and leave ordinary interactions unchanged.
    * @param at Clicked voxel in absolute project coordinates.
    * @returns Whether the map editor consumed the click.
    */
   const capture = useEffectEvent((at: Point) => {
      if (!choose) return false;
      choose(at);
      return true;
   });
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
      setSoundIssue('');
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
            mountScene(
               node,
               build,
               initialDisplay.current,
               pick,
               () => setPanel('pause'),
               setSoundIssue,
               capture
            )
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
   useEffect(() => {
      if (!scene) return;
      scene.mode('orbit');
      select('orbit');
      scene.locate(target);
      scene.layer(top);
      slice(top);
   }, [scene, target, top]);
   useEffect(() => {
      if (choosing) select('orbit');
   }, [choosing]);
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
   const resetPosition = (
      <button
         type="button"
         title={'Restablecer posición (' + keyLabel(resetKey) + ')'}
         aria-label="Restablecer posición"
         onClick={scene?.reset}
      >
         <RotateCcw size={19} />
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
                     {!choose && (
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
                     )}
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
                        {resetPosition}
                        {document.fullscreenEnabled && !choosing && (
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
                           title="Apariencia"
                           aria-label="Apariencia"
                           popoverTarget={appearanceId}
                        >
                           <Palette size={19} />
                        </button>
                        <div
                           className="view-panel float"
                           id={appearanceId}
                           popover="auto"
                           role="group"
                           aria-label="Apariencia"
                           onBeforeToggle={(event) => setAppearanceOpen(event.newState === 'open')}
                        >
                           <strong>Apariencia</strong>
                           {appearanceOpen && appearance}
                        </div>
                        <SoundPanel issue={soundIssue} />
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
                        <div className="immersive-tools float row" role="group" aria-label="Vista">
                           <button
                              onClick={scene.pause}
                              aria-label="Pausar"
                              title="Pausar"
                              aria-keyshortcuts="Escape"
                           >
                              <Pause size={18} />
                           </button>
                           {resetPosition}
                        </div>
                        <div className="crosshair" aria-hidden="true" />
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
               <button className="btn" onClick={() => setPanel('sound')}>
                  <Volume2 size={18} />
                  Sonido
               </button>
               <button className="btn" onClick={scene?.reset}>
                  <RotateCcw size={18} />
                  Restablecer posición
               </button>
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
         {panel === 'sound' && (
            <Dialog title="Sonido" close={back}>
               <SoundControls />
               {soundIssue && (
                  <p className="muted" role="status">
                     {soundIssue}
                  </p>
               )}
               {returnToMenu}
            </Dialog>
         )}
         {panel === 'controls' && (
            <Dialog variant="back" title="Controles de la vista" close={back}>
               <KeyBindings />
               <p className="muted">
                  Usa el clic izquierdo o derecho para interactuar con el bloque resaltado.
               </p>
            </Dialog>
         )}
      </section>
   );
}
