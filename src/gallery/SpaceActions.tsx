import { Box, Boxes, CopyPlus, Ellipsis, FolderOpen, Pencil } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

import type { ProjectSpace, SpaceChoice } from '@shared/spaces.ts';
import { addToSpace, message, renameSpace, spaceChoices, spaceLink } from '@/api/client.ts';
import { releaseLabel } from '@/app/CreateSpaceDialog.tsx';
import { fold, type Workspace } from '@/app/workspace.ts';
import { Dialog, SearchBox } from '@/components/Controls.tsx';

type Context = { space: ProjectSpace; app: Workspace; copied?: () => void };
type Action = 'rename' | 'copy';

/** Edit a project label or add an independent snapshot of a standalone file.
 * @param props Project operation and context.
 * @param props.app Refresh the project and display feedback.
 * @param props.space Destination observed when opening the action.
 * @param props.copied Refresh the destination cover after a copy, without arguments.
 * @param props.action Explicit operation chosen in the menu.
 * @param props.close Return to the card without arguments.
 * @returns A revision-checked form with inline failures.
 */
function SpaceActionDialog({
   app,
   space,
   action,
   copied,
   close,
}: Context & { action: Action; close: () => void }) {
   const copying = action === 'copy';
   const [observed] = useState(space);
   const [name, edit] = useState(observed.name);
   const [items, setItems] = useState<SpaceChoice[]>();
   const [query, search] = useState('');
   const [selected, select] = useState<SpaceChoice>();
   const [error, fail] = useState('');
   const [busy, pending] = useState(false);
   const term = fold(query);
   const matches = items?.filter((item) => fold(item.name).includes(term) || item.id === term);
   useEffect(() => {
      if (!copying) return;
      const controller = new AbortController();
      const { signal } = controller;
      void spaceChoices(space.id, signal)
         .then((choices) => {
            if (!signal.aborted) setItems(choices);
         })
         .catch((error) => {
            if (!signal.aborted) fail(message(error));
         });
      return () => controller.abort();
   }, [copying, space.id]);
   const ready = copying ? !!selected : !!name.trim() && name.trim() !== observed.name;
   /** Commit only the requested operation and refresh after a successful write. No inputs.
    * @returns Completion after reporting the outcome.
    */
   async function submit() {
      if (busy || !ready) return;
      pending(true);
      fail('');
      try {
         if (selected) {
            await addToSpace(space.id, selected);
         } else await renameSpace(observed, name.trim());
      } catch (error) {
         fail(message(error));
         pending(false);
         return;
      }
      close();
      if (copying) copied?.();
      app.notify(
         copying ? 'Copia añadida a «' + space.name + '».' : 'Nombre del proyecto actualizado.'
      );
      await app.refresh(!copying).catch((error) => app.notify(message(error)));
   }
   return (
      <Dialog
         title={copying ? 'Añadir desde la biblioteca' : 'Renombrar proyecto'}
         close={() => {
            if (!busy) close();
         }}
      >
         {copying ? (
            <div className="stack space-library">
               <div>
                  <strong>{space.name}</strong>
                  <p className="muted">{releaseLabel(space.target)}</p>
               </div>
               {!items ? (
                  !error && <p role="status">Cargando archivos…</p>
               ) : !items.length ? (
                  <p>No hay archivos independientes compatibles con esta versión.</p>
               ) : (
                  <>
                     <SearchBox
                        label="Buscar por nombre o ID"
                        value={query}
                        change={(value) => {
                           search(value);
                           select(undefined);
                           fail('');
                        }}
                     />
                     <div className="space-choices" role="group" aria-label="Archivos compatibles">
                        {matches?.length ? (
                           matches.map((item) => (
                              <button
                                 key={item.kind + item.id}
                                 disabled={busy}
                                 aria-pressed={selected === item}
                                 onClick={() => {
                                    select(item);
                                    fail('');
                                 }}
                              >
                                 {item.kind === 'build' ? <Boxes size={20} /> : <Box size={20} />}
                                 <span className="grow">
                                    <strong>{item.name}</strong>
                                    <small>
                                       {item.kind === 'build' ? 'Construcción' : 'Modelo 3D'}
                                    </small>
                                 </span>
                              </button>
                           ))
                        ) : (
                           <p className="muted">Sin resultados</p>
                        )}
                     </div>
                     <p className="muted">
                        Se copiará la versión actual. El original seguirá en su biblioteca.
                     </p>
                  </>
               )}
            </div>
         ) : null}
         <form
            className="stack"
            onSubmit={(e) => {
               e.preventDefault();
               void submit();
            }}
         >
            {!copying && (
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
               <button className="btn primary" disabled={busy || !ready}>
                  {busy ? 'Guardando…' : copying ? 'Añadir copia' : 'Guardar nombre'}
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
 * @param props.copied Request a new cover without arguments after adding a copy.
 * @returns A keyboard-accessible menu with scoped gallery links and editing dialogs.
 */
export function SpaceActions({ space, app, copied }: Context) {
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
            <a href={spaceLink(space.id, 'construcciones')}>
               <Boxes size={16} />
               Ver construcciones
            </a>
            <a href={spaceLink(space.id, 'modelos')}>
               <Box size={16} />
               Ver modelos 3D
            </a>
            <button onClick={() => choose('copy')}>
               <CopyPlus size={16} />
               Añadir desde la biblioteca
            </button>
            <button onClick={() => choose('rename')}>
               <Pencil size={16} />
               Renombrar proyecto
            </button>
         </div>
         {action && (
            <SpaceActionDialog
               app={app}
               space={space}
               action={action}
               copied={copied}
               close={() => show(undefined)}
            />
         )}
      </>
   );
}
