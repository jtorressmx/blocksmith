import { Info } from 'lucide-react';
import { useId, useRef, useState } from 'react';

import { manualProjectCreation } from '../shared/api.ts';
import { mapRequirement } from '../shared/map.ts';
import type { Project } from '../shared/types.ts';
import { command, message, upload } from './client.ts';
import { Dialog, Select } from './Controls.tsx';
import { type Panel, projectLink, type Workspace } from './workspace.ts';

const labels = {
   create: ['Nuevo proyecto', 'Crear proyecto'],
   import: ['Importar archivo', 'Importar'],
   rename: ['Renombrar proyecto', 'Guardar'],
   remove: ['Eliminar proyecto', 'Eliminar'],
};

/** Explain how to make additional Java versions available. No inputs.
 * @returns A focusable help button and a dismissible tooltip.
 */
function VersionHelp() {
   const id = useId();
   const tip = useRef<HTMLSpanElement>(null);
   return (
      <span
         className="version-help"
         onPointerLeave={(event) => {
            if (!event.currentTarget.matches(':focus-within')) tip.current?.hidePopover();
         }}
      >
         <button
            type="button"
            className="icon"
            aria-label="Cómo usar otra versión"
            aria-describedby={id}
            popoverTarget={id}
            popoverTargetAction="show"
            onFocus={() => tip.current?.showPopover()}
            onBlur={() => tip.current?.hidePopover()}
            onPointerEnter={(event) => {
               if (event.pointerType === 'mouse') tip.current?.showPopover();
            }}
         >
            <Info size={16} />
         </button>
         <span ref={tip} id={id} role="tooltip" popover="auto">
            Para usar otra versión de Minecraft Java, instálala e iníciala al menos una vez desde
            Minecraft Launcher.
         </span>
      </span>
   );
}

/** Handle project creation, file selection and confirmed changes.
 * @param props Dialog context.
 * @param props.app Active workspace.
 * @param props.items Library projects available as map destinations.
 * @param props.panel Operation and target.
 * @returns A form for the selected action, with manual creation disabled when paused.
 */
export function ProjectDialog({
   app,
   panel,
   items,
}: {
   app: Workspace;
   panel: Panel;
   items: Project[];
}) {
   const versionId = useId();
   const [name, setName] = useState('project' in panel ? panel.project.name : '');
   const [version, select] = useState(app.config.versions[0]?.id ?? '');
   const [file, setFile] = useState<File>();
   const [target, selectTarget] = useState<Project>();
   const isMap = file?.name.toLowerCase().endsWith('.bsmap');
   const [error, fail] = useState('');
   const [busy, save] = useState(false);
   const { kind } = panel;
   const [title, action] = labels[kind];
   const creating = kind === 'create' || (kind === 'import' && !!file && !target);
   const creationDisabled = kind === 'create' && !manualProjectCreation.enabled;

   /** Execute the available command and refresh the library. No inputs.
    * @returns Completion after the dialog closes or validation fails.
    */
   async function submit() {
      if (creationDisabled) return;
      fail('');
      save(true);
      try {
         let created;
         switch (panel.kind) {
            case 'import':
               if (!file) throw new Error('Selecciona un archivo .litematic o .bsmap.');
               if (isMap) {
                  if (file.size > 512 * 1024) throw new Error('El archivo supera los 512 KB.');
                  const data: unknown = JSON.parse(await file.text());
                  const requirement = mapRequirement(data, app.config.release);
                  if (requirement.error) throw new Error(requirement.error);
                  created = await command(
                     target
                        ? { action: 'map', id: target.id, revision: target.revision, file: data }
                        : { action: 'import-map', name: name.trim(), version, file: data }
                  );
               } else {
                  if (!file.name.toLowerCase().endsWith('.litematic'))
                     throw new Error('Selecciona un archivo .litematic o .bsmap.');
                  created = await upload(name.trim(), version, file);
               }
               break;
            case 'create':
               created = await command({
                  action: 'create',
                  name: name.trim(),
                  version,
                  template: '',
               });
               break;
            case 'rename':
               await command({ action: 'rename', id: panel.project.id, name: name.trim() });
               break;
            case 'remove':
               await command({ action: 'remove', id: panel.project.id });
               break;
         }
         await app.refresh();
         app.show(null);
         if (created) location.hash = projectLink(created.id);
      } catch (e) {
         fail(
            isMap && e instanceof SyntaxError
               ? 'Selecciona un archivo .bsmap con JSON válido.'
               : message(e)
         );
      } finally {
         save(false);
      }
   }
   return (
      <Dialog title={title} close={() => app.show(null)}>
         <form
            className="stack"
            onSubmit={(e) => {
               e.preventDefault();
               void submit();
            }}
         >
            {kind === 'import' && (
               <label>
                  Litematica (.litematic) o mapa (.bsmap)
                  <input
                     type="file"
                     accept=".litematic,.bsmap"
                     disabled={busy}
                     required
                     onChange={(e) => {
                        const f = e.target.files?.[0];
                        setFile(f);
                        selectTarget(undefined);
                        fail('');
                        if (f) setName(f.name.replace(/\.(?:litematic|bsmap)$/i, '').slice(0, 80));
                     }}
                  />
               </label>
            )}
            {isMap && (
               <div className="stack import-destination">
                  <label>
                     Proyecto de destino
                     <Select
                        label="Proyecto de destino"
                        value={target?.id ?? ''}
                        change={(id) => {
                           selectTarget(items.find((item) => item.id === id));
                           fail('');
                        }}
                     >
                        <option value="">Nuevo proyecto</option>
                        {items.map((item) => (
                           <option key={item.id} value={item.id}>
                              {item.name} · Java {item.version} · {item.id.slice(0, 8)}
                           </option>
                        ))}
                     </Select>
                  </label>
                  <p className="muted" role="status">
                     {target
                        ? 'Se reemplazarán las zonas y los puntos de «' +
                          target.name +
                          '». Los bloques se conservarán.'
                        : 'El mapa contiene zonas y puntos. El proyecto se creará sin bloques.'}
                  </p>
               </div>
            )}
            {(creating || kind === 'rename') && (
               <label>
                  Nombre del proyecto
                  <input
                     required
                     placeholder="Ej. Refugio de montaña"
                     maxLength={80}
                     value={name}
                     onChange={(e) => setName(e.target.value)}
                  />
               </label>
            )}
            {creating && (
               <div className="version-field">
                  <div className="row">
                     <label htmlFor={versionId}>Versión de Minecraft Java</label>
                     <VersionHelp />
                  </div>
                  <Select
                     label="Versión de Minecraft Java"
                     id={versionId}
                     required
                     value={version}
                     change={select}
                  >
                     {app.config.versions.map((v) => (
                        <option key={v.id} value={v.id}>
                           Java {v.id}
                        </option>
                     ))}
                  </Select>
               </div>
            )}
            {panel.kind === 'remove' && (
               <p>
                  Se eliminarán <strong>{panel.project.name}</strong> y su historial. Esta acción es
                  permanente.
               </p>
            )}
            {(creationDisabled || error) && (
               <div role="alert" className="error">
                  {creationDisabled ? manualProjectCreation.disabledMessage : error}
               </div>
            )}
            <div className="actions">
               <button type="button" className="btn" onClick={() => app.show(null)}>
                  Cancelar
               </button>
               <button
                  className={'btn ' + (kind === 'remove' ? 'danger' : 'primary')}
                  disabled={
                     busy ||
                     creationDisabled ||
                     (kind === 'import' && !file) ||
                     (creating && !version)
                  }
               >
                  {target ? 'Reemplazar mapa' : action}
               </button>
            </div>
         </form>
      </Dialog>
   );
}
