import { Copy, Ellipsis, FolderOpen, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

import type { ProjectSpace, SpaceRemoval, RemovalMode } from '@shared/spaces.ts';
import { message, renameSpace, removeSpace, spaceRemoval, spaceLink } from '@/api/client.ts';
import { navigateLibrary } from '@/api/space.ts';
import { number, type Workspace } from '@/app/workspace.ts';
import { Dialog } from '@/components/Controls.tsx';

type Context = { space: ProjectSpace; app: Workspace };
type Action = 'rename' | 'remove';

/** Edit a project label or review the fate of its contents before removal.
 * @param props Project operation and context.
 * @param props.app Refresh the project and display feedback.
 * @param props.space Destination observed when opening the action.
 * @param props.action Explicit operation chosen in the menu.
 * @param props.close Return to the card without arguments.
 * @returns A revision-checked form with inline failures.
 */
function SpaceActionDialog({
   app,
   space,
   action,
   close,
}: Context & { action: Action; close: () => void }) {
   const removing = action === 'remove';
   const [observed] = useState(space);
   const [name, edit] = useState(observed.name);
   const [contents, review] = useState<SpaceRemoval>();
   const [mode, decide] = useState<RemovalMode>();
   const [error, fail] = useState('');
   const [busy, pending] = useState(false);
   useEffect(() => {
      if (!removing) return;
      const controller = new AbortController();
      const { signal } = controller;
      void spaceRemoval(space.id, signal)
         .then((snapshot) => {
            if (!signal.aborted) review(snapshot);
         })
         .catch((error) => {
            if (!signal.aborted) fail(message(error));
         });
      return () => controller.abort();
   }, [removing, space.id]);
   const ready = removing ? !!contents && !!mode : !!name.trim() && name.trim() !== observed.name;
   /** Commit only the requested operation and refresh after a successful write. No inputs.
    * @returns Completion after reporting the outcome.
    */
   async function submit() {
      if (busy || !ready) return;
      pending(true);
      fail('');
      try {
         if (removing) {
            if (!contents || !mode) return;
            await removeSpace(space.id, contents.token, mode);
         } else await renameSpace(observed, name.trim());
      } catch (error) {
         fail(message(error));
         pending(false);
         return;
      }
      close();
      app.notify(
         !removing
            ? 'Nombre del proyecto actualizado.'
            : mode === 'keep'
              ? 'Proyecto eliminado. Sus elementos se conservaron sin proyecto.'
              : 'Proyecto y contenido eliminados.'
      );
      if (removing && app.config.space?.id === space.id) navigateLibrary('/', true);
      else await app.refresh(!removing).catch((error) => app.notify(message(error)));
   }
   return (
      <Dialog
         title={removing ? 'Eliminar proyecto' : 'Renombrar proyecto'}
         close={() => {
            if (!busy) close();
         }}
      >
         <form
            className="stack"
            onSubmit={(e) => {
               e.preventDefault();
               void submit();
            }}
         >
            {removing ? (
               <>
                  <strong>¿Qué quieres hacer con el contenido de «{observed.name}»?</strong>
                  {contents ? (
                     <>
                        <p className="muted">
                           {(
                              [
                                 [contents.builds, 'construcción', 'construcciones'],
                                 [contents.models, 'modelo 3D', 'modelos 3D'],
                                 [contents.libraries, 'librería', 'librerías'],
                                 [contents.plans, 'ficha pendiente', 'fichas pendientes'],
                              ] as const
                           )
                              .map(
                                 ([count, one, many]) =>
                                    number(count) + ' ' + (count === 1 ? one : many)
                              )
                              .join(' · ')}
                        </p>
                        <div className="stack removal-options">
                           <label>
                              <input
                                 type="radio"
                                 name="removal"
                                 disabled={busy}
                                 checked={mode === 'keep'}
                                 onChange={() => decide('keep')}
                              />
                              <span>
                                 Eliminar solo el proyecto
                                 <small>
                                    Conservar todo el contenido en las secciones generales, sin
                                    proyecto.
                                 </small>
                              </span>
                           </label>
                           <label>
                              <input
                                 type="radio"
                                 name="removal"
                                 disabled={busy}
                                 checked={mode === 'delete'}
                                 onChange={() => decide('delete')}
                              />
                              <span>
                                 Eliminar el proyecto y su contenido
                                 <small>
                                    Se eliminarán todos sus elementos e historiales. Esta acción no
                                    se puede deshacer.
                                 </small>
                              </span>
                           </label>
                        </div>
                     </>
                  ) : (
                     !error && <p role="status">Consultando contenido…</p>
                  )}
               </>
            ) : (
               <label>
                  Nombre del proyecto
                  <input
                     required
                     maxLength={80}
                     value={name}
                     disabled={busy}
                     onChange={(e) => {
                        edit(e.target.value);
                        fail('');
                     }}
                  />
               </label>
            )}
            {error && (
               <p className="error" role="alert">
                  {error}
               </p>
            )}
            <div className="actions">
               <button type="button" className="btn" disabled={busy} onClick={close}>
                  Cancelar
               </button>
               <button
                  className={removing ? 'btn danger' : 'btn primary'}
                  disabled={busy || !ready}
               >
                  {busy
                     ? 'Guardando…'
                     : !removing
                       ? 'Guardar nombre'
                       : mode === 'delete'
                         ? 'Eliminar todo'
                         : 'Eliminar proyecto'}
               </button>
            </div>
         </form>
      </Dialog>
   );
}

/** Offer the same project actions in the directory and inside a project.
 * @param props Project context.
 * @param props.app Library refresh and notification callbacks.
 * @param props.space Project owning the action menu.
 * @returns A keyboard-accessible menu with clipboard, editing and removal actions.
 */
export function SpaceActions({ space, app }: Context) {
   const id = useId();
   const menu = useRef<HTMLDivElement>(null);
   const trigger = useRef<HTMLButtonElement>(null);
   const [action, show] = useState<Action>();
   /** Restore focus before mounting the selected dialog.
    * @param next Project action chosen by the user.
    * @returns Nothing.
    */
   function choose(next: Action) {
      menu.current?.hidePopover();
      trigger.current?.focus();
      show(next);
   }
   return (
      <>
         <button
            className="icon"
            ref={trigger}
            popoverTarget={id}
            aria-label={'Opciones de ' + space.name}
            title="Opciones del proyecto"
         >
            <Ellipsis size={19} />
         </button>
         <div id={id} ref={menu} popover="auto" className="menu card-menu">
            {!app.config.space && (
               <a href={spaceLink(space.id)}>
                  <FolderOpen size={16} />
                  Abrir proyecto
               </a>
            )}
            <button
               onClick={() => {
                  menu.current?.hidePopover();
                  void app.copyId(space.id);
               }}
            >
               <Copy size={16} /> Copiar ID del proyecto
            </button>
            <button onClick={() => choose('rename')}>
               <Pencil size={16} />
               Renombrar proyecto
            </button>
            <button className="remove-space" onClick={() => choose('remove')}>
               <Trash2 size={16} />
               Eliminar proyecto
            </button>
         </div>
         {action && (
            <SpaceActionDialog
               app={app}
               space={space}
               action={action}
               close={() => show(undefined)}
            />
         )}
      </>
   );
}
