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
   X,
} from 'lucide-react';
import {
   type ReactNode,
   useEffect,
   useEffectEvent,
   useLayoutEffect,
   useMemo,
   useRef,
   useState,
} from 'react';

import type { Build, Point, Zone } from '../shared/types.ts';
import { keyLabel } from './bindings.ts';
import { BlockPanel } from './BlockPanel.tsx';
import { message } from './client.ts';
import { ClimateControls } from './ClimateControls.tsx';
import { Dialog, ViewPanel } from './Controls.tsx';
import { DisplayOptions } from './DisplayOptions.tsx';
import { KeyBindings } from './KeyBindings.tsx';
import { LayerTools } from './LayerTools.tsx';
import { ProjectsLink } from './ProjectsLink.tsx';
import type { DisplayMode } from './scene/display.ts';
import type { Scene } from './scene/index.ts';
import type { Inspection } from './scene/inspection.ts';
import type { Mode } from './scene/motion.ts';
import { SoundControls, SoundPanel } from './SoundControls.tsx';
import { useBindings } from './useBindings.ts';

type Panel = 'pause' | 'controls' | 'appearance' | 'sound';

/** Show complete views in sequence, coalescing only pending batches of the same live draft.
 * @param props View context.
 * @param props.onOpen Reveal the first rendered frame or the initial error. No inputs.
 * @param props.surroundings Noninteractive geometry outside the active zone.
 * @param props.zone Active map selection for framing an empty scene.
 * @param props.mode Navigation mode shared with the project viewer.
 * @param props.select Receives the requested navigation mode.
 * @param props.liveOverlay Noninteractive draft status displayed in flight.
 * @param props.liveSettings Observation preferences accessible while flight is paused.
 * @param props.segment Whether the current model represents a newly accepted live batch.
 * @param props.draftId Identifier of the active proposal, absent outside live flight.
 * @param props.mapPanel Navigation tools displayed below the minimized inventory in orbit mode.
 * @param props.mapAction Map launcher or active coordinate selection controls.
 * @param props.build Snapshot to visualize, never mutated.
 * @param props.display Lighting mode for the 3D model and its brightness controls.
 * @param props.setDisplay Receives the new viewer and gallery lighting mode.
 * @param props.hidden Keep the orbit and layer controls mounted while consulting the guide.
 * @param props.cut Current inclusive layer cutoff, absent for the complete model.
 * @param props.slice Receives a cutoff or undefined to restore the full model.
 * @param props.openGuide Show the guide at the shared cutoff or resume saved progress. No inputs.
 * @param props.target Optional destination to frame and use for first-person navigation.
 * @param props.walk Enter the full scene on foot when a new destination arrives.
 * @param props.leavePlace Return from the current zone to the complete project.
 * @param props.pick Receives a clicked voxel while editing map coordinates.
 * @returns A 3D view with first-person controls available through the pause menu.
 */
export function Viewport({
   onOpen,
   surroundings,
   zone,
   mode,
   select,
   liveOverlay,
   liveSettings,
   draftId,
   segment = false,
   mapPanel,
   mapAction,
   build,
   display,
   setDisplay,
   hidden,
   cut,
   slice,
   openGuide,
   target,
   walk,
   leavePlace,
   pick: choose,
}: {
   onOpen: () => void;
   surroundings?: Build;
   zone?: Zone;
   mode: Mode;
   select: (mode: Mode) => void;
   liveOverlay?: ReactNode;
   liveSettings?: ReactNode;
   segment?: boolean;
   draftId?: string;
   mapPanel: ReactNode;
   mapAction: ReactNode;
   build: Build;
   display: DisplayMode;
   setDisplay: (mode: DisplayMode) => void;
   hidden: boolean;
   cut?: number;
   slice: (cut?: number) => void;
   openGuide: () => void;
   target?: Point;
   walk: boolean;
   leavePlace?: () => void;
   pick?: (at: Point) => void;
}) {
   const arrival = useRef<Point | undefined>(undefined);
   const host = useRef<HTMLDivElement>(null);
   const { reset: resetKey } = useBindings();
   const draft = !!draftId;
   const model = useMemo(
      () => ({ build, surroundings, zone, draft, segment }),
      [build, surroundings, zone, draft, segment]
   );
   const [scene, set] = useState<Scene>();
   const stream = scene && segment && draftId ? draftId : model;
   type Update = { controller: AbortController; next?: typeof model };
   const loading = useRef<Update | undefined>(undefined);
   const [presented, present] = useState(build);
   const [panel, setPanel] = useState<Panel | null>(null);
   const [soundIssue, setSoundIssue] = useState('');
   const [grid, toggle] = useState(true);
   const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement);
   const [error, fail] = useState('');
   const [inspect, pick] = useState<Inspection | null>(null);
   const [elevation, setElevation] = useState<number>();
   const top = useMemo(
      () =>
         build.count
            ? build.blocks.reduce((max, b) => Math.max(max, b[1]), -32768)
            : (build.layers?.seaLevel ?? 0),
      [build]
   );
   const layer = cut ?? top;
   const choosing = !!choose;
   /** Capture a cell only once the requested map is on screen.
    * @param at Clicked voxel in absolute project coordinates.
    * @returns Whether the map editor consumed the click.
    */
   const capture = useEffectEvent((at: Point) => {
      if (!choose) return false;
      if (presented === build) choose(at);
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
   useLayoutEffect(() => {
      scene?.layer(cut ?? Infinity, build);
   }, [scene, cut, build]);
   useLayoutEffect(() => {
      return () => {
         loading.current?.controller.abort();
         loading.current = undefined;
      };
   }, [scene, stream, zone, target, display, walk, select]);
   useLayoutEffect(() => {
      if (loading.current) {
         loading.current.next = model;
         return;
      }
      const node = host.current;
      const task: Update = { controller: new AbortController(), next: model };
      loading.current = task;
      const { signal } = task.controller;
      /** Activate one complete model before entering a requested walking destination.
       * @param view Saved geometry or the latest accumulated proposal.
       * @returns Completion once the latest view is ready, cancelled or reported.
       */
      async function show(view: typeof model) {
         if (!node) return;
         try {
            if (scene) {
               await scene.update(view, target, signal);
               if (!signal.aborted && walk && target && arrival.current !== target) {
                  arrival.current = target;
                  select('walk');
               }
            } else {
               const { mountScene } = await import('./scene/index.ts');
               signal.throwIfAborted();
               const instance = await mountScene(
                  node,
                  view,
                  display,
                  pick,
                  () => setPanel('pause'),
                  setSoundIssue,
                  setElevation,
                  capture,
                  onOpen,
                  signal
               );
               if (signal.aborted) instance.dispose();
               else set(instance);
            }
            if (!signal.aborted) {
               present(view.build);
               fail('');
            }
         } catch (error) {
            if (!signal.aborted) {
               fail(message(error));
               if (!scene) onOpen();
            }
         }
      }
      /** Let the active frame finish and keep at most one newer complete proposal. No inputs.
       * @returns Completion when caught up or superseded by a different view.
       */
      async function drain() {
         while (task.next && !signal.aborted) {
            const view = task.next;
            task.next = undefined;
            await show(view);
         }
         if (loading.current === task) loading.current = undefined;
      }
      void drain();
   }, [scene, model, stream, zone, target, display, walk, select, onOpen]);
   useLayoutEffect(() => () => scene?.dispose(), [scene]);
   useLayoutEffect(() => {
      scene?.appearance(display);
   }, [scene, display]);
   useEffect(() => {
      if (choosing) select('orbit');
   }, [choosing, select]);
   useLayoutEffect(() => {
      if (!panel) scene?.mode(mode);
   }, [mode, panel, scene]);
   const canLeave = !hidden && mode === 'orbit' && !mapPanel && !choosing && !!leavePlace;
   useEffect(() => {
      if (!canLeave || !leavePlace) return;
      /** Leave one level of focus after any open dialog or popover has been dismissed.
       * @param event Keyboard input from the active window.
       * @returns Nothing.
       */
      function escape(event: KeyboardEvent) {
         if (
            event.key !== 'Escape' ||
            event.defaultPrevented ||
            event.repeat ||
            document.querySelector('dialog[open], :popover-open') ||
            (event.target instanceof HTMLElement &&
               event.target.closest('input,textarea,select,[contenteditable]'))
         )
            return;
         event.preventDefault();
         leavePlace?.();
      }
      window.addEventListener('keydown', escape);
      return () => window.removeEventListener('keydown', escape);
   }, [canLeave, leavePlace]);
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
   /** Leave fullscreen and open the guide at the current cut, or resume progress. No inputs.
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
   const controls = (
      <>
         <KeyBindings />
         <p className="muted">
            Usa el clic izquierdo o derecho para interactuar con el bloque resaltado.
         </p>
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
         className="reset-position"
         type="button"
         title={'Restablecer posición (' + keyLabel(resetKey) + ')'}
         aria-label="Restablecer posición"
         onClick={scene?.reset}
      >
         <RotateCcw size={19} />
      </button>
   );
   return (
      <section
         className="viewport"
         data-map={!!mapPanel && !choosing}
         data-immersive={mode !== 'orbit'}
         hidden={hidden}
      >
         <div ref={host} className="canvas" />
         {error ? (
            <div className="center overlay">
               <p className="error">{error}</p>
               {mapAction}
               {mode === 'orbit' ? (
                  <button className="btn" onClick={guide} disabled={!build.count}>
                     <BookOpen size={18} />
                     Guía por capas
                  </button>
               ) : (
                  <button className="btn" onClick={exit}>
                     <Orbit size={18} />
                     Salir a órbita
                  </button>
               )}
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
                     {choose ? (
                        <div className="mode float">{mapAction}</div>
                     ) : (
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
                                 disabled={!!mapPanel && value !== 'orbit'}
                                 aria-pressed={mode === value}
                                 onClick={() => select(value)}
                              >
                                 <Icon size={17} />
                                 {label}
                              </button>
                           ))}
                           {resetPosition}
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
                        <ViewPanel title="Apariencia" icon={<Palette size={19} />}>
                           {appearance}
                        </ViewPanel>
                        <SoundPanel issue={soundIssue} />
                        <ViewPanel title="Controles" icon={<Keyboard size={19} />}>
                           {controls}
                        </ViewPanel>
                     </div>
                     {canLeave && (
                        <div className="focus-exit float">
                           <button onClick={leavePlace} aria-keyshortcuts="Escape">
                              <X size={16} />
                              Salir de la zona
                              <kbd aria-hidden="true">Esc</kbd>
                           </button>
                        </div>
                     )}
                     <LayerTools
                        mapAction={!choose && mapAction}
                        grid={grid}
                        toggleGrid={() => {
                           scene.grid(!grid);
                           toggle(!grid);
                        }}
                        bottom={Math.min(layer, top - Math.max(1, build.size[1]) + 1)}
                        top={Math.max(layer, top)}
                        seaLevel={build.layers?.seaLevel}
                        layer={layer}
                        change={(y) => {
                           slice(y < top ? y : undefined);
                        }}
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
                        {mode === 'fly' && liveOverlay}
                     </>
                  )
               )}
            </>
         )}
         {mode === 'orbit' && <ProjectsLink />}
         <div className="map-dock" data-open={!!mapPanel}>
            {scene && !error && (
               <BlockPanel
                  build={draft ? presented : build}
                  block={inspect}
                  mode={mode}
                  elevation={elevation}
                  minimized={!!mapPanel}
               />
            )}
            {mapPanel}
         </div>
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
               {mode === 'fly' && liveSettings}
               <div className="pause-settings">
                  <button className="btn" onClick={exit}>
                     <Orbit size={18} />
                     Salir a órbita
                  </button>
                  <ProjectsLink variant="pause" />
               </div>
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
               {controls}
            </Dialog>
         )}
      </section>
   );
}
