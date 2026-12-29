import { Box, Footprints, MapPin, Maximize, Pencil } from 'lucide-react';
import { useState } from 'react';

import { MAX_WAYPOINTS } from '../shared/map.ts';
import type { Point, Project, ProjectMap, Zone } from '../shared/types.ts';
import { command, message } from './client.ts';
import { Dialog, SearchBox } from './Controls.tsx';
import { noOffset } from './guide/placement.ts';
import { type Editor, MapEditor, type Place, type Selection } from './MapEditor.tsx';
import { fold } from './workspace.ts';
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
   const populated = !!(zones.length || map.points.length);
   /** Return to the directory without publishing changes. No inputs.
    * @returns Nothing.
    */
   function back() {
      edit(undefined);
      fail('');
   }

   /** Replace the map atomically using the revision shown to the user.
    * @param file Edited map awaiting server validation.
    * @param destination Place to open after saving, omitted after removal.
    * @returns Completion after refreshing the project or reporting the failure.
    */
   async function save(file: ProjectMap, destination?: Place) {
      if (busy) return;
      setBusy(true);
      fail('');
      try {
         await command({ action: 'map', id: project.id, revision: project.revision, file });
         await refresh();
         visit(destination);
      } catch (error) {
         fail(message(error));
      } finally {
         setBusy(false);
      }
   }

   /** Save ordered places together, allocating unique IDs against earlier additions.
    * @param entries One zone, one or more points, or an empty list for removal.
    * @returns Nothing.
    */
   function submit(entries: Place[]) {
      if (!entries.length) {
         const id = editor?.initial?.id;
         void save({
            ...map,
            zones: map.zones.filter((place) => place.id !== id),
            points: map.points.filter((place) => place.id !== id),
         });
         return;
      }
      const next = { ...map };
      let first: Place | undefined;
      for (const entry of entries) {
         const place = { ...entry, id: entry.id || identifier(entry.name, next) };
         first ??= place;
         if ('at' in place) next.points = update(next.points, place);
         else next.zones = update(next.zones, place);
      }
      void save(next, first);
   }

   /** Show positions in the same coordinate system as the active view.
    * @param point Position in the original project.
    * @returns Comma-separated display coordinates.
    */
   function coordinatesOf(point: Point) {
      return point.map((value, axis) => value + offset[axis]).join(', ');
   }

   if (editor)
      return (
         <MapEditor
            editor={editor}
            offset={offset}
            remaining={MAX_WAYPOINTS - map.points.length}
            busy={busy}
            error={error}
            close={back}
            pick={pick}
            picking={picking}
            submit={submit}
         />
      );
   const term = fold(query);
   const matches = [...zones, ...map.points].filter((item) =>
      fold([item.name, item.id].join(' ')).includes(term)
   );
   return (
      <Dialog side title="Zonas y puntos" variant={menu ? 'back' : 'panel'} close={close}>
         <div className="map-directory stack">
            <div className="row map-actions">
               <button className="btn" onClick={() => edit({ kind: 'zone' })}>
                  <Box size={17} />
                  Zona
               </button>
               <button
                  className="btn"
                  disabled={map.points.length >= MAX_WAYPOINTS}
                  onClick={() => edit({ kind: 'point' })}
               >
                  <MapPin size={17} />
                  Punto
               </button>
            </div>
            {populated && <SearchBox label="Buscar zonas y puntos" value={query} change={search} />}
            {active !== undefined && (
               <button className="btn" onClick={() => visit()}>
                  <Maximize size={17} />
                  Ver mapa completo
               </button>
            )}
            {!populated ? (
               <p className="muted">
                  Crea una zona para construir por capas solo una parte del proyecto. Guarda puntos
                  para volver a lugares concretos.
               </p>
            ) : (
               <div className="map-places">
                  {!matches.length && (
                     <p className="muted" role="status">
                        Sin resultados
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
                              {point ? <MapPin size={18} /> : <Box size={18} />}
                              <span className="grow ellipsis">{item.name}</span>
                           </button>
                           {!agentPlaces?.includes(item.id) && (
                              <button
                                 className="icon"
                                 aria-label={'Editar ' + item.name}
                                 title="Editar"
                                 onClick={() =>
                                    edit({ kind: point ? 'point' : 'zone', initial: item })
                                 }
                              >
                                 <Pencil size={16} />
                              </button>
                           )}
                           <button
                              className="icon"
                              aria-label={travel}
                              title={project.count ? travel : 'Añade bloques para poder caminar'}
                              disabled={!project.count}
                              onClick={() => walk(item)}
                           >
                              <Footprints size={17} />
                           </button>
                        </div>
                     );
                  })}
               </div>
            )}
         </div>
      </Dialog>
   );
}
