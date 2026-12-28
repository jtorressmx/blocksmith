import { Info } from 'lucide-react';
import { useId, useRef, useState } from 'react';

import { overworld } from '../shared/layers.ts';
import { command, message, upload } from './client.ts';
import { Dialog, Select } from './Controls.tsx';
import { type Panel, projectLink, type Workspace } from './workspace.ts';

const labels = {
   create: ['Nuevo proyecto', 'Crear proyecto'],
   import: ['Importar .litematic', 'Importar'],
   rename: ['Renombrar proyecto', 'Guardar'],
   remove: ['Eliminar proyecto', 'Eliminar'],
   undo: ['Deshacer cambios', 'Deshacer'],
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
 * @param props.panel Operation and target.
 * @returns An action-specific form with the layer range of the chosen Java release for new builds.
 */
export function ProjectDialog({ app, panel }: { app: Workspace; panel: Panel }) {
   const versionId = useId();
   const [name, setName] = useState('project' in panel ? panel.project.name : '');
   const [version, select] = useState(app.config.versions[0]?.id ?? '');
   const [template, choose] = useState('');
   const [file, setFile] = useState<File>();
   const [error, fail] = useState('');
   const [busy, save] = useState(false);
   const { kind } = panel;
   const [title, action] = labels[kind];
   const creating = kind === 'create' || kind === 'import';
   const client = app.config.versions.find(({ id }) => id === version);
   const layers = client && overworld(client.dataVersion);
   /** Execute the selected command and refresh the library. No inputs.
    * @returns Completion after the dialog closes or validation fails.
    */
   async function submit() {
      fail('');
      save(true);
      try {
         let created;
         switch (panel.kind) {
            case 'import':
               if (!file) throw new Error('Selecciona un archivo .litematic.');
               created = await upload(name.trim(), version, file);
               break;
            case 'create':
               created = await command({ action: 'create', name: name.trim(), version, template });
               break;
            case 'rename':
               await command({ action: 'rename', id: panel.project.id, name: name.trim() });
               break;
            case 'remove':
               await command({ action: 'remove', id: panel.project.id });
               break;
            case 'undo':
               await command({
                  action: 'undo',
                  id: panel.project.id,
                  revision: panel.project.revision,
               });
               break;
         }
         await app.refresh();
         app.show(null);
         if (created) location.hash = projectLink(created.id);
      } catch (e) {
         fail(message(e));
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
               <>
                  <label>
                     Archivo de Litematica
                     <input
                        type="file"
                        accept=".litematic"
                        required
                        onChange={(e) => {
                           const f = e.target.files?.[0];
                           setFile(f);
                           if (f) setName(f.name.replace(/\.litematic$/i, '').slice(0, 80));
                        }}
                     />
                  </label>
                  <p className="muted">
                     Hasta 16 MB. Elige la versión exacta. Se conservan la especie, la posición y la
                     orientación de hasta 128 vacas, cerdos, ovejas, gallinas, gatos o aldeanos. Se
                     omiten los demás atributos de las entidades. El archivo no debe incluir datos
                     adicionales de bloques ni actualizaciones pendientes.
                  </p>
               </>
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
                     change={(next) => {
                        select(next);
                        choose('');
                     }}
                  >
                     {app.config.versions.map((v) => (
                        <option key={v.id} value={v.id}>
                           Java {v.id}
                        </option>
                     ))}
                  </Select>
               </div>
            )}
            {kind === 'create' && (
               <>
                  <label>
                     Plantilla
                     <Select label="Plantilla" value={template} change={choose}>
                        <option value="">Proyecto vacío</option>
                        {app.config.templates[version]?.map((t) => (
                           <option key={t}>{t}</option>
                        ))}
                     </Select>
                  </label>
                  {layers && (
                     <p className="muted">
                        Nivel del mar en Y {layers.seaLevel}. Puedes construir desde Y {layers.minY}{' '}
                        hasta Y {layers.maxY}.
                     </p>
                  )}
                  {!template && (
                     <p className="muted">
                        Puedes pedirle a tu IA que construya en este proyecto. Conéctala en Ajustes.
                     </p>
                  )}
               </>
            )}
            {panel.kind === 'remove' && (
               <p>
                  Se eliminarán <strong>{panel.project.name}</strong> y su historial. Esta acción es
                  permanente.
               </p>
            )}
            {panel.kind === 'undo' && (
               <p>
                  Se descartará la última edición de <strong>{panel.project.name}</strong>.
               </p>
            )}
            {error && (
               <div role="alert" className="error">
                  {error}
               </div>
            )}
            <div className="actions">
               <button type="button" className="btn" onClick={() => app.show(null)}>
                  Cancelar
               </button>
               <button
                  className={'btn ' + (kind === 'remove' ? 'danger' : 'primary')}
                  disabled={busy || (creating && !version)}
               >
                  {action}
               </button>
            </div>
         </form>
      </Dialog>
   );
}
