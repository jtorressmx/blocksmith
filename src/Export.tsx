import { Download, LoaderCircle, X } from 'lucide-react';
import { useContext, useId, useRef, useState } from 'react';

import type { Project, ProjectMap, SupportReview, Zone } from '../shared/types.ts';
import { blockLabel, BlockNames } from './blockNames.ts';
import { download, downloadMap, exportName, message } from './client.ts';
import { number } from './workspace.ts';
import './export.css';

/** Choose the native structure or map and a filename before export.
 * @param props Export context.
 * @param props.project Library entry to download without renaming the project.
 * @param props.disabled Whether the viewer is missing a usable snapshot.
 * @param props.map Full navigation map, including places outside the active zone.
 * @param props.schematic Whether the current view has blocks to export.
 * @param props.support Nonblocking placement issues in the displayed revision.
 * @param props.zone Active zone, if the user has isolated a part of the build.
 * @returns An export trigger and its dismissible, nonmodal popover.
 */
export function Export({
   project,
   disabled,
   map,
   schematic,
   support,
   zone,
}: {
   project: Project;
   disabled: boolean;
   map: ProjectMap;
   schematic: boolean;
   support?: SupportReview;
   zone?: Zone;
}) {
   const id = useId();
   const titles = useContext(BlockNames);
   const panel = useRef<HTMLDivElement>(null);
   const field = useRef<HTMLInputElement>(null);
   const [format, select] = useState('structure');
   const isMap = !schematic || format === 'bsmap';
   const [custom, rename] = useState<string>();
   const name =
      custom ?? (exportName(isMap ? project.name : (zone?.name ?? project.name)) || 'Blocksmith');
   const [busy, setBusy] = useState(false);
   const [error, fail] = useState('');
   const base = exportName(name);

   /** Start one full or partial download and retain the form on failure. No inputs.
    * @returns Completion after requesting the download or reporting an error.
    */
   async function submit() {
      if (busy || disabled || !base) return;
      setBusy(true);
      fail('');
      try {
         if (isMap) downloadMap(map, base);
         else await download(project, base, zone?.id);
         panel.current?.hidePopover();
      } catch (e) {
         fail(message(e));
      } finally {
         setBusy(false);
      }
   }

   return (
      <>
         <button
            type="button"
            className="btn primary export-trigger"
            popoverTarget={id}
            aria-haspopup="dialog"
            aria-label="Exportar"
            title="Exportar"
            disabled={disabled}
         >
            <Download size={18} />
            <span className="wide">Exportar</span>
         </button>
         <div
            id={id}
            ref={panel}
            className="export-panel"
            role="dialog"
            aria-labelledby={id + '-title'}
            popover="auto"
            onToggle={(e) => {
               if (e.newState === 'open') {
                  field.current?.focus();
                  field.current?.select();
               }
            }}
         >
            <div className="row">
               <h2 id={id + '-title'}>{!isMap && zone ? 'Exportar zona' : 'Exportar'}</h2>
               <button
                  type="button"
                  className="icon"
                  aria-label="Cerrar exportación"
                  popoverTarget={id}
                  popoverTargetAction="hide"
               >
                  <X size={18} />
               </button>
            </div>
            <div className="export-formats row" role="group" aria-label="Formato de exportación">
               <button
                  type="button"
                  disabled={!schematic || busy}
                  aria-pressed={!isMap}
                  onClick={() => {
                     select('structure');
                     fail('');
                  }}
               >
                  {project.edition === 'bedrock' ? '.mcstructure' : 'Litematica'}
               </button>
               <button
                  type="button"
                  disabled={busy}
                  aria-pressed={isMap}
                  onClick={() => {
                     select('bsmap');
                     fail('');
                  }}
               >
                  .bsmap
               </button>
            </div>
            {!isMap && project.world && (
               <p className="muted">
                  La litemática incluye solo la construcción. El terreno y las excavaciones de la
                  vista previa quedan fuera.
               </p>
            )}
            {!isMap && support && support.count > 0 && (
               <details className="export-checks">
                  <summary>
                     {support.count === 1
                        ? 'Revisar 1 bloque'
                        : 'Revisar ' + number(support.count) + ' bloques'}
                  </summary>
                  <p>Estos bloques podrían romperse al colocarlos.</p>
                  <ul>
                     {support.examples.map(({ id, position, issue }) => (
                        <li key={position.join(',')}>
                           <strong>
                              <bdi>{blockLabel(titles, id)}</bdi> · {position.join(', ')}
                           </strong>
                           <p className="muted">{issue}</p>
                        </li>
                     ))}
                  </ul>
                  {support.count > support.examples.length && (
                     <p className="muted">
                        Se muestran los primeros {support.examples.length} casos.
                     </p>
                  )}
               </details>
            )}
            <form
               className="stack"
               aria-busy={busy}
               onSubmit={(e) => {
                  e.preventDefault();
                  void submit();
               }}
            >
               <label>
                  Nombre del archivo
                  <input
                     ref={field}
                     required
                     maxLength={80}
                     value={name}
                     readOnly={busy}
                     aria-invalid={!base}
                     aria-describedby={!base ? id + '-filename' : undefined}
                     onChange={(e) => {
                        rename(e.target.value);
                        fail('');
                     }}
                  />
               </label>
               {!base && (
                  <small id={id + '-filename'} className="error">
                     Escribe un nombre válido.
                  </small>
               )}
               {error && (
                  <p role="alert" className="error">
                     {error}
                  </p>
               )}
               <button className="primary" disabled={busy || disabled || !base}>
                  {busy ? <LoaderCircle className="spin" size={18} /> : <Download size={18} />}
                  {busy
                     ? 'Preparando…'
                     : !isMap && project.world
                       ? 'Aceptar y descargar'
                       : 'Descargar'}
               </button>
            </form>
         </div>
      </>
   );
}
