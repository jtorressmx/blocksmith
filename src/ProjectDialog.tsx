import { Info } from 'lucide-react';
import { useId, useRef, useState } from 'react';

import { manualProjectCreation } from '../shared/api.ts';
import { mapRequirement } from '../shared/map.ts';
import type { Project } from '../shared/types.ts';
import { type Edition, editionNames, versionLabel } from '../shared/versions.ts';
import { command, message, upload } from './client.ts';
import { Dialog, Select } from './Controls.tsx';
import { type Panel, projectLink, type Workspace } from './workspace.ts';

const labels = {
   create: ['Nuevo proyecto', 'Crear proyecto'],
   import: ['Importar archivo', 'Importar'],
   rename: ['Renombrar proyecto', 'Guardar'],
   remove: ['Eliminar proyecto', 'Eliminar'],
};

/** Explain where the release choices come from. No inputs.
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
            Blocksmith incluye los catálogos de Bedrock. Para añadir una versión Java, iníciala al
            menos una vez desde Minecraft Launcher.
         </span>
      </span>
   );
}

/** Handle project creation, file selection and confirmed changes.
 * @param props Dialog context.
 * @param props.app Active workspace.
 * @param props.items Library projects available as map destinations.
 * @param props.panel Operation and target.
 * @returns An edition-aware form that restricts native file imports to compatible releases.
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
   const { versions, templates } = app.config;
   const [edition, chooseEdition] = useState<Edition>(versions[0]?.edition ?? 'java');
   const [selection, select] = useState('');
   const [template, chooseTemplate] = useState('');
   const [file, setFile] = useState<File>();
   const [target, selectTarget] = useState<Project>();
   const isMap = file?.name.toLowerCase().endsWith('.bsmap');
   const fixed = file && !isMap;
   const active = fixed
      ? file.name.toLowerCase().endsWith('.mcstructure')
         ? 'bedrock'
         : 'java'
      : edition;
   const choices = versions.filter((v) => v.edition === active);
   const version = choices.find((v) => v.id === selection)?.id ?? choices[0]?.id ?? '';
   const plans = templates[version] ?? [];
   const [error, fail] = useState('');
   const [busy, save] = useState(false);
   const { kind } = panel;
   const [title, action] = labels[kind];
   const creating = kind === 'create' || (kind === 'import' && !!file && !target);
   const creationDisabled = kind === 'create' && !manualProjectCreation.enabled;

   /** Execute the available command with the selected release and refresh the library. No inputs.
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
               if (!file)
                  throw new Error('Selecciona un archivo .litematic, .mcstructure o .bsmap.');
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
                  created = await upload(name.trim(), version, file);
               }
               break;
            case 'create':
               created = await command({
                  action: 'create',
                  name: name.trim(),
                  version,
                  template: plans.includes(template) ? template : '',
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
                  Archivo .litematic, .mcstructure o .bsmap
                  <input
                     type="file"
                     accept=".litematic,.mcstructure,.bsmap"
                     disabled={busy}
                     required
                     onChange={(e) => {
                        const f = e.target.files?.[0];
                        setFile(f);
                        selectTarget(undefined);
                        fail('');
                        if (f)
                           setName(
                              f.name.replace(/\.(?:litematic|mcstructure|bsmap)$/i, '').slice(0, 80)
                           );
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
                              {item.name} · {versionLabel(item.version)} · {item.id.slice(0, 8)}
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
            {creating && !fixed && (
               <label>
                  Edición de Minecraft
                  <Select
                     label="Edición de Minecraft"
                     value={edition}
                     change={(value) => {
                        if (value === 'java' || value === 'bedrock') chooseEdition(value);
                        select('');
                        chooseTemplate('');
                        fail('');
                     }}
                  >
                     <option value="java">Java</option>
                     <option value="bedrock">Bedrock</option>
                  </Select>
               </label>
            )}
            {creating && (
               <div className="version-field">
                  <div className="row">
                     <label htmlFor={versionId}>Versión de Minecraft {editionNames[active]}</label>
                     <VersionHelp />
                  </div>
                  {choices.length ? (
                     <Select
                        label={'Versión de Minecraft ' + editionNames[active]}
                        id={versionId}
                        required
                        value={version}
                        change={(id) => {
                           select(id);
                           fail('');
                        }}
                     >
                        {choices.map((v) => (
                           <option key={v.id} value={v.id}>
                              {v.release}
                           </option>
                        ))}
                     </Select>
                  ) : (
                     <p className="muted" role="status">
                        {active === 'java'
                           ? 'Inicia Minecraft Java desde el Launcher y actualiza la librería en Ajustes.'
                           : 'No hay versiones de Bedrock disponibles.'}
                     </p>
                  )}
               </div>
            )}
            {kind === 'create' && plans.length > 0 && (
               <label>
                  Plantilla
                  <Select
                     label="Plantilla"
                     value={plans.includes(template) ? template : ''}
                     change={chooseTemplate}
                  >
                     <option value="">Proyecto vacío</option>
                     {plans.map((plan) => (
                        <option key={plan} value={plan}>
                           {plan}
                        </option>
                     ))}
                  </Select>
               </label>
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
