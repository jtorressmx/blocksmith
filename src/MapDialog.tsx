import { Box, Check, Crosshair, MapPin, Maximize, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';

import type { Project, ProjectMap } from '../shared/types.ts';
import { command, message } from './client.ts';
import { Dialog, SearchBox } from './Controls.tsx';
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

/** Browse and edit the current project's zones and points.
 * @param props Map context.
 * @param props.project Active project and expected revision.
 * @param props.map Complete navigation file.
 * @param props.active Current destination ID or empty string for manual coordinates.
 * @param props.picking Whether the editor is waiting for a canvas selection.
 * @param props.pick Receives a labeled cell selection request when a model is available.
 * @param props.visit Receives the selected place, or no value to restore the full project.
 * @param props.refresh Reloads project metadata without arguments after a successful save.
 * @param props.close Dismisses the dialog without arguments.
 * @returns A searchable list or place editor.
 */
export function MapDialog({
   project,
   map,
   active,
   picking,
   pick,
   visit,
   refresh,
   close,
}: {
   project: Project;
   map: ProjectMap;
   active?: string;
   picking: boolean;
   pick?: (request: Selection) => void;
   visit: (entry?: Place) => void;
   refresh: () => Promise<void>;
   close: () => void;
}) {
   const [query, search] = useState('');
   const [editor, edit] = useState<Editor>();
   const [busy, setBusy] = useState(false);
   const [error, fail] = useState('');
   const populated = !!(map.zones.length || map.points.length);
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

   /** Navigate temporarily or save a complete ordered file after one form change.
    * @param entry Updated place, absent for removal.
    * @returns Nothing.
    */
   function submit(entry?: Place) {
      if (editor?.kind === 'go') return visit(entry);
      if (!entry) {
         const id = editor?.initial?.id;
         void save({
            ...map,
            zones: map.zones.filter((place) => place.id !== id),
            points: map.points.filter((place) => place.id !== id),
         });
         return;
      }
      const place = { ...entry, id: entry.id || identifier(entry.name, map) };
      const next =
         'at' in place
            ? { points: update(map.points, place) }
            : { zones: update(map.zones, place) };
      void save({ ...map, ...next }, place);
   }

   if (editor)
      return (
         <MapEditor
            editor={editor}
            busy={busy}
            error={error}
            close={back}
            pick={pick}
            picking={picking}
            submit={submit}
         />
      );
   const term = fold(query);
   const matches = [...map.zones, ...map.points].filter((item) =>
      fold([item.name, item.id, item.note].join(' ')).includes(term)
   );
   return (
      <Dialog title="Zonas y puntos" close={close}>
         <div className="map-directory stack">
            <div className="row map-actions">
               <button className="btn" onClick={() => edit({ kind: 'zone' })}>
                  <Plus size={16} />
                  Zona
               </button>
               <button className="btn" onClick={() => edit({ kind: 'point' })}>
                  <Plus size={16} />
                  Punto
               </button>
               {!!project.count && (
                  <button className="btn" onClick={() => edit({ kind: 'go' })}>
                     <Crosshair size={16} />
                     Ir a XYZ
                  </button>
               )}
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
                     const action = point ? 'Ir a ' : 'Aislar ';
                     return (
                        <div className="row" key={item.id}>
                           <button
                              className="map-place grow"
                              aria-current={item.id === active ? 'location' : undefined}
                              aria-label={action + item.name}
                              title={action + item.name}
                              onClick={() => visit(item)}
                           >
                              {point ? <MapPin size={18} /> : <Box size={18} />}
                              <span className="grow">
                                 <strong>{item.name}</strong>
                                 <span className="muted">
                                    {point
                                       ? item.at.join(', ')
                                       : item.from.join(', ') + ' → ' + item.to.join(', ')}
                                 </span>
                                 {item.note && <span className="muted">{item.note}</span>}
                              </span>
                              {item.id === active && <Check size={17} />}
                           </button>
                           <button
                              className="icon"
                              aria-label={'Editar ' + item.name}
                              title="Editar"
                              onClick={() =>
                                 edit({ kind: point ? 'point' : 'zone', initial: item })
                              }
                           >
                              <Pencil size={17} />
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
