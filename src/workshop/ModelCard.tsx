import { apiUrl } from '@/api/space.ts';
import { Box, Copy, Download, Ellipsis, FolderInput, Radio, Trash2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';

import type { ModelLibrary } from '@shared/model-libraries.ts';
import { modelStyles, type ModelSummary } from '@shared/voxels.ts';
import { downloadModelProject, message, updateModelCard } from '@/api/client.ts';
import { Dialog, Select } from '@/components/Controls.tsx';
import type { Workspace } from '@/app/workspace.ts';

/** Display a revision-specific thumbnail or a placeholder when unavailable.
 * @param props Gallery data.
 * @param props.item Published model to illustrate.
 * @param props.workspace Optional directory project for the cover.
 * @returns A decorative image for a named link or selection row.
 */
export function ModelIcon({
   item,
   workspace,
}: {
   item: Pick<ModelSummary, 'id' | 'revision'>;
   workspace?: string;
}) {
   const [failed, fail] = useState(false);
   const query = new URLSearchParams({ id: item.id, revision: String(item.revision) });
   return failed ? (
      <Box size={32} />
   ) : (
      <img
         loading="lazy"
         alt=""
         src={apiUrl('voxel-cover?' + query, workspace)}
         onError={() => fail(true)}
      />
   );
}

type CardProps = {
   item: ModelSummary;
   libraries: ModelLibrary[];
   app: Pick<Workspace, 'copyId' | 'refresh' | 'notify'>;
};

/** Overlay the model name and groups on a thumbnail with gallery actions.
 * @param props Gallery data and workspace actions.
 * @param props.item A temporary activity card or published model summary.
 * @param props.libraries Available groups, including those containing this publication.
 * @param props.app Clipboard, gallery refresh and feedback callbacks.
 * @returns A read-only draft or a published card with actions and optional activity.
 */
export function ModelCard({ item, libraries, app }: CardProps) {
   const menuId = useId();
   const groups = libraries.filter((library) => library.modelIds.includes(item.id));
   const names = groups.map((group) => group.name).join(', ') || 'Sin librería';
   const label = item.name + ' · ' + modelStyles[item.style ?? 'free'];
   const status = !!item.activity && (
      <span className="model-activity" aria-label="Última actividad del agente">
         <Radio size={16} aria-hidden="true" />
         {item.temporary ? 'En creación' : 'En edición'} ·{' '}
         {new Date(item.activity).toLocaleTimeString('es-MX', { hour12: false })}
      </span>
   );
   if (item.temporary)
      return (
         <article className="card model-card model-pending" aria-label={item.name + ' en creación'}>
            <div className="cover">
               <div className="preview">
                  <div className="model-art">
                     <ModelIcon item={item} />
                  </div>
                  <div className="model-caption">
                     <span className="ellipsis model-name">{item.name}</span>
                     <span className="model-groups">Borrador privado</span>
                  </div>
               </div>
               {status}
            </div>
         </article>
      );
   return (
      <article className="card model-card">
         <div className="cover">
            {status}
            <a
               className="preview"
               href={'#modelos/' + item.id}
               title={label}
               aria-label={label}
               aria-describedby={menuId + '-groups'}
            >
               <div className="model-art">
                  <ModelIcon item={item} />
               </div>
               <div className="model-caption">
                  <span className="ellipsis model-name">{item.name}</span>
                  <span id={menuId + '-groups'} className="ellipsis model-groups" title={names}>
                     {names}
                  </span>
               </div>
            </a>
         </div>

         <ModelActions item={item} app={app} libraries={libraries} />
      </article>
   );
}

/** Share published model operations between the project grid and workshop.
 * @param props Model and gallery state.
 * @param props.item Published family and revision.
 * @param props.libraries Available destinations and current memberships.
 * @param props.app Actions for clipboard, updates and notifications.
 * @returns A menu and revision-checked move or delete confirmation.
 */
export function ModelActions({ item, libraries, app }: CardProps) {
   const menuId = useId();
   const menu = useRef<HTMLDivElement>(null);
   const trigger = useRef<HTMLButtonElement>(null);
   const [action, setAction] = useState<'move' | 'remove'>();
   const [from, setFrom] = useState<string[]>([]);
   const [to, setTo] = useState('');
   const [busy, pending] = useState(false);
   const [error, fail] = useState('');
   const groups = libraries.filter((library) => library.modelIds.includes(item.id));
   const label = item.name + ' · ' + modelStyles[item.style ?? 'free'];

   /** Open a confirmation with the membership snapshot visible at selection.
    * @param next Action selected from the card menu.
    * @returns Nothing.
    */
   function confirm(next: 'move' | 'remove') {
      menu.current?.hidePopover();
      trigger.current?.focus();
      setFrom(groups.map((group) => group.id));
      setTo(groups.length === 1 ? groups[0].id : '');
      fail('');
      setAction(next);
   }

   /** Save the confirmed action and refresh the gallery. No inputs.
    * @returns Completion after updating the gallery or displaying a recoverable error.
    */
   async function save() {
      if (busy || !action) return;
      pending(true);
      fail('');
      const target = { id: item.id, revision: item.revision };
      try {
         await updateModelCard(
            action === 'move' ? { ...target, action, from, to: to || null } : { ...target, action }
         );
      } catch (error) {
         fail(message(error));
         return;
      } finally {
         pending(false);
      }
      setAction(undefined);
      app.notify(action === 'move' ? 'Modelo movido.' : 'Modelo eliminado.');
      await app.refresh().catch((error) => app.notify(message(error)));
   }

   /** Dismiss the dialog when there is no save in progress. No inputs.
    * @returns Nothing.
    */
   function close() {
      if (!busy) setAction(undefined);
   }

   return (
      <>
         <button
            ref={trigger}
            className="model-actions"
            popoverTarget={menuId}
            title={'Acciones de ' + label}
            aria-label={'Acciones de ' + label}
         >
            <Ellipsis size={19} />
         </button>
         <div ref={menu} id={menuId} className="menu card-menu" popover="auto">
            <button
               onClick={() => {
                  menu.current?.hidePopover();
                  trigger.current?.focus();
                  void app.copyId(item.id);
               }}
            >
               <Copy size={16} /> Copiar ID
            </button>
            <button
               onClick={() => {
                  menu.current?.hidePopover();
                  trigger.current?.focus();
                  void downloadModelProject(item).catch((error) => app.notify(message(error)));
               }}
            >
               <Download size={16} />
               Exportar modelo
            </button>
            <button onClick={() => confirm('move')}>
               <FolderInput size={16} /> Mover a librería
            </button>
            <button className="error" onClick={() => confirm('remove')}>
               <Trash2 size={16} /> Eliminar
            </button>
         </div>
         {action && (
            <Dialog
               title={action === 'move' ? 'Mover a librería' : 'Eliminar modelo'}
               close={close}
            >
               {action === 'move' ? (
                  <>
                     <p>Elige la librería de destino para «{item.name}».</p>
                     <Select label="Librería de destino" value={to} change={setTo}>
                        <option value="">Sin librería</option>
                        {libraries.map((group) => (
                           <option key={group.id} value={group.id}>
                              {group.name}
                           </option>
                        ))}
                     </Select>
                     {from.length > 0 && (
                        <p className="muted">El modelo saldrá de las demás librerías.</p>
                     )}
                     {!libraries.length && (
                        <p className="muted">
                           Crea una librería en la galería de modelos para moverlo.
                        </p>
                     )}
                  </>
               ) : (
                  <p>
                     ¿Eliminar «{item.name}» de la galería y de todas sus librerías? Esta acción es
                     permanente.
                  </p>
               )}
               {error && (
                  <p className="error" role="alert">
                     {error}
                  </p>
               )}
               <div className="actions">
                  <button className="btn" disabled={busy} onClick={close}>
                     Cancelar
                  </button>
                  <button
                     className={'btn ' + (action === 'move' ? 'primary' : 'danger')}
                     disabled={
                        busy ||
                        (action === 'move' &&
                           (to ? from.length === 1 && from[0] === to : !from.length))
                     }
                     onClick={() => void save()}
                  >
                     {action === 'move' ? 'Mover modelo' : 'Eliminar modelo'}
                  </button>
               </div>
            </Dialog>
         )}
      </>
   );
}
