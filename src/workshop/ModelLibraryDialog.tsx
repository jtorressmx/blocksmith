import { Trash2 } from 'lucide-react';
import { useState } from 'react';

import type { LibraryChange, ModelLibrary } from '@shared/model-libraries.ts';
import { modelStyles, type ModelSummary } from '@shared/voxels.ts';
import { message, saveLibrary } from '@/api/client.ts';
import { Dialog } from '@/components/Controls.tsx';
import { ModelIcon } from './ModelCard.tsx';
import { fold } from '@/app/workspace.ts';

/** Edit a snapshot of a group's membership without changing published models.
 * @param props Selection and navigation callbacks.
 * @param props.library Original group and revision, omitted for creation.
 * @param props.items Eligible publications, independent of gallery filters.
 * @param props.close Dismiss without saving.
 * @param props.saved Select the committed group or return to all models on removal.
 * @returns A searchable membership checklist or a removal confirmation.
 */
export function ModelLibraryDialog({
   library,
   items,
   close,
   saved,
}: {
   library?: ModelLibrary;
   items: ModelSummary[];
   close: () => void;
   saved: (id: string | null) => void;
}) {
   const [name, setName] = useState(library?.name ?? '');
   const [selected, setSelected] = useState(() => new Set(library?.modelIds));
   const [query, search] = useState('');
   const [removing, remove] = useState(false);
   const [busy, pending] = useState(false);
   const [error, fail] = useState('');
   const term = fold(query);
   const matches = items.filter((item) => fold(item.name).includes(term) || item.id === term);
   const selectedIds = library
      ? [...selected]
      : items.filter((item) => selected.has(item.id)).map((item) => item.id);
   const emptyMessage = items.length
      ? 'No se encontró ese modelo.'
      : library
        ? 'Aún no hay modelos en la galería.'
        : 'No hay modelos sin librería.';

   /** Commit only the membership changes confirmed in this dialog.
    * @param change Validated by the server against the opening revision.
    * @returns Completion after selection or an inline error.
    */
   async function commit(change: LibraryChange) {
      pending(true);
      fail('');
      try {
         const result = await saveLibrary(change);
         saved(result.id);
      } catch (error) {
         fail(message(error));
         pending(false);
      }
   }
   if (removing && library)
      return (
         <Dialog title="Eliminar librería" close={close}>
            <p>
               ¿Eliminar «{library.name}»? Sus modelos seguirán en la galería y en las demás
               librerías.
            </p>
            {error && (
               <p role="alert" className="error">
                  {error}
               </p>
            )}
            <div className="actions">
               <button className="btn" disabled={busy} onClick={() => remove(false)}>
                  Cancelar
               </button>
               <button
                  className="btn danger"
                  disabled={busy}
                  onClick={() =>
                     void commit({ action: 'remove', id: library.id, revision: library.revision })
                  }
               >
                  Eliminar librería
               </button>
            </div>
         </Dialog>
      );
   return (
      <Dialog title={library ? 'Editar librería' : 'Nueva librería'} close={close}>
         <form
            className="stack model-library-form"
            onSubmit={(event) => {
               event.preventDefault();
               const fields = { name: name.trim(), modelIds: selectedIds };
               void commit(
                  library
                     ? { ...fields, action: 'update', id: library.id, revision: library.revision }
                     : { ...fields, action: 'create' }
               );
            }}
         >
            <label>
               Nombre
               <input
                  required
                  maxLength={80}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Ej. Animales del bosque"
               />
            </label>
            {library && (
               <label>
                  ID de la librería
                  <input value={library.id} readOnly />
               </label>
            )}
            <div className="stack member-picker">
               <label>
                  {library ? 'Modelos' : 'Modelos sin librería'} ({selectedIds.length})
                  <input
                     type="search"
                     placeholder="Buscar por nombre o pegar ID"
                     value={query}
                     onChange={(event) => search(event.target.value)}
                     onKeyDown={(event) => {
                        if (event.key !== 'Enter') return;
                        event.preventDefault();
                        if (matches.length === 1) {
                           setSelected(new Set(selected).add(matches[0].id));
                           search('');
                        }
                     }}
                  />
               </label>
               <div className="member-list" role="group" aria-label="Modelos de la librería">
                  {matches.map((item) => (
                     <label
                        key={item.id + item.revision}
                        className="row"
                        title={item.name + ' · ' + item.id}
                     >
                        <input
                           type="checkbox"
                           checked={selected.has(item.id)}
                           onChange={(event) => {
                              const next = new Set(selected);
                              if (event.target.checked) next.add(item.id);
                              else next.delete(item.id);
                              setSelected(next);
                           }}
                        />
                        <ModelIcon item={item} />
                        <span className="grow ellipsis">{item.name}</span>
                        <small className="muted">{modelStyles[item.style ?? 'free']}</small>
                     </label>
                  ))}
                  {!matches.length && <p className="muted">{emptyMessage}</p>}
               </div>
            </div>
            {error && (
               <p role="alert" className="error">
                  {error}
               </p>
            )}
            <div className="actions">
               {library && (
                  <button
                     className="icon"
                     type="button"
                     disabled={busy}
                     title="Eliminar librería"
                     aria-label="Eliminar librería"
                     onClick={() => {
                        fail('');
                        remove(true);
                     }}
                  >
                     <Trash2 size={18} />
                  </button>
               )}
               <button type="button" className="btn" onClick={close}>
                  Cancelar
               </button>
               <button className="btn primary" disabled={busy || !name.trim()}>
                  {library ? 'Guardar' : 'Crear librería'}
               </button>
            </div>
         </form>
      </Dialog>
   );
}
