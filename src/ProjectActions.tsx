import { Copy, Download, Ellipsis, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { Project } from '../shared/types.ts';
import { command, download, downloadProjectMap, message } from './client.ts';
import type { Workspace } from './workspace.ts';

/** Show independent actions for a selected project.
 * @param props Action context.
 * @param props.app Workspace callbacks.
 * @param props.project Entry targeted by all commands.
 * @returns A dismissible menu.
 */
export function ProjectActions({ app, project }: { app: Workspace; project: Project }) {
   const [open, toggle] = useState(false);
   const [below, placeBelow] = useState(false);
   const menu = useRef<HTMLDivElement>(null);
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
      app.notify('Copia creada en Proyectos.');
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
                  event.currentTarget.getBoundingClientRect().top < Math.min(224, innerHeight * 0.5)
               );
               toggle(!open);
            }}
         >
            <Ellipsis size={21} />
         </button>
         {open && (
            <div className={below ? 'menu below' : 'menu'} onClick={() => toggle(false)}>
               <button onClick={() => app.show({ kind: 'rename', project })}>
                  <Pencil size={16} />
                  Renombrar
               </button>
               <button onClick={() => void duplicate().catch((e) => app.notify(message(e)))}>
                  <Copy size={16} />
                  Duplicar
               </button>
               <button
                  disabled={!project.count}
                  onClick={() => void download(project).catch((e) => app.notify(message(e)))}
               >
                  <Download size={16} />
                  Exportar .litematic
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
