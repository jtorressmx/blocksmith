import {
   ArrowLeft,
   BookOpen,
   Box,
   Crosshair,
   LoaderCircle,
   Map as MapIcon,
   PackageOpen,
   Send,
   X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { SEA_LEVEL } from '../shared/layers.ts';
import {
   box,
   crop,
   emptyMap,
   extent,
   inside,
   navigationZones,
   zoneDestination,
} from '../shared/map.ts';
import type { Build, Point, Project } from '../shared/types.ts';
import { BlockNames } from './blockNames.ts';
import { blockNames, message, read } from './client.ts';
import { Export } from './Export.tsx';
import { Guide } from './guide/Guide.tsx';
import { LiveSettings, LiveStatus } from './LiveControls.tsx';
import { MapDialog } from './MapDialog.tsx';
import type { Place, Selection } from './MapEditor.tsx';
import type { Mode } from './scene/motion.ts';
import { useLive } from './useLive.ts';
import { Viewport } from './Viewport.tsx';
import { blockLocale, type Workspace } from './workspace.ts';
import './viewer.css';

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

/** Share the current snapshot's map selection and place permissions across viewer modes.
 * @param props Viewer context.
 * @param props.app Library, active display mode and notification callbacks.
 * @param props.project Project revision to read.
 * @returns Map controls, flight even before placement, saved plans or installation recovery.
 */
export function Viewer({ app, project }: { app: Workspace; project: Project }) {
   const [build, set] = useState<Build>();
   const current = build?.revision === project.revision && build.snapshot === project.snapshot;
   const [guide, follow] = useState(false);
   const [mode, select] = useState<Mode>('orbit');
   const [live, enable] = useState(true);
   const [messages, showMessages] = useState(true);
   const available = app.config.versions.some((v) => v.id === project.version);
   const { notify, refresh } = app;
   const { draft, task, connected } = useLive(
      build,
      available && mode === 'fly' && live && !guide,
      refresh
   );
   const launcher = useRef<HTMLButtonElement>(null);
   const [directory, showMap] = useState(false);
   const [selection, request] = useState<Selection>();
   const [scope, isolate] = useState<string>();
   const [pin, locate] = useState<{ id: string; visit: number; walkRevision?: number }>();
   const map = build?.map ?? emptyMap;
   const zones = useMemo(() => (build ? navigationZones(build) : []), [build]);
   const zone = zones.find((entry) => entry.id === scope);
   const destination = useMemo((): Point | undefined => {
      if (!build || !pin) return;
      const point = map.points.find((entry) => entry.id === pin.id);
      if (point) return [...point.at];
      const area = zones.find((entry) => entry.id === pin.id);
      if (area) return [...zoneDestination(build, area).at];
   }, [build, map, pin, zones]);
   const [x, y, z] = destination ?? [];
   const target = useMemo<Point | undefined>(() => {
      if (pin && x !== undefined && y !== undefined && z !== undefined) return [x, y, z];
   }, [pin, x, y, z]);
   const view = useMemo(() => (build && zone ? crop(build, zone) : build), [build, zone]);
   const proposal = draft?.build;
   const model = proposal ?? build;
   const visible = useMemo(
      () => (proposal && zone ? crop(proposal, zone) : (proposal ?? view)),
      [proposal, zone, view]
   );
   const surroundings = useMemo(() => {
      if (!model || !zone || !visible?.count || visible.count === model.count) return;
      const area = box(zone.from, zone.to);
      const blocks = model.blocks.filter(([x, y, z]) => !inside(area, x, y, z));
      return {
         ...model,
         blocks,
         count: blocks.length,
         size: extent(blocks).size,
         entities: model.entities?.filter(({ position }) => !inside(area, ...position)),
      };
   }, [model, zone, visible]);
   const focus = useMemo(
      () => (target && view && onPlan(view, target) ? target : undefined),
      [target, view]
   );
   const [error, fail] = useState('');
   const empty = mode === 'orbit' && !view?.count;
   const [cut, slice] = useState<number>();
   const viewLabel = guide ? 'Vista 3D' : 'Guía por capas';
   const [titles, setTitles] = useState(new Map<string, string>());
   const locale = blockLocale(app.config.languages[project.version] ?? [], app.locale);
   useEffect(() => {
      if (!view?.count) follow(false);
   }, [view?.count]);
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
      if (!available || current) return;
      const controller = new AbortController();
      const { signal } = controller;
      let retry: number | undefined;
      fail('');
      request(undefined);
      showMap(false);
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
      available,
      current,
      build,
      refresh,
      notify,
   ]);
   useEffect(() => {
      if (!selection) return;
      /** Cancel a pending canvas pick without closing a layer popover.
       * @param event Key press in the viewer.
       * @returns Nothing.
       */
      function cancel(event: KeyboardEvent) {
         if (event.key === 'Escape' && !document.querySelector(':popover-open')) request(undefined);
      }
      window.addEventListener('keydown', cancel);
      return () => window.removeEventListener('keydown', cancel);
   }, [selection]);

   /** Open a zone or point in the current view, using orbit beyond the plan's extents.
    * @param entry Destination, omitted to restore the full map.
    * @returns Nothing.
    */
   function visit(entry?: Place) {
      slice(undefined);
      showMap(false);
      if (entry && 'at' in entry) {
         const local = zone && view?.count && inside(box(zone.from, zone.to), ...entry.at);
         if (!local) isolate(undefined);
         locate((previous) => ({ id: entry.id, visit: (previous?.visit ?? 0) + 1 }));
         const destination = local ? view : build;
         if (guide && destination && !onPlan(destination, entry.at)) follow(false);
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
      showMap(false);
      follow(false);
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

   const location = zone?.name;
   const mapPanel = directory && current && (
      <MapDialog
         project={project}
         map={map}
         zones={zones}
         agentPlaces={build.agentPlaces}
         active={zone?.id}
         picking={!!selection}
         pick={view?.count ? request : undefined}
         visit={visit}
         walk={walk}
         refresh={app.refresh}
         close={() => {
            showMap(false);
            launcher.current?.focus();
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
         className="icon map-trigger"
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
      </button>
   );
   const key = build?.snapshot + ':' + (zone?.id ?? '');
   return (
      <main className="viewer">
         <header className="row">
            <a className="icon" href="#" aria-label="Volver a proyectos">
               <ArrowLeft size={22} />
            </a>
            <div className="project-heading grow row">
               <h1 className="ellipsis">{project.name}</h1>
               <span className="muted ellipsis">Java {project.version}</span>
            </div>
            {location && !selection && (
               <div className="row map-location">
                  <span className="ellipsis" title={location}>
                     {location}
                  </span>
                  <button
                     className="icon"
                     aria-label="Ver mapa completo"
                     title="Ver mapa completo"
                     onClick={() => visit()}
                  >
                     <X size={16} />
                  </button>
               </div>
            )}
            {guide && selection && mapAction}
            <button
               className="icon"
               title={viewLabel}
               aria-label={viewLabel}
               disabled={!view?.count || directory}
               onClick={() => follow(!guide)}
            >
               {guide ? <Box size={19} /> : <BookOpen size={19} />}
            </button>
            <BlockNames value={titles}>
               <Export
                  key={key}
                  project={project}
                  zone={zone}
                  map={map}
                  disabled={!current || !!selection}
                  schematic={!!view?.count}
                  support={view?.support}
               />
            </BlockNames>
         </header>
         {!available ? (
            <div className="center">
               <h2>Falta Minecraft Java {project.version}</h2>
               <p>Inicia esa versión desde el Launcher y vuelve a buscar las instalaciones.</p>
               <a className="btn primary" href="#ajustes">
                  Configurar Java
               </a>
            </div>
         ) : error ? (
            <div className="center error">{error}</div>
         ) : view && visible ? (
            <BlockNames value={titles}>
               <Viewport
                  mode={mode}
                  select={select}
                  zone={zone}
                  build={visible}
                  draft={!!draft}
                  segment={draft?.segment}
                  liveOverlay={
                     live &&
                     (draft || task || !view.count) && (
                        <LiveStatus
                           draft={draft}
                           task={task}
                           connected={connected}
                           messages={messages}
                        />
                     )
                  }
                  liveSettings={
                     <LiveSettings
                        live={live}
                        messages={messages}
                        enable={enable}
                        showMessages={showMessages}
                     />
                  }
                  surroundings={surroundings}
                  mapPanel={!guide && !empty && mapPanel}
                  mapAction={mode === 'orbit' && !guide && !empty && mapAction}
                  target={target}
                  walk={pin?.walkRevision === view.revision}
                  leavePlace={zone ? () => visit() : undefined}
                  pick={selection && pick}
                  display={app.display}
                  setDisplay={app.setDisplay}
                  hidden={guide || empty}
                  cut={cut}
                  slice={slice}
                  openGuide={() => {
                     select('orbit');
                     follow(true);
                  }}
               />
               {empty && (
                  <div className="center">
                     <PackageOpen className="construction-icon" size={44} aria-hidden="true" />
                     {zone ? (
                        <>
                           <h2>Esta zona aún no tiene bloques</h2>
                           <p>
                              Pide a tu IA que construya dentro de «{zone.name}»
                              {!build?.agentPlaces?.includes(zone.id) &&
                                 ' o ajusta sus esquinas en el mapa'}
                              .
                           </p>
                        </>
                     ) : (
                        <>
                           <h2>En construcción</h2>
                           <p>
                              Dile a tu IA qué construir en este proyecto de Blocksmith e indica su
                              nombre. Si hay varios con el mismo nombre, comparte este
                              identificador.
                           </p>
                           <code>{project.id}</code>
                           {!project.canUndo && (
                              <p>
                                 El nivel del mar está en Y {SEA_LEVEL}. Puedes pedir sótanos o
                                 cimientos por debajo.
                              </p>
                           )}
                        </>
                     )}
                     <button className="btn primary" onClick={() => select('fly')}>
                        <Send size={18} />
                        Vuelo libre
                     </button>
                     <div className="row">
                        {mapAction}
                        {zone ? (
                           <button className="btn" onClick={() => visit()}>
                              Ver mapa completo
                           </button>
                        ) : (
                           <a className="btn" href="#ajustes">
                              Ir a ajustes
                           </a>
                        )}
                     </div>
                  </div>
               )}
               {guide && !!view.count && (
                  <Guide
                     key={key + ':' + pin?.visit}
                     build={view}
                     context={surroundings ? build : undefined}
                     zones={zones}
                     zone={zone}
                     cut={cut}
                     visit={visit}
                     mapAction={!selection && mapAction}
                     target={focus}
                     pick={selection && pick}
                  />
               )}
            </BlockNames>
         ) : (
            <div className="center">
               <LoaderCircle className="spin" />
            </div>
         )}
         {(empty || guide) && mapPanel}
      </main>
   );
}
