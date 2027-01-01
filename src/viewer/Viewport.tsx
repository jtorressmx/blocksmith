import {
   ArrowLeft,
   Box,
   CloudSun,
   Focus,
   Footprints,
   Grid3x3,
   Keyboard,
   Layers,
   LoaderCircle,
   Map as MapIcon,
   MapPin,
   Maximize,
   Menu,
   Minimize,
   Minus,
   Monitor,
   Navigation,
   Orbit,
   PanelLeftClose,
   Pause,
   Pin,
   Play,
   Plus,
   RotateCcw,
   Volume2,
   X,
} from 'lucide-react';
import {
   type KeyboardEvent as ReactKeyboardEvent,
   type ReactNode,
   useEffect,
   useEffectEvent,
   useLayoutEffect,
   useMemo,
   useRef,
   useState,
} from 'react';
import { createPortal } from 'react-dom';

import type { Build, Point, Zone } from '@shared/types.ts';
import { keyLabel } from '@/preferences/bindings.ts';
import { BlockInfo, BlockPanel, type SidebarSection } from './BlockPanel.tsx';
import { message } from '@/api/client.ts';
import { ClimateControls } from './ClimateControls.tsx';
import { Dialog, ViewPanel } from '@/components/Controls.tsx';
import { type Bounds, noOffset, type Placement, placementOffset } from '@/guide/placement.ts';
import { PlacementDialog } from '@/guide/PlacementDialog.tsx';
import { GraphicsControls } from '@/preferences/GraphicsControls.tsx';
import { KeyBindings } from '@/preferences/KeyBindings.tsx';
import { LayerSelector } from './LayerSelector.tsx';
import type { Place } from '@/viewer/map/MapEditor.tsx';
import { MaterialList } from '@/blocks/Materials.tsx';
import { ModelError } from '@/workshop/ModelError.tsx';
import { ProjectsLink } from '@/app/ProjectsLink.tsx';
import { ContextLostError } from '@/scene/context.ts';
import type { DisplayMode, Graphics } from '@/scene/display.ts';
import type { OrbitTarget } from '@/scene/rendering/framing.ts';
import type { Scene } from '@/scene/index.ts';
import type { Inspection } from '@/scene/inspection.ts';
import type { Mode } from '@/scene/navigation/motion.ts';
import { SoundControls } from '@/preferences/SoundControls.tsx';
import { useBindings } from '@/preferences/useBindings.ts';
import './pause.css';

export type SidebarLayout = 'hidden' | 'floating' | 'pinned';

const sections = [
   ['controls', 'Controles', Keyboard],
   ['location', 'Ubicación', MapPin],
   ['climate', 'Clima', CloudSun],
   ['graphics', 'Gráficos', Monitor],
   ['sound', 'Sonido', Volume2],
   ['layers', 'Capas', Layers],
] as const;
type Panel = 'pause' | (typeof sections)[number][0];

/** Distinguish viewer fullscreen from the native window's F11 mode. No inputs.
 * @returns The fullscreen owner, or null while the project header is available.
 */
function fullscreenMode() {
   if (document.fullscreenElement) return 'viewer';
   return window.matchMedia('(display-mode: fullscreen)').matches ? 'window' : null;
}

/** Show complete views in sequence, coalescing only pending batches of the same live draft.
 * @param props View context.
 * @param props.movementBar Header slot for the sidebar toggle, movement modes or map selection.
 * @param props.locationSettings Optional placement controls for walking and flying.
 * @param props.locationSettings.bounds Full saved model bounds before zone isolation.
 * @param props.locationSettings.value Saved first-person coordinates.
 * @param props.locationSettings.guide Location to copy from the layer guide.
 * @param props.locationSettings.save Receives the chosen first-person placement.
 * @param props.blockLayout Placement of block information while orbiting outside the map.
 * @param props.changeSidebar Receives the requested closed, floating or pinned menu layout.
 * @param props.onOpen Reveal the first rendered frame. No inputs.
 * @param props.onRenderError Receives a scene failure, including recoverable context loss.
 * @param props.surroundings Noninteractive geometry outside the active zone.
 * @param props.zone Active map selection for framing an empty scene.
 * @param props.mode Navigation mode shared with the project viewer.
 * @param props.select Receives the requested navigation mode.
 * @param props.cut Highest visible project Y, absent for the entire model.
 * @param props.slice Receives an inclusive Y cutoff or undefined to show all layers.
 * @param props.liveOverlay Noninteractive draft status displayed in flight.
 * @param props.liveSettings Observation preferences below the exit actions in paused flight.
 * @param props.segment Whether the current model represents a newly accepted live batch.
 * @param props.draftId Identifier of the active proposal, absent outside live flight.
 * @param props.mapPanel Directory or editor replacing the sidebar menu in orbit mode.
 * @param props.locationLabel Current map view when fullscreen hides the project toolbar.
 * @param props.place Saved destination to identify during first-person navigation.
 * @param props.clearFocus Clear the selected waypoint or overhead preset when resetting the orbit.
 * @param props.mapAction Map launcher or active coordinate selection controls.
 * @param props.build Snapshot to visualize, never mutated.
 * @param props.display Lighting mode for the 3D model.
 * @param props.graphics Local resolution, antialiasing and solar shadow preferences.
 * @param props.changeGraphics Receives the updated preferences from orbit or pause.
 * @param props.brightness Global shadow brightness from zero to one.
 * @param props.hidden Keep the scene mounted while consulting the guide or application settings.
 * @param props.retry Recreate the renderer after a failed load. No inputs.
 * @param props.target Optional overhead preset or destination to frame and visit in first person.
 * @param props.walk Enter the full scene on foot when a new destination arrives.
 * @param props.leavePlace Clear the current focus and return to the complete project.
 * @param props.pick Receives a clicked voxel while editing map coordinates.
 * @returns A 3D view and an optional materials page for the current project or zone.
 */
export function Viewport({
   movementBar,
   locationSettings,
   blockLayout,
   changeSidebar,
   onOpen,
   onRenderError,
   surroundings,
   zone,
   mode,
   select,
   cut,
   slice,
   liveOverlay,
   liveSettings,
   draftId,
   segment = false,
   mapPanel,
   locationLabel,
   place,
   clearFocus,
   mapAction,
   build,
   display,
   brightness,
   graphics,
   changeGraphics,
   hidden,
   retry,
   target,
   walk,
   leavePlace,
   pick: choose,
}: {
   movementBar: HTMLDivElement | null;
   locationSettings?: {
      bounds: Bounds;
      value?: Placement;
      guide?: Placement;
      save: (value: Placement) => void;
   };
   blockLayout: SidebarLayout;
   changeSidebar: (layout: SidebarLayout) => void;
   onOpen: () => void;
   onRenderError: (error: unknown) => void;
   surroundings?: Build;
   zone?: Zone;
   mode: Mode;
   cut?: number;
   slice: (height?: number) => void;
   select: (mode: Mode) => void;
   liveOverlay?: ReactNode;
   liveSettings?: ReactNode;
   segment?: boolean;
   draftId?: string;
   mapPanel: ReactNode;
   locationLabel: ReactNode;
   place?: Place;
   clearFocus: () => void;
   mapAction: ReactNode;
   build: Build;
   display: DisplayMode;
   brightness: number;
   graphics: Graphics;
   changeGraphics: (next: Graphics) => void;
   hidden: boolean;
   retry: () => void;
   target?: OrbitTarget;
   walk: boolean;
   leavePlace?: () => void;
   pick?: (at: Point) => void;
}) {
   const arrival = useRef<Point | undefined>(undefined);
   const host = useRef<HTMLDivElement>(null);
   const bindings = useBindings();
   const draft = !!draftId;
   const model = useMemo(
      () => ({ build, surroundings, zone, draft, segment }),
      [build, surroundings, zone, draft, segment]
   );
   const [scene, set] = useState<Scene>();
   const owner = useRef<Scene | undefined>(undefined);
   const deferred = hidden && !scene;
   const stream = scene && segment && draftId ? draftId : model;
   type Update = { controller: AbortController; next?: typeof model };
   const loading = useRef<Update | undefined>(undefined);
   const [presented, present] = useState(build);
   const [panel, setPanel] = useState<Panel | null>(null);
   const pauseOptions = useRef<HTMLDivElement>(null);
   const previousPanel = useRef<Panel | null>(null);
   useLayoutEffect(() => {
      const previous = previousPanel.current;
      previousPanel.current = panel;
      if (panel === 'pause' && previous && previous !== 'pause') {
         pauseOptions.current
            ?.querySelector<HTMLButtonElement>(`button[value="${previous}"]`)
            ?.focus();
      }
   }, [panel]);
   const [soundIssue, setSoundIssue] = useState('');
   const [grid, toggle] = useState(true);
   const [fullscreen, setFullscreen] = useState(fullscreenMode);
   const [error, fail] = useState('');
   const [section, openSection] = useState<SidebarSection>('menu');
   const sidebar = blockLayout !== 'hidden';
   const trigger = useRef<HTMLButtonElement>(null);
   const dock = useRef<HTMLDivElement>(null);
   const [displayed, setDisplayed] = useState(blockLayout);
   if (sidebar && displayed !== blockLayout) setDisplayed(blockLayout);
   const pinned = displayed === 'pinned';
   const closing = !sidebar && displayed !== 'hidden';
   const leaving = closing && mode === 'orbit' && !mapPanel;
   useLayoutEffect(() => {
      if (!closing) return;
      let active = true;
      const panel = leaving ? dock.current?.querySelector('.block-sidebar') : null;
      const transitions = panel?.getAnimations().map((motion) => motion.finished) ?? [];
      void Promise.allSettled(transitions).then(() => {
         if (!active) return;
         setDisplayed('hidden');
         openSection('menu');
      });
      return () => {
         active = false;
      };
   }, [closing, leaving]);
   const inSection = sidebar && section !== 'menu' && mode === 'orbit';
   const [expanded, setExpanded] = useState(false);
   const returnButton = useRef<HTMLButtonElement>(null);
   const opener = useRef<HTMLElement | null>(null);
   const choosing = !!choose;
   const materials = expanded && !hidden && !error && mode === 'orbit';
   const inventoryBuild = draft ? presented : build;
   useLayoutEffect(() => {
      if (materials) returnButton.current?.focus();
      else if (!expanded && opener.current) {
         opener.current.focus();
         opener.current = null;
      }
   }, [materials, expanded]);
   const [inspect, pick] = useState<Inspection | null>(null);
   const [position, setPosition] = useState<Point>();
   const offset =
      mode !== 'orbit' && locationSettings?.value
         ? placementOffset(locationSettings.bounds, locationSettings.value)
         : noOffset;
   const sea = build.layers?.seaLevel;
   const seaY = sea === undefined ? undefined : sea - offset[1];
   const heights = useMemo(() => {
      const occupied = new Set<number>();
      if (build.world && !zone) for (let y = -64; y <= 319; y++) occupied.add(y);
      for (const block of build.blocks) occupied.add(block[1]);
      const ordered = [...occupied].sort((a, b) => a - b);
      if (
         seaY !== undefined &&
         ordered.length > 1 &&
         ordered[0] < seaY &&
         seaY < ordered[ordered.length - 1] &&
         !occupied.has(seaY)
      ) {
         ordered.splice(
            ordered.findIndex((y) => y > seaY),
            0,
            seaY
         );
      }
      return ordered;
   }, [build.blocks, build.world, seaY, zone]);
   const last = heights.length - 1;
   const index =
      cut === undefined || last < 0
         ? last
         : Math.max(
              0,
              heights.findLastIndex((y) => y <= cut)
           );
   const ceiling = index === last ? Infinity : heights[index];
   useLayoutEffect(() => {
      scene?.layer(ceiling, build);
   }, [scene, ceiling, build]);
   /** Keep all layers visible at the top, including new blocks in a live draft.
    * @param next Zero-based index among the available cut heights of the current view.
    * @returns Nothing. Out-of-range steps leave the cut unchanged.
    */
   function go(next: number) {
      if (next >= 0 && next <= last) slice(next === last ? undefined : heights[next]);
   }
   /** Step through layers without overriding assigned movement keys or other panels.
    * @param event Key pressed in the active viewer.
    * @returns Nothing.
    */
   const stepLayer = useEffectEvent((event: KeyboardEvent) => {
      if (
         (event.key !== 'PageUp' && event.key !== 'PageDown') ||
         event.defaultPrevented ||
         event.isComposing ||
         event.ctrlKey ||
         event.altKey ||
         event.metaKey ||
         last < 1 ||
         (panel && panel !== 'layers') ||
         (mode === 'orbit' && (!sidebar || section !== 'layers' || mapPanel)) ||
         Object.values(bindings).includes(event.key) ||
         document.querySelector(':popover-open') ||
         (event.target instanceof HTMLElement &&
            event.target.closest('input, textarea, select, [contenteditable]'))
      )
         return;
      event.preventDefault();
      go(index + (event.key === 'PageUp' ? 1 : -1));
   });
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
      const windowMode = window.matchMedia('(display-mode: fullscreen)');
      /** Reflect fullscreen changes, including leaving with Escape. No inputs.
       * @returns Nothing.
       */
      function sync() {
         setFullscreen(fullscreenMode());
      }
      windowMode.addEventListener('change', sync);
      document.addEventListener('fullscreenchange', sync);
      return () => {
         windowMode.removeEventListener('change', sync);
         document.removeEventListener('fullscreenchange', sync);
      };
   }, []);
   useLayoutEffect(() => {
      const slot = owner;
      slot.current = scene;
      /** Let a refresh reclaim the same renderer before releasing its GPU resources. No inputs.
       * @returns Nothing. A replaced or unmounted scene is freed after the commit.
       */
      return function release() {
         const previous = slot.current;
         slot.current = undefined;
         if (previous)
            queueMicrotask(() => {
               if (slot.current !== previous) previous.dispose();
            });
      };
   }, [scene]);
   useLayoutEffect(() => {
      return () => {
         loading.current?.controller.abort();
         loading.current = undefined;
      };
   }, [deferred, scene, stream, zone, target, display, walk, select]);
   useLayoutEffect(() => {
      if (deferred) return;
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
       * @returns Completion after activation, cancellation or revealing the error to the viewer.
       */
      async function show(view: typeof model) {
         if (!node) return;
         try {
            if (scene) {
               await scene.update(view, target, signal);
               if (
                  !signal.aborted &&
                  walk &&
                  target &&
                  target !== 'top' &&
                  arrival.current !== target
               ) {
                  arrival.current = target;
                  select('walk');
               }
            } else {
               const { mountScene } = await import('@/scene/index.ts');
               signal.throwIfAborted();
               const instance = await mountScene(
                  node,
                  view,
                  display,
                  pick,
                  () => setPanel('pause'),
                  setSoundIssue,
                  setPosition,
                  capture,
                  clearFocus,
                  onOpen,
                  onRenderError,
                  signal
               );
               if (signal.aborted) instance.dispose();
               else {
                  owner.current = instance;
                  set(instance);
               }
            }
            if (!signal.aborted) {
               present(view.build);
               fail('');
            }
         } catch (error) {
            if (!signal.aborted) {
               setPanel(null);
               if (scene?.rendered && !(error instanceof ContextLostError)) fail(message(error));
               else onRenderError(error);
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
   }, [
      deferred,
      scene,
      model,
      stream,
      zone,
      target,
      display,
      walk,
      select,
      clearFocus,
      onOpen,
      onRenderError,
   ]);
   useLayoutEffect(() => {
      scene?.appearance(display, brightness);
   }, [scene, display, brightness]);

   useEffect(() => {
      scene?.quality(graphics);
   }, [scene, graphics]);
   useEffect(() => {
      if (choosing) select('orbit');
   }, [choosing, select]);
   useLayoutEffect(() => {
      if (hidden) scene?.pause();
      else if (!panel) scene?.mode(error ? 'orbit' : mode);
   }, [hidden, mode, panel, scene, error]);
   const canLeave =
      !materials &&
      !hidden &&
      mode === 'orbit' &&
      !mapPanel &&
      !choosing &&
      (inSection || !!leavePlace);
   useEffect(() => {
      if (!canLeave) return;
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
            (!inSection &&
               event.target instanceof HTMLElement &&
               event.target.closest('input,textarea,select,[contenteditable]'))
         )
            return;
         event.preventDefault();
         if (inSection) openSection('menu');
         else leavePlace?.();
      }
      window.addEventListener('keydown', escape);
      return () => window.removeEventListener('keydown', escape);
   }, [canLeave, inSection, leavePlace]);
   /** Dismiss settings to the originating view or resume from the pause menu. No inputs.
    * @returns Nothing.
    */
   function back() {
      setPanel(mode === 'orbit' || panel === 'pause' ? null : 'pause');
   }
   /** Reset the orbit camera, pause first-person navigation or leave a pause panel. No inputs.
    * @returns Nothing.
    */
   const viewerBack = useEffectEvent(() => {
      if (mode === 'orbit') scene?.reset();
      else if (panel) back();
      else scene?.pause();
   });
   useEffect(() => {
      if (hidden || materials || choosing || error || !scene) return;
      const controller = new AbortController();
      const options = { signal: controller.signal, capture: true };
      /** Consume both halves of a mouse Back click and act only on release.
       * @param event Mouse button press or release, including during pointer lock.
       * @returns Nothing.
       */
      function mouseBack(event: MouseEvent) {
         if (event.button !== 3) return;
         event.preventDefault();
         if (event.type === 'mouseup') viewerBack();
      }
      window.addEventListener('mousedown', mouseBack, options);
      window.addEventListener('mouseup', mouseBack, options);
      window.addEventListener('blocksmith:back', viewerBack, options);
      document.addEventListener('keydown', stepLayer, { signal: controller.signal });
      window.addEventListener(
         'keydown',
         (event) => {
            if (event.key !== 'BrowserBack') return;
            event.preventDefault();
            if (!event.repeat) viewerBack();
         },
         options
      );
      return () => controller.abort();
   }, [hidden, materials, choosing, error, scene]);
   /** Close the menu and return to the saved orbit position. No inputs.
    * @returns Nothing.
    */
   function exit() {
      select('orbit');
      setPanel(null);
   }
   /** Return to orbit before removing the waypoint so the camera can fit the full map. No inputs.
    * @returns Nothing. Preserves the open directory and its search.
    */
   function exitToMap() {
      scene?.mode('orbit');
      exit();
      leavePlace?.();
   }
   const placeTitle = place && (
      <span className="immersive-place row" role="status">
         {'at' in place ? (
            <MapPin size={17} aria-hidden="true" />
         ) : (
            <Box size={17} aria-hidden="true" />
         )}
         <span className="ellipsis" title={place.name}>
            {place.name}
         </span>
      </span>
   );
   const climate = scene && <ClimateControls climate={scene.climate} />;
   const graphicsPanel = (
      <GraphicsControls
         display={display}
         graphics={graphics}
         change={changeGraphics}
         supportsMSAA={scene?.supportsMSAA}
      />
   );
   const layers =
      last < 0 ? (
         <p className="muted">No hay bloques para mostrar.</p>
      ) : (
         <div className="visible-layers stack">
            <LayerSelector
               index={index}
               total={heights.length}
               worldY={heights[index] + offset[1]}
               sea={sea}
               seaIndex={seaY === undefined ? undefined : heights.indexOf(seaY)}
               name="Capa superior visible"
               go={go}
            />
            <button className="btn" disabled={cut === undefined} onClick={() => slice(undefined)}>
               <RotateCcw size={16} />
               Mostrar todas las capas
            </button>
            {mode !== 'orbit' && (
               <button className="btn primary" onClick={() => setPanel(null)}>
                  <Play size={18} />
                  Reanudar
               </button>
            )}
         </div>
      );
   const resetPosition = (
      <button
         className="reset-position"
         type="button"
         title={'Restablecer posición (' + keyLabel(bindings.reset) + ' o Atrás)'}
         aria-label="Restablecer posición"
         onClick={scene?.reset}
      >
         <Focus size={19} />
      </button>
   );
   const toolbar = fullscreen ? null : movementBar;
   const sidebarLabel = !sidebar
      ? 'Abrir menú flotante'
      : pinned
        ? 'Cerrar barra lateral'
        : 'Fijar menú lateral';
   const SidebarIcon = !sidebar ? Menu : pinned ? PanelLeftClose : Pin;
   /** Close either menu layout and return focus to the main trigger. No inputs.
    * @returns Nothing.
    */
   function closeSidebar() {
      trigger.current?.focus();
      changeSidebar('hidden');
   }
   const sidebarControls = (
      <div className="sidebar-controls row" role="group" aria-label="Menú lateral">
         <button
            ref={trigger}
            className="icon sidebar-trigger"
            aria-label={sidebarLabel}
            title={sidebarLabel}
            aria-expanded={sidebar}
            disabled={!!mapPanel && !sidebar}
            onClick={() => {
               if (!sidebar) {
                  openSection('menu');
                  changeSidebar('floating');
               } else if (!pinned) changeSidebar('pinned');
               else closeSidebar();
            }}
         >
            <SidebarIcon size={20} aria-hidden="true" />
         </button>
         {sidebar && (
            <button
               className="icon"
               title="Cerrar menú"
               aria-label="Cerrar menú"
               onClick={closeSidebar}
            >
               <X size={18} aria-hidden="true" />
            </button>
         )}
      </div>
   );
   const movementClass = toolbar ? 'mode' : 'mode float';
   const movement = choose ? (
      <div className={movementClass}>{mapAction}</div>
   ) : (
      <>
         {toolbar && sidebarControls}
         <div className={movementClass + ' row'} role="group" aria-label="Movimiento">
            {!toolbar && sidebarControls}
            {(
               [
                  ['orbit', 'Órbita', Orbit],
                  ['walk', 'Caminar', Footprints],
                  ['fly', 'Vuelo libre', Navigation],
               ] as const
            ).map(([value, label, Icon]) => (
               <button
                  key={value}
                  disabled={!!mapPanel && value !== 'orbit'}
                  aria-pressed={mode === value}
                  aria-label={label}
                  title={label}
                  onClick={() => select(value)}
               >
                  <Icon size={18} aria-hidden="true" />
                  <span>{label}</span>
               </button>
            ))}
         </div>
      </>
   );
   const fullscreenLabel =
      fullscreen === 'viewer' ? 'Salir de pantalla completa' : 'Pantalla completa';
   /** Return to the scene unless a field consumed Escape.
    * @param event Keyboard action from the materials page.
    * @returns Nothing.
    */
   function leaveMaterials(event: ReactKeyboardEvent) {
      if (!materials || event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      setExpanded(false);
   }

   const viewport = (
      <section
         className="viewport"
         data-pinned={
            (!!scene &&
               !error &&
               (sidebar || leaving) &&
               pinned &&
               mode === 'orbit' &&
               !choosing) ||
            undefined
         }
         data-closing={leaving || undefined}
         data-immersive={!error && mode !== 'orbit'}
         hidden={hidden || materials}
      >
         <div ref={host} className="canvas" inert={!!error} />
         {error ? (
            <ModelError detail={error} retry={retry} />
         ) : !scene ? (
            <div className="center overlay">
               <LoaderCircle className="spin" />
               Cargando modelo
            </div>
         ) : (
            <>
               {mode === 'orbit' ? (
                  <>
                     {!hidden &&
                        !materials &&
                        (toolbar ? createPortal(movement, toolbar) : movement)}
                     <div className="camera float" role="group" aria-label="Cámara">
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
                        {!choose && resetPosition}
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
                     </div>
                     <div className="view-tools float row" role="group" aria-label="Vista">
                        <ViewPanel title="Clima" icon={<CloudSun size={19} />}>
                           {climate}
                        </ViewPanel>
                        <ViewPanel title="Gráficos" icon={<Monitor size={19} />}>
                           {graphicsPanel}
                        </ViewPanel>
                        <ViewPanel title="Controles" icon={<Keyboard size={19} />}>
                           <KeyBindings />
                        </ViewPanel>
                        {document.fullscreenEnabled && !choosing && (
                           <button
                              title={fullscreenLabel}
                              aria-label={fullscreenLabel}
                              aria-keyshortcuts={fullscreen === 'viewer' ? 'Escape' : undefined}
                              onClick={(e) => {
                                 if (document.fullscreenElement) void document.exitFullscreen();
                                 else void e.currentTarget.closest('.viewer')?.requestFullscreen();
                              }}
                           >
                              {fullscreen === 'viewer' ? (
                                 <>
                                    <Minimize size={18} />
                                    <kbd aria-hidden="true">ESC</kbd>
                                 </>
                              ) : (
                                 <Maximize size={18} />
                              )}
                           </button>
                        )}
                     </div>
                     {fullscreen && locationLabel ? (
                        <div className="focus-exit float">{locationLabel}</div>
                     ) : (
                        canLeave &&
                        zone &&
                        leavePlace && (
                           <div className="focus-exit float">
                              <button
                                 onClick={leavePlace}
                                 aria-keyshortcuts={inSection ? undefined : 'Escape'}
                              >
                                 <X size={16} />
                                 Salir de la zona
                                 {!inSection && <kbd aria-hidden="true">Esc</kbd>}
                              </button>
                           </div>
                        )
                     )}
                  </>
               ) : (
                  !panel && (
                     <>
                        <div className="immersive-tools float row" role="group" aria-label="Vista">
                           <button
                              onClick={scene.pause}
                              aria-label="Pausar"
                              title="Pausar (Esc o Atrás)"
                              aria-keyshortcuts="Escape BrowserBack"
                           >
                              <Pause size={18} />
                           </button>
                        </div>
                        {position && (
                           <div className="player-position float">
                              {placeTitle}
                              <div
                                 className="player-coordinates row"
                                 role="group"
                                 aria-label="Coordenadas globales"
                              >
                                 {offset !== noOffset && (
                                    <MapPin size={16} aria-label="Ubicación personalizada" />
                                 )}
                                 {['X', 'Y', 'Z'].map((axis, i) => (
                                    <span key={axis}>
                                       <b>{axis}</b> {position[i] + offset[i]}
                                    </span>
                                 ))}
                                 {index < last && (
                                    <span className="layer-indicator">Capa {index + 1}</span>
                                 )}
                              </div>
                           </div>
                        )}
                        <div className="crosshair" aria-hidden="true" />
                        {mode === 'fly' && liveOverlay}
                     </>
                  )
               )}
            </>
         )}
         {scene && !error && !panel && (
            <BlockInfo build={inventoryBuild} block={inspect} offset={offset} />
         )}
         {!error && mode === 'orbit' && <ProjectsLink />}
         <div
            ref={dock}
            className="map-dock"
            inert={leaving}
            data-open={!!mapPanel}
            data-menu={sidebar || leaving || undefined}
         >
            {scene &&
               !error &&
               mode === 'orbit' &&
               !(sidebar && mapPanel) &&
               (blockLayout !== 'hidden' || leaving || !!mapPanel) && (
                  <BlockPanel
                     build={inventoryBuild}
                     openMaterials={() => {
                        opener.current =
                           document.activeElement instanceof HTMLElement
                              ? document.activeElement
                              : null;
                        setExpanded(true);
                     }}
                     sidebar={sidebar || leaving}
                     mapAction={mapAction}
                     section={section}
                     openSection={openSection}
                     layers={layers}
                     minimized={!!mapPanel}
                  />
               )}
            {!error && mapPanel}
         </div>
         {!hidden && panel === 'pause' && (
            <Dialog variant="menu" title="Pausa" close={back}>
               {placeTitle}
               <button
                  className="btn primary"
                  aria-keyshortcuts="Escape BrowserBack"
                  onClick={back}
               >
                  <Play size={18} />
                  Reanudar
               </button>
               <div className="pause-settings" ref={pauseOptions}>
                  {sections.map(([id, label, Icon]) =>
                     (id === 'location' && !locationSettings) ||
                     (id === 'layers' && last < 0) ? null : (
                        <button
                           className="btn"
                           key={id}
                           value={id}
                           aria-haspopup="dialog"
                           onClick={() => setPanel(id)}
                        >
                           <Icon size={18} />
                           {label}
                           {id === 'layers' && index < last && (
                              <span>
                                 {index + 1} / {heights.length}
                              </span>
                           )}
                        </button>
                     )
                  )}
               </div>
               <div className="pause-settings">
                  <button className="btn" title="Volver a órbita" onClick={exit}>
                     <Orbit size={18} />
                     Salir
                  </button>
                  {place && 'at' in place && leavePlace && (
                     <button className="btn" title="Salir al mapa completo" onClick={exitToMap}>
                        <MapIcon size={18} />
                        Mapa completo
                     </button>
                  )}
               </div>
               {mode === 'fly' && liveSettings}
            </Dialog>
         )}
         {!hidden && panel === 'layers' && (
            <Dialog variant="submenu" title="Capas" close={back}>
               {layers}
            </Dialog>
         )}
         {!hidden && panel === 'location' && locationSettings && (
            <PlacementDialog
               immersive
               bounds={locationSettings.bounds}
               layers={build.layers}
               value={locationSettings.value}
               guide={locationSettings.guide}
               close={back}
               save={(next) => {
                  locationSettings.save(next);
                  back();
               }}
            />
         )}
         {!hidden && panel === 'climate' && (
            <Dialog variant="submenu" title="Clima" close={back}>
               {climate}
            </Dialog>
         )}
         {!hidden && panel === 'sound' && (
            <Dialog variant="submenu" title="Sonido" close={back}>
               <SoundControls />
               {soundIssue && (
                  <p className="muted" role="status">
                     {soundIssue}
                  </p>
               )}
            </Dialog>
         )}
         {!hidden && panel === 'graphics' && (
            <Dialog variant="submenu" title="Gráficos" close={back}>
               {graphicsPanel}
            </Dialog>
         )}
         {!hidden && panel === 'controls' && (
            <Dialog variant="submenu" title="Controles" close={back}>
               <KeyBindings />
            </Dialog>
         )}
      </section>
   );
   return (
      <>
         {viewport}
         {materials && (
            <section className="inventory-page" aria-label="Materiales" onKeyDown={leaveMaterials}>
               <div className="inventory-expanded">
                  <div className="inventory-title row">
                     <button
                        ref={returnButton}
                        className="icon"
                        aria-label="Volver a la vista 3D"
                        title="Volver a la vista 3D"
                        aria-keyshortcuts="Escape"
                        onClick={() => setExpanded(false)}
                     >
                        <ArrowLeft size={22} aria-hidden="true" />
                     </button>
                     <h1>Materiales</h1>
                  </div>
                  <MaterialList build={inventoryBuild} showStacks />
               </div>
            </section>
         )}
      </>
   );
}
