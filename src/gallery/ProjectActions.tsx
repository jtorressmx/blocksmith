import { Copy, CopyPlus, Download, Earth, Ellipsis, MapPlus, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { terrainChunks, worldFormat, worldTypes } from '@shared/overworld.ts';
import type { Project } from '@shared/types.ts';
import { formats } from '@shared/versions.ts';
import { command, download, downloadProjectMap, downloadWorld, message } from '@/api/client.ts';
import { worldLabels, type Workspace } from '@/app/workspace.ts';

/** Share a stable ID with an agent without triggering a project edit.
 * @param props Button context.
 * @param props.id UUID of the selected project.
 * @param props.copy Receives the UUID and handles clipboard feedback.
 * @param props.menu Use the compact library menu style.
 * @returns A labeled copy button.
 */
export function CopyProjectId({
   id,
   copy,
   menu,
}: {
   id: string;
   copy: Workspace['copyId'];
   menu?: boolean;
}) {
   return (
      <button
         className={menu ? undefined : 'btn copy-project-id'}
         aria-label="Copiar ID de la construcción"
         title="Copiar ID de la construcción para el MCP"
         onClick={() => void copy(id)}
      >
         <Copy size={menu ? 16 : 18} aria-hidden="true" />
         <span>Copiar ID</span>
      </button>
   );
}

/** Show compatible world, structure and place downloads, retaining biome boundaries.
 * @param props Action context.
 * @param props.app Workspace callbacks.
 * @param props.project Entry targeted by all commands.
 * @returns A dismissible menu.
 */
export function ProjectActions({ app, project }: { app: Workspace; project: Project }) {
   const [open, toggle] = useState(false);
   const [loading, setLoading] = useState(false);
   const [below, placeBelow] = useState(false);
   const menu = useRef<HTMLDivElement>(null);
   const world = worldFormat(project.version);
   useEffect(() => {
      if (!open) return;
      /** Close on clicks outside this menu.
       * @param event Browser pointer event.
       * @returns Nothing.
       */
      function outside(event: PointerEvent) {
         if (event.target instanceof Node && !menu.current?.contains(event.target)) toggle(false);
      }
      document.addEventListener('pointerdown', outside);
      return () => document.removeEventListener('pointerdown', outside);
   }, [open]);
   /** Copy the current geometry to a separate entry. No inputs.
    * @returns Completion of the refresh.
    */
   async function duplicate() {
      await command({ action: 'duplicate', id: project.id });
      await app.refresh();
      app.notify('Copia creada en Construcciones.');
   }
   /** Import all available gaps, leaving existing chunks and model data intact. No inputs.
    * @returns Completion after refreshing the library or reporting the read error.
    */
   async function complete() {
      const site = project.world;
      if (!site?.chunks || loading) return;
      setLoading(true);
      try {
         const updated = await command({
            action: 'load-saved-chunks',
            id: project.id,
            revision: project.revision,
         });
         if (!updated?.world) return;
         const count = terrainChunks(updated.world) - site.chunks.length;
         await app.refresh();
         app.notify(
            count
               ? count === 1
                  ? 'Se añadió 1 chunk de la partida.'
                  : 'Se añadieron ' + count + ' chunks de la partida.'
               : 'La partida aún no tiene más chunks guardados en esta zona.'
         );
      } catch (error) {
         app.notify(message(error));
      } finally {
         setLoading(false);
      }
   }
   return (
      <div
         ref={menu}
         className="actions-menu"
         onKeyDown={(e) => {
            if (e.key === 'Escape') {
               toggle(false);
               menu.current?.querySelector('button')?.focus();
            }
         }}
         onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) toggle(false);
         }}
      >
         <button
            className="icon"
            aria-label={'Acciones de ' + project.name}
            aria-expanded={open}
            onClick={(event) => {
               placeBelow(
                  event.currentTarget.getBoundingClientRect().top < Math.min(300, innerHeight * 0.5)
               );
               toggle(!open);
            }}
         >
            <Ellipsis size={21} />
         </button>
         {open && (
            <div className={below ? 'menu below' : 'menu'} onClick={() => toggle(false)}>
               <CopyProjectId id={project.id} copy={app.copyId} menu />
               {project.world?.save && project.world.chunks && (
                  <button
                     disabled={loading}
                     onClick={() => void complete()}
                     title="Incluye los chunks excluidos dentro del radio. Conserva el terreno ya cargado."
                  >
                     <MapPlus size={16} />
                     {loading ? 'Leyendo partida…' : 'Cargar todos los chunks guardados'}
                  </button>
               )}
               <button onClick={() => app.show({ kind: 'rename', project })}>
                  <Pencil size={16} />
                  Renombrar
               </button>
               <button onClick={() => void duplicate().catch((e) => app.notify(message(e)))}>
                  <CopyPlus size={16} />
                  Duplicar
               </button>
               {world &&
                  (project.count > 0 || project.world) &&
                  worldTypes
                     .filter((type) =>
                        type === 'terrain'
                           ? project.world
                           : !project.world?.biomeMap && project.count > 0
                     )
                     .map((type) => (
                        <button
                           key={type}
                           onClick={() =>
                              void downloadWorld(project, type).catch((e) => app.notify(message(e)))
                           }
                        >
                           <Earth size={16} />
                           {project.world?.biomeMap ? 'Mapa jugable' : worldLabels[type]} .{world}
                        </button>
                     ))}
               <button
                  disabled={!project.count}
                  onClick={() => void download(project).catch((e) => app.notify(message(e)))}
               >
                  <Download size={16} />
                  Exportar .{formats[project.edition]}
               </button>
               <button
                  onClick={() =>
                     void downloadProjectMap(project).catch((e) => app.notify(message(e)))
                  }
               >
                  <Download size={16} />
                  Exportar .bsmap
               </button>
               <button className="error" onClick={() => app.show({ kind: 'remove', project })}>
                  <Trash2 size={16} />
                  Eliminar
               </button>
            </div>
         )}
      </div>
   );
}
