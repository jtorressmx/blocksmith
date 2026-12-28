import { Download, LoaderCircle, X } from 'lucide-react';
import { useContext, useId, useRef, useState } from 'react';

import { mapHeader } from '../shared/map.ts';
import type { Project, ProjectMap, SupportReview, Zone } from '../shared/types.ts';
import { blockLabel, BlockNames } from './blockNames.ts';
import { download, downloadMap, exportName, message } from './client.ts';
import { number } from './workspace.ts';
import './export.css';

/** Review the target release and filename before exporting a schematic or navigation map.
 * @param props Export context.
 * @param props.project Library entry to download without renaming the project.
 * @param props.disabled Whether the viewer is missing a usable snapshot.
 * @param props.map Full navigation map, including places outside the active zone.
 * @param props.schematic Whether the current view has blocks to export.
 * @param props.support Nonblocking placement issues in the displayed revision.
 * @param props.seaLevel Y origin of a world-aware schematic, absent for local coordinates.
 * @param props.zone Active zone, if the user has isolated a part of the build.
 * @returns An export trigger and its dismissible, nonmodal popover.
 */
export function Export({
   project,
   disabled,
   map,
   schematic,
   support,
   seaLevel,
   zone,
}: {
   project: Project;
   disabled: boolean;
   map: ProjectMap;
   schematic: boolean;
   support?: SupportReview;
   seaLevel?: number;
   zone?: Zone;
}) {
   const id = useId();
   const titles = useContext(BlockNames);
   const panel = useRef<HTMLDivElement>(null);
   const field = useRef<HTMLInputElement>(null);
   const [format, select] = useState('litematic');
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
               <h2 id={id + '-title'}>
                  {isMap ? 'Exportar mapa' : zone ? 'Exportar zona' : 'Exportar construcción'}
               </h2>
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
                     select('litematic');
                     fail('');
                  }}
               >
                  Litematica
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
                  Mapa .bsmap
               </button>
            </div>
            <div key={isMap ? 'map' : 'blocks'} className="export-description">
               {isMap ? (
                  <>
                     <p>
                        Mapa completo ·{' '}
                        {map.zones.length === 1 ? '1 zona' : number(map.zones.length) + ' zonas'} ·{' '}
                        {map.points.length === 1
                           ? '1 punto'
                           : number(map.points.length) + ' puntos'}
                     </p>
                     <p className="muted">
                        Sin bloques ni progreso. Requiere Blocksmith {mapHeader(map).minAppVersion}{' '}
                        o posterior.
                     </p>
                  </>
               ) : (
                  <>
                     <p className="muted">Litematica · Minecraft Java {project.version}</p>
                     {seaLevel !== undefined && (
                        <p className="export-origin">
                           Coloca el origen en Y {seaLevel} para conservar las alturas del proyecto.
                        </p>
                     )}
                     {zone && (
                        <p>Solo se incluirá la zona «{zone.name}» en sus coordenadas originales.</p>
                     )}
                     {support && support.count > 0 && (
                        <details className="export-checks">
                           <summary>
                              {support.count === 1
                                 ? 'Revisar 1 bloque'
                                 : 'Revisar ' + number(support.count) + ' bloques'}
                           </summary>
                           <p>
                              Estos bloques podrían romperse al colocarlos. Puedes descargar el
                              plano sin cambios.
                           </p>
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
                  </>
               )}
            </div>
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
                     aria-describedby={id + '-filename'}
                     onChange={(e) => {
                        rename(e.target.value);
                        fail('');
                     }}
                  />
               </label>
               <small id={id + '-filename'} className={base ? 'muted' : 'error'}>
                  {base
                     ? base + (isMap ? '.bsmap' : '.litematic')
                     : 'Escribe un nombre para el archivo.'}
               </small>
               {error && (
                  <p role="alert" className="error">
                     {error}
                  </p>
               )}
               <button className="primary" disabled={busy || disabled || !base}>
                  {busy ? <LoaderCircle className="spin" size={18} /> : <Download size={18} />}
                  {busy ? 'Preparando…' : 'Descargar'}
               </button>
            </form>
         </div>
      </>
   );
}
