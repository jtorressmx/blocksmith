import { ChevronDown, Download, LoaderCircle, X } from 'lucide-react';
import { useContext, useId, useRef, useState } from 'react';

import { exportName } from '@shared/filename.ts';
import { worldFormat, worldTypes, type WorldType } from '@shared/overworld.ts';
import type { Project, ProjectMap, SupportReview, Zone } from '@shared/types.ts';
import { versionLabel } from '@shared/versions.ts';
import { blockLabel, BlockNames } from '@/blocks/blockNames.ts';
import { download, downloadMap, downloadWorld, message } from '@/api/client.ts';
import { biomeNames, number, worldLabels } from '@/app/workspace.ts';
import './export.css';

/** Choose a native world, structure or place file, prioritizing playable biome maps.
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
   const biome = project.world?.biomeMap;
   const [format, select] = useState<'structure' | 'world' | 'bsmap'>(
      biome ? 'world' : 'structure'
   );
   const [type, choose] = useState<WorldType>(project.world ? 'terrain' : 'flat');
   const compatible = worldFormat(project.version);
   const hasWorld = Boolean(compatible && (project.count || project.world));
   const isWorld = hasWorld && (format === 'world' || (!schematic && format === 'structure'));
   const isStructure = schematic && format === 'structure';
   const isMap = !isStructure && !isWorld;
   const [custom, rename] = useState<string>();
   const name =
      custom ?? (exportName(isStructure && zone ? zone.name : project.name) || 'Blocksmith');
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
         else if (isWorld) await downloadWorld(project, biome ? 'terrain' : type, base);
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
               <h2 id={id + '-title'}>{isStructure && zone ? 'Exportar zona' : 'Exportar'}</h2>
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
                  aria-pressed={isStructure}
                  onClick={() => {
                     select('structure');
                     fail('');
                  }}
               >
                  {project.edition === 'bedrock' ? '.mcstructure' : 'Litematica'}
               </button>
               <button
                  type="button"
                  disabled={busy || !hasWorld}
                  title={
                     compatible
                        ? undefined
                        : 'Esta versión de Minecraft no admite la exportación de mundos.'
                  }
                  aria-pressed={isWorld}
                  onClick={() => {
                     select('world');
                     fail('');
                  }}
               >
                  Mundo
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
            {isStructure && project.world && (
               <p className="muted">
                  El archivo incluye solo la construcción. El terreno y las excavaciones de la vista
                  previa quedan fuera.
               </p>
            )}
            {isMap && biome && (
               <p className="muted">
                  El archivo .bsmap guarda las zonas y los puntos. Elige Mundo para jugar en el mapa
                  completo.
               </p>
            )}
            {isWorld && (
               <div className="world-instructions">
                  <strong>
                     Minecraft {versionLabel(project.version)} · {biome ? 'Aventura' : 'Creativo'}
                  </strong>
                  {biome && project.world?.target ? (
                     <p className="muted">
                        {biomeNames[biome.biome]} · Aparición en{' '}
                        {[project.world.target[0], biome.spawnY, project.world.target[1]].join(
                           ', '
                        )}
                        . El mapa incluye el terreno y las construcciones. Una barrera invisible
                        separa el área jugable del vacío.
                     </p>
                  ) : (
                     <>
                        <label>
                           Tipo de mundo
                           <span className="select">
                              <select
                                 disabled={busy}
                                 value={type}
                                 onChange={(e) => {
                                    choose(
                                       e.target.value === 'terrain'
                                          ? 'terrain'
                                          : e.target.value === 'void'
                                            ? 'void'
                                            : 'flat'
                                    );
                                    fail('');
                                 }}
                              >
                                 {worldTypes
                                    .filter((option) =>
                                       option === 'terrain' ? project.world : project.count > 0
                                    )
                                    .map((option) => (
                                       <option key={option} value={option}>
                                          {worldLabels[option]}
                                       </option>
                                    ))}
                              </select>
                              <ChevronDown size={16} aria-hidden="true" />
                           </span>
                        </label>
                        <p className="muted">
                           {type === 'terrain'
                              ? 'Incluye la zona seleccionada, las excavaciones y la construcción. No copia datos de jugadores ni inventarios.'
                              : type === 'void'
                                ? 'Solo la construcción y sus entidades, sin suelo. Aparecerás sobre la construcción.'
                                : 'El suelo tiene cuatro capas y gana profundidad si hay niveles subterráneos.'}
                        </p>
                     </>
                  )}
                  <p>
                     {project.edition === 'bedrock'
                        ? 'Abre el archivo .mcworld con Minecraft para importarlo.'
                        : 'Extrae la carpeta del .zip en .minecraft/saves.'}
                  </p>
               </div>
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
                     : isStructure && project.world
                       ? 'Aceptar y descargar'
                       : isWorld
                         ? 'Descargar mundo'
                         : 'Descargar'}
               </button>
            </form>
         </div>
      </>
   );
}
