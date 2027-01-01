import { Box, Footprints, MapPin, Maximize, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { MAX_WAYPOINTS } from '@shared/map.ts';
import type { Point, Project, ProjectMap, Zone } from '@shared/types.ts';
import { command, message } from '@/api/client.ts';
import { Dialog, SearchBox } from '@/components/Controls.tsx';
import { noOffset } from '@/guide/placement.ts';
import { type Editor, MapEditor, type Place, type Selection } from './MapEditor.tsx';
import { fold } from '@/app/workspace.ts';
import './map.css';

/** Give a new place an agent-friendly key independent of subsequent renames.
 * @param name Display label.
 * @param map Existing project map.
 * @returns A unique ASCII identifier within the file.
 */
function identifier(name: string, map: ProjectMap) {
   const base =
      fold(name)
         .replace(/[^a-z0-9]+/g, '-')
         .slice(0, 58)
         .replace(/^-|-$/g, '') || 'lugar';
   const used = new Set([...map.zones, ...map.points].map((entry) => entry.id));
   let id = base;
   for (let n = 2; used.has(id); n++) id = base + '-' + n;
   return id;
}

/** Replace or append one definition, preserving the file's construction order.
 * @param places Original definitions of one kind.
 * @param entry Edited or new definition with a unique key.
 * @returns A new ordered list.
 */
function update<T extends Place>(places: T[], entry: T) {
   const next = new Map(places.map((place) => [place.id, place]));
   next.set(entry.id, entry);
   return [...next.values()];
}

/** Browse saved places and offer the editor only for user-managed entries.
 * @param props Map context.
 * @param props.project Active project and expected revision.
 * @param props.map Complete navigation file for saves and ID allocation.
 * @param props.offset Optional guide translation for displaying and entering coordinates.
 * @param props.zones Visible zones excluding duplicates of the full project.
 * @param props.agentPlaces IDs managed through MCP, omitted for wholly manual maps.
 * @param props.active Current saved destination ID.
 * @param props.suspended Release the sidebar during a first-person visit.
 * @param props.menu Return to the sidebar menu when leaving the directory.
 * @param props.picking Whether the editor is waiting for a canvas selection.
 * @param props.pick Receives a labeled cell selection request when a model is available.
 * @param props.visit Receives the selected place, or no value to restore the full project.
 * @param props.walk Receives the zone or point to enter in first person.
 * @param props.refresh Reloads project metadata without arguments after a successful save.
 * @param props.close Dismisses the dialog without arguments.
 * @returns A searchable list or place editor.
 */
export function MapDialog({
   project,
   map,
   offset = noOffset,
   zones,
   agentPlaces,
   active,
   menu,
   suspended,
   picking,
   pick,
   visit,
   walk,
   refresh,
   close,
}: {
   project: Project;
   map: ProjectMap;
   offset?: Point;
   zones: Zone[];
   agentPlaces?: string[];
   active?: string;
   menu: boolean;
   suspended: boolean;
   picking: boolean;
   pick?: (request: Selection) => void;
   visit: (entry?: Place) => void;
   walk: (entry: Place) => void;
   refresh: () => Promise<void>;
   close: () => void;
}) {
   const [query, search] = useState('');
   const [editor, edit] = useState<Editor>();
   const [busy, setBusy] = useState(false);
   const [error, fail] = useState('');
   const [removal, confirm] = useState<Place>();
   const [kind, selectKind] = useState<Editor['kind']>(() =>
      map.points.length && (!zones.length || map.points.some((item) => item.id === active))
         ? 'point'
         : 'zone'
   );
   const [revision, setRevision] = useState(project.revision);
   if (revision !== project.revision) {
      setRevision(project.revision);
      edit(undefined);
      confirm(undefined);
      fail('');
   }

   /** Return to the directory without publishing changes. No inputs.
    * @returns Nothing.
    */
   function back() {
      edit(undefined);
      fail('');
   }

   /** Publish one revision-checked change, retaining the view when removing another place.
    * @param change Complete edited map with a destination, or one confirmed place ID.
    * @param change.file Complete map after adding or editing places.
    * @param change.destination First place to display after a successful save.
    * @param change.remove Single ID to remove from the saved map.
    * @returns Completion after refreshing the project or reporting a failure.
    */
   async function save(change: { file: ProjectMap; destination: Place } | { remove: string }) {
      if (busy) return;
      setBusy(true);
      fail('');
      try {
         const { id } = project;
         await command(
            'remove' in change
               ? { action: 'remove-place', id, revision, place: change.remove }
               : { action: 'map', id, revision, file: change.file }
         );
         await refresh();
         confirm(undefined);
         back();
         if ('destination' in change) {
            search('');
            visit(change.destination);
         } else if (active === change.remove) visit();
      } catch (error) {
         fail(message(error));
      } finally {
         setBusy(false);
      }
   }

   /** Save ordered places together, allocating unique IDs against earlier additions.
    * @param entries One zone or one or more points.
    * @returns Nothing.
    */
   function submit(entries: Place[]) {
      const next = { ...map };
      let first: Place | undefined;
      for (const entry of entries) {
         const place = { ...entry, id: entry.id || identifier(entry.name, next) };
         first ??= place;
         if ('at' in place) next.points = update(next.points, place);
         else next.zones = update(next.zones, place);
      }
      if (first) void save({ file: next, destination: first });
   }

   /** Show positions in the same coordinate system as the active view.
    * @param point Position in the original project.
    * @returns Comma-separated display coordinates.
    */
   function coordinatesOf(point: Point) {
      return point.map((value, axis) => value + offset[axis]).join(', ');
   }

   const term = fold(query);
   const points = kind === 'point';
   const entries = points ? map.points : zones;
   const matches = entries.filter((item) => fold([item.name, item.id].join(' ')).includes(term));
   const create = points ? 'Nuevo punto' : 'Nueva zona';

   return (
      <>
         {editor ? (
            <MapEditor
               editor={editor}
               offset={offset}
               remaining={MAX_WAYPOINTS - map.points.length}
               busy={busy}
               error={removal ? '' : error}
               close={back}
               pick={pick}
               picking={picking}
               submit={submit}
               remove={confirm}
            />
         ) : (
            <Dialog
               side
               suspended={suspended}
               title="Zonas y puntos"
               variant={menu ? 'back' : 'panel'}
               close={close}
            >
               <div className="map-directory stack">
                  <div className="map-kinds row" role="group" aria-label="Tipo de lugar">
                     {(
                        [
                           ['zone', 'Zonas', Box, zones.length],
                           ['point', 'Puntos', MapPin, map.points.length],
                        ] as const
                     ).map(([value, label, Icon, count]) => (
                        <button
                           key={value}
                           aria-pressed={kind === value}
                           onClick={() => {
                              if (kind === value) return;
                              selectKind(value);
                              search('');
                           }}
                        >
                           <Icon size={16} aria-hidden="true" />
                           {label}
                           <span>{count}</span>
                        </button>
                     ))}
                  </div>
                  {!!entries.length && (
                     <SearchBox
                        label={points ? 'Buscar puntos' : 'Buscar zonas'}
                        value={query}
                        change={search}
                     />
                  )}
                  <div
                     key={kind}
                     className="map-places"
                     role="group"
                     aria-label={points ? 'Puntos' : 'Zonas'}
                  >
                     {!matches.length && (
                        <p className="muted" role="status">
                           {entries.length
                              ? 'Sin resultados'
                              : points
                                ? 'Guarda un punto para volver a una posición concreta.'
                                : 'Crea una zona para aislar una parte de la construcción.'}
                        </p>
                     )}
                     {matches.map((item) => {
                        const point = 'at' in item;
                        const action = (point ? 'Ir a ' : 'Aislar ') + item.name;
                        const travel = 'Caminar desde ' + item.name;
                        const coordinates = point
                           ? coordinatesOf(item.at)
                           : coordinatesOf(item.from) + ' → ' + coordinatesOf(item.to);
                        return (
                           <div className="row" key={item.id}>
                              <button
                                 className="map-place grow"
                                 aria-current={item.id === active ? 'location' : undefined}
                                 aria-label={action}
                                 aria-description={coordinates}
                                 title={action + '\n' + coordinates}
                                 onClick={() => visit(item)}
                              >
                                 <span>{item.name}</span>
                              </button>
                              <button
                                 className="icon"
                                 aria-label={travel}
                                 title={project.count ? travel : 'Añade bloques para poder caminar'}
                                 disabled={!project.count}
                                 onClick={() => walk(item)}
                              >
                                 <Footprints size={17} />
                              </button>
                              {!agentPlaces?.includes(item.id) && (
                                 <button
                                    className="icon"
                                    aria-label={'Editar ' + item.name}
                                    title="Editar"
                                    onClick={() => edit({ kind, initial: item })}
                                 >
                                    <Pencil size={16} />
                                 </button>
                              )}
                              <button
                                 className="icon map-remove"
                                 aria-label={'Eliminar ' + item.name}
                                 title={point ? 'Eliminar punto' : 'Eliminar zona'}
                                 onClick={() => confirm(item)}
                              >
                                 <Trash2 size={16} />
                              </button>
                           </div>
                        );
                     })}
                  </div>
                  <div className="map-actions row">
                     <button
                        className="btn grow"
                        disabled={points && map.points.length >= MAX_WAYPOINTS}
                        onClick={() => edit({ kind })}
                     >
                        <Plus size={17} />
                        {create}
                     </button>
                     {active !== undefined && (
                        <button
                           className="icon"
                           title="Ver mapa completo"
                           aria-label="Ver mapa completo"
                           onClick={() => visit()}
                        >
                           <Maximize size={17} />
                        </button>
                     )}
                  </div>
               </div>
            </Dialog>
         )}
         {removal && (
            <Dialog
               title={'at' in removal ? 'Eliminar punto' : 'Eliminar zona'}
               close={() => {
                  if (busy) return;
                  confirm(undefined);
                  fail('');
               }}
            >
               <p>Se quitará «{removal.name}» del mapa. Los bloques se conservarán.</p>
               {error && (
                  <p role="alert" className="error">
                     {error}
                  </p>
               )}
               <div className="actions">
                  <button
                     className="btn"
                     disabled={busy}
                     onClick={(event) => event.currentTarget.closest('dialog')?.requestClose()}
                  >
                     Cancelar
                  </button>
                  <button
                     className="btn danger"
                     disabled={busy}
                     onClick={() => void save({ remove: removal.id })}
                  >
                     Eliminar
                  </button>
               </div>
            </Dialog>
         )}
      </>
   );
}
