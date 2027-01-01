import {
   ArrowLeft,
   Box,
   ChevronRight,
   Crosshair,
   Map as MapIcon,
   MapPin,
   Mountain,
   RotateCcw,
   SquareArrowDown,
   X,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { LibraryProject } from '@shared/api.ts';
import {
   box,
   crop,
   emptyMap,
   extent,
   inside,
   navigationZones,
   zoneDestination,
} from '@shared/map.ts';
import { buildTarget } from '@shared/overworld.ts';
import type { Build, Point } from '@shared/types.ts';
import { versionLabel } from '@shared/versions.ts';
import valley from './startup-valley.webp';
import { BlockNames } from '@/blocks/blockNames.ts';
import { blockNames, message, read } from '@/api/client.ts';
import { SearchSelect, Select } from '@/components/Controls.tsx';
import { EmptyProject } from './EmptyProject.tsx';
import { Export } from './Export.tsx';
import { Guide } from '@/guide/Guide.tsx';
import { noOffset, type Placement, placementOffset, readPlacement } from '@/guide/placement.ts';
import { PlacementDialog } from '@/guide/PlacementDialog.tsx';
import { ActivityBadge, LiveSettings, LiveStatus } from './LiveControls.tsx';
import { MapDialog } from '@/viewer/map/MapDialog.tsx';
import type { Place, Selection } from '@/viewer/map/MapEditor.tsx';
import { ModelError } from '@/workshop/ModelError.tsx';
import { CopyProjectId } from '@/gallery/ProjectActions.tsx';
import { ProjectsLink } from '@/app/ProjectsLink.tsx';
import { ContextLostError } from '@/scene/context.ts';
import type { Mode } from '@/scene/navigation/motion.ts';
import { splitView } from '@/scene/scope.ts';
import { useLive } from './useLive.ts';
import { ViewerNavigation } from './ViewerNavigation.tsx';
import { type SidebarLayout, Viewport } from './Viewport.tsx';
import {
   biomeNames,
   blockLocale,
   constructionStatus,
   projectLink,
   viewerParent,
   settingsLink,
   type Workspace,
} from '@/app/workspace.ts';
import './viewer.css';

/** Cover the previous error before rebuilding and reveal the result after the first frame.
 * @param props Model loading state.
 * @param props.opening Whether the project read or first render is pending.
 * @param props.restarting Whether the previous error is fading into the loading screen.
 * @param props.attempt Current read or render attempt, used to restart the slow-load timer.
 * @param props.preparing Whether project data has arrived and the scene is being prepared.
 * @param props.retry Cancel and restart the current stage. No inputs.
 * @returns A full-window loading screen until the result is visible, then nothing.
 */
function ModelLoading({
   opening,
   restarting,
   attempt,
   preparing,
   retry,
}: {
   opening: boolean;
   restarting: boolean;
   attempt: number;
   preparing: boolean;
   retry: () => void;
}) {
   const screen = useRef<HTMLDivElement>(null);
   const [slow, setSlow] = useState<number>();
   const [visible, setVisible] = useState(opening);
   const phase = restarting ? 'enter' : opening ? 'loading' : 'leave';
   if (!visible && phase !== 'leave') setVisible(true);
   useLayoutEffect(() => {
      const element = screen.current;
      if (!element || phase === 'loading') return;
      let active = true;
      const fade = element.getAnimations().map((animation) => animation.finished);
      void Promise.allSettled(fade).then(() => {
         if (!active) return;
         if (phase === 'enter') retry();
         else setVisible(false);
      });
      return () => {
         active = false;
      };
   }, [phase, retry]);
   useEffect(() => {
      if (phase === 'leave') return;
      /** Leave the pending project without interfering with other shortcuts.
       * @param event Key pressed during initial loading.
       * @returns Nothing.
       */
      function leave(event: KeyboardEvent) {
         if (event.key !== 'Escape' || event.repeat || event.defaultPrevented) return;
         event.preventDefault();
         window.location.hash = viewerParent('build').href;
      }
      window.addEventListener('keydown', leave);
      const timer = window.setTimeout(() => setSlow(attempt), 30_000);
      return () => {
         window.removeEventListener('keydown', leave);
         window.clearTimeout(timer);
      };
   }, [phase, attempt]);
   if (!visible) return null;
   return (
      <div
         ref={screen}
         className="startup model-loading"
         data-phase={phase}
         inert={phase === 'leave'}
      >
         <img className="startup-art" src={valley} alt="" />
         <ProjectsLink variant="loading" />
         <div className="startup-footer">
            <div className="startup-brand">
               <img src="/block.svg" alt="" width="32" height="32" />
               <strong>Blocksmith</strong>
            </div>
            <div className="startup-progress" aria-hidden="true" />
            <p role="status">{preparing ? 'Preparando el modelo…' : 'Abriendo el proyecto…'}</p>
            {slow === attempt && phase === 'loading' && (
               <button className="btn model-retry" onClick={retry}>
                  <RotateCcw size={16} aria-hidden="true" />
                  Reintentar
               </button>
            )}
         </div>
      </div>
   );
}

/** Check whether a map destination can be highlighted in a layer plan.
 * @param build Active project or isolated zone.
 * @param at Absolute destination voxel.
 * @returns Whether the X and Z coordinates are inside the visible plan.
 */
function onPlan(build: Build, [x, , z]: Point) {
   const {
      min: [left, , north],
      size: [width, , depth],
   } = extent(build.blocks);
   return x >= left && x < left + width && z >= north && z < north + depth;
}

/** Show the saved scene and terrain source before subscribing to drafts and keep the guide on saved data.
 * @param props Viewer context.
 * @param props.app Library, active display mode and notification callbacks.
 * @param props.project Edition, project revision and current MCP activity.
 * @param props.guidePage Whether the project URL requests the layer guide.
 * @param props.hidden Suspend the viewer while application settings occupy the workspace.
 * @returns The MCP start screen, active model controls, saved plans or installation recovery.
 */
export function Viewer({
   app,
   project,
   hidden,
   guidePage,
}: {
   app: Workspace;
   project: LibraryProject;
   hidden: boolean;
   guidePage: boolean;
}) {
   const [build, set] = useState<Build>();
   const [modelOnly, setModelOnly] = useState(false);
   const current = build?.revision === project.revision && build.snapshot === project.snapshot;
   const back = projectLink(project.id);
   const [placement, setPlacement] = useState(() => readPlacement(project.id));
   const [viewerPlacement, setViewerPlacement] = useState(() =>
      readPlacement(project.id, 'viewer')
   );
   const [placing, setPlacing] = useState(false);
   const [blockLayout, setBlockLayout] = useState<SidebarLayout>('hidden');
   const [movementBar, setMovementBar] = useState<HTMLDivElement | null>(null);
   const [mode, select] = useState<Mode>('orbit');
   const [cut, slice] = useState<number>();
   const [live, enable] = useState(true);
   const [messages, showMessages] = useState(false);
   const [opened, setOpened] = useState(false);
   const [error, fail] = useState('');
   const available = app.config.versions.some((v) => v.id === project.version);
   const { notify, refresh } = app;
   const status = constructionStatus(project.mcpStatus);
   const { draft, task, connected } = useLive(
      build,
      opened &&
         !error &&
         available &&
         mode === 'fly' &&
         live &&
         !guidePage &&
         !hidden &&
         (status.working || !current),
      refresh
   );
   const launcher = useRef<HTMLButtonElement>(null);
   const [directory, showMap] = useState(false);
   const [selection, request] = useState<Selection>();
   const [scope, isolate] = useState<string>();
   const [pin, locate] = useState<{ id: string; visit: number; walkRevision?: number }>();
   const [overhead, setOverhead] = useState(false);
   /** Clear a point or overhead preset on camera reset, retaining the current zone. No inputs.
    * @returns Nothing.
    */
   const clearFocus = useCallback(() => {
      locate(undefined);
      setOverhead(false);
   }, []);
   const map = build?.map ?? emptyMap;
   const zones = useMemo(() => (build ? navigationZones(build) : []), [build]);
   const zone = zones.find((entry) => entry.id === scope);
   const place = pin
      ? (map.points.find((entry) => entry.id === pin.id) ??
        zones.find((entry) => entry.id === pin.id))
      : zone;
   const destination = useMemo((): Point | undefined => {
      if (!build || !pin || !place) return;
      return 'at' in place ? place.at : zoneDestination(build, place).at;
   }, [build, pin, place]);
   const [x, y, z] = destination ?? [];
   const target = useMemo<Point | undefined>(() => {
      if (pin && x !== undefined && y !== undefined && z !== undefined) return [x, y, z];
   }, [pin, x, y, z]);
   const saved = useMemo(() => build && splitView(build, zone), [build, zone]);
   const view = saved?.build;
   const guide = guidePage && available && !!view?.count;
   const bounds = useMemo(
      () => ((guide || mode !== 'orbit') && build?.count ? extent(build.blocks) : undefined),
      [guide, mode, build]
   );
   const offset = useMemo(
      () => (guide && bounds && placement ? placementOffset(bounds, placement) : noOffset),
      [bounds, placement, guide]
   );
   const proposal = draft?.build;
   const scene = useMemo(
      () => (proposal ? splitView(proposal, zone, saved?.surroundings) : saved),
      [proposal, zone, saved]
   );
   const visible = useMemo(() => {
      if (!modelOnly || zone || !scene?.build.world || !scene.build.count) return scene;
      return { ...scene, build: { ...scene.build, world: undefined, excavated: undefined } };
   }, [scene, modelOnly, zone]);
   const site = project.world && buildTarget(project.world);
   const source = project.world?.biomeMap
      ? biomeNames[project.world.biomeMap.biome] + ' · Aparición'
      : project.world && (project.world.save ?? 'Semilla ' + project.world.seed);
   const plan = useMemo(
      () => (guide && build && zone ? crop(build, zone) : view),
      [guide, build, zone, view]
   );
   const focus = useMemo(
      () => (target && view && onPlan(view, target) ? target : undefined),
      [target, view]
   );
   const [attempt, setAttempt] = useState(0);
   const lastRecovery = useRef(-Infinity);
   const [restarting, setRestarting] = useState(false);
   /** Allow live updates after the saved scene draws its first frame. No inputs.
    * @returns Nothing.
    */
   const finishOpening = useCallback(() => setOpened(true), []);
   const empty = mode === 'orbit' && !build?.count && !build?.world;
   const welcome = empty && !!view && available;
   const opening = !hidden && !guide && available && !error && !opened && (!view || !empty);
   /** Restart the current read or recreate the renderer using the loaded snapshot. No inputs.
    * @returns Nothing.
    */
   const retryOpening = useCallback(() => {
      setRestarting(false);
      fail('');
      setOpened(false);
      setAttempt((value) => value + 1);
   }, []);
   /** Rebuild once after an unrecovered graphics interruption, avoiding restart loops.
    * @param error Failure while opening, uploading or drawing the model.
    * @returns Nothing. Repeated failures leave recovery under the player's control.
    */
   const renderFailure = useCallback(
      (error: unknown) => {
         const now = performance.now();
         if (error instanceof ContextLostError && now - lastRecovery.current >= 30_000) {
            lastRecovery.current = now;
            retryOpening();
            return;
         }
         fail(message(error));
      },
      [retryOpening]
   );
   /** Cover the error before replacing its renderer. No inputs.
    * @returns Nothing.
    */
   function startRetry() {
      setRestarting(true);
   }
   const [translations, setTitles] = useState(new Map<string, string>());
   const workshop = scene?.build.workshop;
   const titles = useMemo(() => {
      if (!workshop) return translations;
      const names = new Map(translations);
      for (const [key, asset] of Object.entries(workshop)) names.set(key, asset.name);
      return names;
   }, [translations, workshop]);
   const locale = blockLocale(app.config.languages[project.version] ?? [], app.locale);
   useEffect(() => {
      if (!guidePage || hidden) return;
      if (!available || (current && !view?.count)) {
         window.location.replace(back);
         return;
      }
      if (selection || directory) return;
      /** Return to the simulator unless another control owns Escape.
       * @param event Keyboard event from the guide.
       * @returns Nothing.
       */
      function resume(event: KeyboardEvent) {
         if (
            event.key !== 'Escape' ||
            event.defaultPrevented ||
            event.isComposing ||
            document.querySelector('dialog:modal, :popover-open')
         )
            return;
         event.preventDefault();
         window.location.hash = back;
      }
      window.addEventListener('keydown', resume);
      return () => window.removeEventListener('keydown', resume);
   }, [guidePage, hidden, available, current, view?.count, back, selection, directory]);
   useEffect(() => {
      let active = true;
      if (available) {
         void blockNames(project.version, locale)
            .then((entries) => {
               if (active) setTitles(entries);
            })
            .catch(() => {
               if (!active) return;
               setTitles(new Map());
               notify('No se pudieron cargar las traducciones de los bloques.');
            });
      }
      return () => {
         active = false;
      };
   }, [project.version, available, locale, notify]);
   useEffect(() => {
      if (hidden || !available || current) return;
      const controller = new AbortController();
      const { signal } = controller;
      let retry: number | undefined;
      fail('');
      request(undefined);
      /** Load the latest complete revision, retrying a transient failure over the last good view.
       * No inputs.
       * @returns Completion after the request settles or is cancelled.
       */
      async function load() {
         try {
            const next = await read(project.id, !!project.count, signal);
            if (signal.aborted) return;
            if (next.revision !== project.revision || next.snapshot !== project.snapshot) {
               await refresh();
               if (!signal.aborted) retry = window.setTimeout(load, 1000);
               return;
            }
            set(next);
            const places = next.map ?? emptyMap;
            locate((pin) =>
               pin && [...places.points, ...places.zones].some((entry) => entry.id === pin.id)
                  ? pin
                  : undefined
            );
            isolate((id) => (id && places.zones.some((entry) => entry.id === id) ? id : undefined));
         } catch (error) {
            if (signal.aborted) return;
            if (!build) fail(message(error));
            else {
               if (!retry) notify('No se pudo actualizar el modelo. Se volverá a intentar.');
               retry = window.setTimeout(load, 3000);
            }
         }
      }
      void load();
      return () => {
         controller.abort();
         window.clearTimeout(retry);
      };
   }, [
      project.id,
      project.revision,
      project.count,
      project.snapshot,
      attempt,
      hidden,
      available,
      current,
      build,
      refresh,
      notify,
   ]);
   useEffect(() => {
      if (hidden || !selection) return;
      /** Cancel a pending canvas pick when the active view did not consume Escape.
       * @param event Key press in the viewer.
       * @returns Nothing.
       */
      function cancel(event: KeyboardEvent) {
         if (
            !event.defaultPrevented &&
            event.key === 'Escape' &&
            !document.querySelector(':popover-open')
         )
            request(undefined);
      }
      window.addEventListener('keydown', cancel);
      return () => window.removeEventListener('keydown', cancel);
   }, [hidden, selection]);

   /** Open a zone or point in the current view, using orbit beyond the plan's extents.
    * @param entry Destination, omitted to restore the full map.
    * @param top View the full model from above while preserving its current layer cut.
    * @returns Nothing.
    */
   function visit(entry?: Place, top = false) {
      if (entry || zone || pin) slice(undefined);
      setOverhead(top);
      if (!menu) showMap(false);
      if (entry && 'at' in entry) {
         const local = zone && view?.count && inside(box(zone.from, zone.to), ...entry.at);
         if (!local) isolate(undefined);
         locate((previous) => ({ id: entry.id, visit: (previous?.visit ?? 0) + 1 }));
         const destination = local ? view : build;
         if (guide && destination && !onPlan(destination, entry.at)) window.location.hash = back;
      } else {
         isolate(entry?.id);
         locate(undefined);
      }
   }

   /** Start walking on the full model without replaying the trip on a later revision.
    * @param entry Selected point or zone, resolved against the active snapshot.
    * @returns Nothing.
    */
   function walk(entry: Place) {
      slice(undefined);
      setOverhead(false);
      if (!menu) showMap(false);
      if (guide) window.location.hash = back;
      isolate(undefined);
      locate((previous) => ({
         id: entry.id,
         visit: (previous?.visit ?? 0) + 1,
         walkRevision: build?.revision,
      }));
   }

   /** Return a clicked model or plan cell to the pending coordinate field.
    * @param at Project coordinates selected by the user.
    * @returns Nothing.
    */
   function pick(at: Point) {
      selection?.select(at);
      request(undefined);
   }

   /** Remember an optional first-person location without changing the layer guide.
    * @param next Custom world corner or the original project coordinates.
    * @returns Nothing. A failed write keeps the preference in this viewer.
    */
   function saveViewerPlacement(next: Placement) {
      setViewerPlacement(next);
      try {
         localStorage.setItem('viewer-placement:' + project.id, JSON.stringify(next));
      } catch {
         notify('La ubicación solo se conservará mientras este proyecto esté abierto.');
      }
   }

   /** Apply the new guide coordinates without moving the project or invalidating progress.
    * @param next World placement or the original coordinates.
    * @returns Nothing. If storage fails the choice lasts until leaving the project.
    */
   function savePlacement(next: Placement) {
      setPlacement(next);
      setPlacing(false);
      try {
         localStorage.setItem('guide-placement:' + project.id, JSON.stringify(next));
      } catch {
         notify('La ubicación solo se conservará mientras este proyecto esté abierto.');
      }
   }

   const location = place?.name;
   const LocationIcon = overhead
      ? SquareArrowDown
      : !place
        ? MapIcon
        : 'at' in place
          ? MapPin
          : Box;
   const views = useMemo(
      () => [
         { code: '@map', label: 'Mapa completo' },
         { code: '@top', label: 'Vista superior' },
         ...zones.map((entry) => ({
            code: entry.id,
            label:
               (entry === zone && !view?.count ? 'Zona sin bloques · ' : 'Zona · ') + entry.name,
         })),
         ...map.points.map((entry) => ({ code: entry.id, label: 'Punto · ' + entry.name })),
      ],
      [zones, zone, view?.count, map.points]
   );
   const locationLabel = !selection && (
      <div className="row map-location" data-active={!!place || overhead}>
         <SearchSelect
            label="Cambiar vista"
            value={place?.id ?? (overhead ? '@top' : '@map')}
            icon={<LocationIcon size={16} aria-hidden="true" />}
            options={views}
            change={(id) =>
               visit(
                  zones.find((item) => item.id === id) ?? map.points.find((item) => item.id === id),
                  id === '@top'
               )
            }
         />
         {(place || overhead) && (
            <button
               className="icon"
               aria-label="Ver mapa completo"
               title="Ver mapa completo"
               onClick={() => visit()}
            >
               <X size={16} />
            </button>
         )}
      </div>
   );
   const menu = blockLayout !== 'hidden' && !guide && !empty;
   const mapPanel = directory && build && (
      <MapDialog
         project={build}
         map={map}
         offset={offset}
         zones={zones}
         agentPlaces={build.agentPlaces}
         active={place?.id}
         menu={menu}
         suspended={mode !== 'orbit'}
         picking={!!selection}
         pick={view?.count ? request : undefined}
         visit={visit}
         walk={walk}
         refresh={app.refresh}
         close={() => {
            showMap(false);
            requestAnimationFrame(() => launcher.current?.focus());
         }}
      />
   );
   const mapAction = selection ? (
      <div className="row map-pick">
         <Crosshair size={18} />
         <span>Selecciona un bloque · {selection.label}</span>
         <button className="btn" onClick={() => request(undefined)}>
            Cancelar
         </button>
      </div>
   ) : (
      <button
         ref={launcher}
         className={
            menu ? 'menu-entry map-trigger' : guide ? 'btn map-trigger' : 'icon map-trigger'
         }
         title={location ? 'Mapa · ' + location : 'Mapa · Zonas y puntos'}
         aria-label="Zonas y puntos"
         aria-haspopup="dialog"
         aria-expanded={directory}
         disabled={!current}
         data-active={!!location}
         onClick={(event) => {
            if (directory)
               event.currentTarget
                  .closest('.viewport')
                  ?.querySelector<HTMLDialogElement>('.map-dock dialog[open]')
                  ?.requestClose();
            else showMap(true);
         }}
      >
         <MapIcon size={18} />
         {guide && <span>Zonas y puntos</span>}
         {menu && (
            <>
               <span className="grow">Zonas y puntos</span>
               <ChevronRight size={16} />
            </>
         )}
      </button>
   );
   const key = build?.snapshot + ':' + (zone?.id ?? '');
   return (
      <main className="viewer" hidden={hidden}>
         <ModelLoading
            opening={opening}
            restarting={restarting}
            attempt={attempt}
            preparing={!!view}
            retry={retryOpening}
         />
         {guide ? (
            <header className="guide-title row">
               <a
                  className="icon settings-back"
                  href={back}
                  aria-label="Volver al simulador"
                  title="Volver al simulador"
                  aria-keyshortcuts="Escape"
               >
                  <ArrowLeft size={22} aria-hidden="true" />
               </a>
               <h1 className="grow">Guía de capas</h1>
               {!!zones.length && !selection && (
                  <Select
                     label="Zona de construcción"
                     value={zone?.id ?? ''}
                     change={(id) => visit(zones.find((item) => item.id === id))}
                  >
                     <option value="">Mapa completo</option>
                     {zones.map((item) => (
                        <option key={item.id} value={item.id}>
                           {item.name}
                        </option>
                     ))}
                  </Select>
               )}
               {!selection && (
                  <button
                     className="btn placement-trigger"
                     aria-haspopup="dialog"
                     aria-label="Ubicación de la construcción"
                     title={
                        placement && placement !== 'original'
                           ? 'Esquina inicial · ' + placement.start.join(', ')
                           : 'Ubicación de la construcción'
                     }
                     onClick={() => setPlacing(true)}
                  >
                     <MapPin size={18} />
                     <span>Ubicación</span>
                  </button>
               )}
               {mapAction}
            </header>
         ) : welcome || !available ? (
            <ProjectsLink />
         ) : view && !error ? (
            <header>
               <div className="viewer-bar">
                  <ProjectsLink variant="header" />
                  <div className="project-heading row">
                     <h1 className="ellipsis" title={project.name}>
                        {project.name}
                     </h1>
                     <span className="muted">{versionLabel(project.version)}</span>
                     {site && (
                        <span
                           className="muted ellipsis"
                           title={source + ' · X ' + site[0] + ' · Z ' + site[1]}
                        >
                           {source} · X {site[0]} · Z {site[1]}
                        </span>
                     )}
                     {status.working && <ActivityBadge detail={status.detail} viewer />}
                  </div>
                  {site && !zone && !!scene?.build.count && (
                     <button
                        type="button"
                        className="btn terrain-toggle"
                        title={modelOnly ? 'Mostrar el terreno' : 'Ver solo la construcción'}
                        aria-label={modelOnly ? 'Mostrar el terreno' : 'Ver solo la construcción'}
                        onClick={() => {
                           slice(undefined);
                           clearFocus();
                           setModelOnly(!modelOnly);
                        }}
                     >
                        {modelOnly ? <Mountain size={18} /> : <Box size={18} />}
                        <span className="wide">{modelOnly ? 'Ver terreno' : 'Solo modelo'}</span>
                     </button>
                  )}
                  <CopyProjectId id={project.id} copy={app.copyId} />
                  <BlockNames value={titles}>
                     <Export
                        key={key}
                        project={project}
                        zone={zone}
                        map={map}
                        disabled={!current || !!selection || (!!project.world && !!draft)}
                        schematic={!!view?.count}
                        support={view?.support}
                     />
                  </BlockNames>
               </div>
               <div className="viewer-toolbar row">
                  <div ref={setMovementBar} className="movement-slot" />
                  {locationLabel}
                  <ViewerNavigation
                     projectId={project.id}
                     canOpenGuide={!!view.count && !directory}
                  />
               </div>
            </header>
         ) : null}
         {!available ? (
            <div className="center">
               <h2>Falta Minecraft {versionLabel(project.version)}</h2>
               <p>
                  {project.edition === 'java'
                     ? 'Inicia esa versión desde el Launcher y vuelve a buscar las instalaciones.'
                     : 'Abre el proyecto con una versión de Blocksmith compatible con este catálogo.'}
               </p>
               <a className="btn primary" href={settingsLink(project.id, 'libreria')}>
                  Ver librería
               </a>
            </div>
         ) : error && !welcome && !guide ? (
            <ModelError detail={error} retry={startRetry} />
         ) : view && visible ? (
            <BlockNames value={titles}>
               <Viewport
                  key={attempt}
                  movementBar={movementBar}
                  locationSettings={
                     bounds && !guide
                        ? {
                             bounds,
                             value: viewerPlacement,
                             guide: placement,
                             save: saveViewerPlacement,
                          }
                        : undefined
                  }
                  blockLayout={blockLayout}
                  changeSidebar={(layout) => {
                     if (layout === 'hidden') showMap(false);
                     setBlockLayout(layout);
                  }}
                  onOpen={finishOpening}
                  onRenderError={renderFailure}
                  mode={mode}
                  select={select}
                  cut={cut}
                  slice={slice}
                  zone={zone}
                  build={visible.build}
                  draftId={draft?.draftId}
                  segment={draft?.segment}
                  liveOverlay={
                     live &&
                     (draft || task) && (
                        <LiveStatus
                           draft={draft}
                           task={task}
                           connected={connected}
                           messages={messages}
                        />
                     )
                  }
                  liveSettings={
                     status.working && (
                        <LiveSettings
                           live={live}
                           messages={messages}
                           enable={enable}
                           showMessages={showMessages}
                        />
                     )
                  }
                  surroundings={visible.surroundings}
                  mapPanel={!guide && !empty && mapPanel}
                  locationLabel={locationLabel}
                  place={place}
                  clearFocus={clearFocus}
                  mapAction={mode === 'orbit' && !guide && !empty && mapAction}
                  target={overhead ? 'top' : target}
                  walk={pin?.walkRevision === view.revision}
                  leavePlace={place || overhead ? () => visit() : undefined}
                  pick={selection && pick}
                  display={app.renderMode}
                  brightness={app.brightness}
                  graphics={app.graphics}
                  changeGraphics={app.setGraphics}
                  hidden={hidden || guide || empty}
                  retry={startRetry}
               />
               {welcome && (
                  <EmptyProject project={project} fly={() => select('fly')} copyId={app.copyId} />
               )}
               {guide && !!plan?.count && (
                  <Guide
                     key={key + ':' + pin?.visit}
                     build={plan}
                     offset={offset}
                     direction={
                        placement && placement !== 'original' && !zone
                           ? placement.direction
                           : undefined
                     }
                     context={saved?.surroundings ? build : undefined}
                     zone={zone}
                     target={focus}
                     pick={selection && pick}
                  />
               )}
            </BlockNames>
         ) : null}
         {guide && bounds && build && (placing || !placement) && (
            <PlacementDialog
               bounds={bounds}
               layers={build.layers}
               value={placement}
               save={savePlacement}
               close={() => {
                  setPlacing(false);
                  if (!placement) window.location.hash = back;
               }}
            />
         )}
         {guide && mapPanel}
      </main>
   );
}
