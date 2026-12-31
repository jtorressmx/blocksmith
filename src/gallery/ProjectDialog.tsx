import { FileUp, FolderOpen, Info, Mountain, ScanEye, Sprout } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

import { manualProjectCreation } from '@shared/api.ts';
import { mapRequirement } from '@shared/map.ts';
import { defaultRadius, validSeed, worldFormat, type WorldInfo } from '@shared/overworld.ts';
import type { Project } from '@shared/types.ts';
import { type Edition, editionNames, versionLabel } from '@shared/versions.ts';
import { openWorld, closeWorld, command, message, savedWorlds, upload } from '@/api/client.ts';
import { Dialog, EditionTabs, HelpTip, Select } from '@/components/Controls.tsx';
import { BiomeArea, BiomeFields, useBiomeArea } from './BiomeArea.tsx';
import { useWorldArea } from './useWorldArea.ts';
import { Radius, WorldArea } from './WorldArea.tsx';
import { type Panel, projectLink, type Workspace } from '@/app/workspace.ts';

const labels = {
   create: ['Nueva construcción', 'Crear construcción'],
   import: ['Importar archivo', 'Importar'],
   rename: ['Renombrar construcción', 'Guardar'],
   remove: ['Eliminar construcción', 'Eliminar'],
};

/** Handle project and biome creation, file selection and confirmed changes.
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
   const panelId = useId();
   const [name, setName] = useState('project' in panel ? panel.project.name : '');
   const worldsOnly =
      panel.kind === 'create' && !app.config.space && !manualProjectCreation.enabled;
   const { templates } = app.config;
   const versions = worldsOnly
      ? app.config.versions.filter((v) => app.config.terrain[v.id] || worldFormat(v.id))
      : app.config.versions;
   const initial =
      worldsOnly && panel.saved ? versions.find((v) => app.config.terrain[v.id]) : undefined;
   const [edition, chooseEdition] = useState<Edition>(
      initial?.edition ?? versions[0]?.edition ?? 'java'
   );
   const [selection, select] = useState(initial?.id ?? '');
   const [template, chooseTemplate] = useState('');
   const [source, setSource] = useState(panel.kind === 'create' && panel.saved ? 'saved' : '');
   const [saves, setSaves] = useState<WorldInfo[]>();
   const [radius, setRadius] = useState(defaultRadius);
   const [opening, setOpening] = useState(false);
   const archive = useRef<HTMLInputElement>(null);
   const handles = useRef(new Set<string>());
   const [worldName, setWorldName] = useState('');
   const [seed, setSeed] = useState('');
   const [x, setX] = useState('0');
   const [z, setZ] = useState('0');
   const pending = useRef<AbortController | undefined>(undefined);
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
   const terrain = kind === 'create' ? app.config.terrain[version] : undefined;
   const canDesign = kind === 'create' && !!worldFormat(version);
   const landscape =
      worldsOnly && !terrain && canDesign
         ? 'biome'
         : source ||
           (worldsOnly ? (terrain?.sources.includes('seed') ? 'world' : 'saved') : 'flat');
   const designing = canDesign && landscape === 'biome';
   const biome = useBiomeArea(designing ? version : undefined);
   const overworld = terrain && landscape !== 'flat' && !designing;
   const saved = overworld && landscape === 'saved';
   const invalidSeed = overworld && !saved && !!seed.trim() && !validSeed(seed.trim());
   const selected = saved ? saves?.find((info) => info.save === worldName) : undefined;
   const limit = Math.min(terrain?.maxTarget ?? 0, 32768 - radius * 16);
   const validPosition = [x, z].every(
      (value) => value !== '' && Number.isInteger(Number(value)) && Math.abs(Number(value)) <= limit
   );
   const areaTarget =
      selected && !selected.issue && validPosition
         ? { save: worldName, version, x: Number(x), z: Number(z), radius }
         : undefined;
   const result = useWorldArea(areaTarget);
   const missingWorld =
      saved &&
      (result.pending ||
         !result.ready ||
         !result.chunks.length ||
         (result.generate > 0 && !result.map?.canGenerate));
   const [preparing, setPreparing] = useState(false);
   const locked = busy || opening || preparing;
   /** Generate only the selected missing columns before entering the editor. No inputs.
    * @returns Completion after the updated preview or a recoverable error.
    */
   async function prepare() {
      if (locked || missingWorld || !result.generate || result.pending) return;
      const controller = new AbortController();
      pending.current = controller;
      fail('');
      setPreparing(true);
      try {
         await result.prepare(result.chunks, controller.signal);
      } catch (error) {
         if (!controller.signal.aborted) fail(message(error));
      } finally {
         setPreparing(false);
      }
   }
   useEffect(() => {
      const opened = handles.current;
      return () => {
         pending.current?.abort();
         for (const save of opened) void closeWorld(save).catch(() => undefined);
         opened.clear();
      };
   }, []);
   /** Set the next map target in absolute block coordinates.
    * @param east X position.
    * @param south Z position.
    * @returns Nothing.
    */
   function move(east: number, south: number) {
      setX(String(east));
      setZ(String(south));
      fail('');
   }
   /** Start at the original spawn and propose a project name.
    * @param info Save metadata, or undefined to clear the selection.
    * @returns Nothing.
    */
   function chooseWorld(info?: WorldInfo) {
      setWorldName(info?.save ?? '');
      if (info) {
         if (!name || name === selected?.name.slice(0, 80)) setName(info.name.slice(0, 80));
         move(...info.spawn);
      }
      fail('');
   }
   /** Open a desktop folder or local archive and switch to its matching edition.
    * @param file Chosen archive. Omit for the native directory picker.
    * @returns Completion when source metadata is ready.
    */
   async function pickWorld(file?: File) {
      if (locked) return;
      const controller = new AbortController();
      pending.current = controller;
      setOpening(true);
      fail('');
      try {
         const info = await openWorld(controller.signal, file);
         if (!info) return;
         if (controller.signal.aborted) {
            await closeWorld(info.save);
            return;
         }
         handles.current.add(info.save);
         const support = versions.find(
            (v) => v.edition === info.edition && app.config.terrain[v.id]
         );
         if (!support)
            throw new Error(
               'Configura Minecraft ' +
                  editionNames[info.edition] +
                  ' en Ajustes → Librería para abrir este mundo.'
            );
         chooseEdition(info.edition);
         select(support.id);
         setSaves((prev) => [
            info,
            ...(prev ?? []).filter((s) => s.edition === info.edition && s.save !== info.save),
         ]);
         chooseWorld(info);
      } catch (error) {
         if (!controller.signal.aborted) fail(message(error));
      } finally {
         setOpening(false);
      }
   }
   /** Clear the previous save when switching editions, versions or sources.
    * @param value Selected terrain source, empty to use the edition default.
    * @returns Nothing.
    */
   function selectTerrain(value: string) {
      fail('');
      setSource(value);
      setWorldName('');
      setSaves(undefined);
   }
   useEffect(() => {
      if (!saved) return;
      const controller = new AbortController();
      void savedWorlds(version, controller.signal).then(
         (labels) => {
            if (!controller.signal.aborted)
               setSaves((prev) => [
                  ...(prev ?? []).filter(
                     (s) => s.imported && !labels.some((l) => l.save === s.save)
                  ),
                  ...labels.sort((a, b) => b.modified - a.modified),
               ]);
         },
         (error: unknown) => {
            if (controller.signal.aborted) return;
            setSaves([]);
            fail(message(error));
         }
      );
      return () => controller.abort();
   }, [saved, version]);
   /** Cancel outstanding generation before closing. No inputs.
    * @returns Nothing.
    */
   function close() {
      pending.current?.abort();
      app.show(null);
   }
   const creating = kind === 'create' || (kind === 'import' && !!file && !target);
   const creationDisabled = designing ? !biome.preview : worldsOnly && !overworld;

   /** Create the previewed map or apply the selected library operation. No inputs.
    * @returns Completion after the dialog closes or validation fails.
    */
   async function submit() {
      if (
         creationDisabled ||
         locked ||
         invalidSeed ||
         missingWorld ||
         (overworld && !validPosition)
      )
         return;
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
               pending.current = new AbortController();
               created = await command(
                  designing
                     ? { action: 'create-biome', version, name: name.trim(), design: biome.design }
                     : {
                          action: 'create',
                          name: name.trim(),
                          version,
                          template: !overworld && plans.includes(template) ? template : '',
                          world: overworld
                             ? {
                                  ...(saved
                                     ? {
                                          save: worldName,
                                          chunks: result.chunks,
                                          savedOnly: result.generate === 0 && result.prepared === 0,
                                       }
                                     : { seed: seed.trim() || undefined }),
                                  radius,
                                  x: Number(x),
                                  z: Number(z),
                               }
                             : undefined,
                       },
                  pending.current.signal
               );
               if (pending.current.signal.aborted) return;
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
      <Dialog
         title={
            designing
               ? 'Nuevo mapa de bioma'
               : saved
                 ? 'Abrir mundo'
                 : worldsOnly
                   ? 'Nuevo mundo'
                   : title
         }
         close={close}
      >
         <form
            className={
               worldsOnly
                  ? 'stack world-form' + (selected || designing ? ' with-area' : '')
                  : 'stack'
            }
            onSubmit={(e) => {
               e.preventDefault();
               void submit();
            }}
         >
            {worldsOnly && (
               <div inert={locked}>
                  <EditionTabs
                     panelId={panelId}
                     edition={edition}
                     selectEdition={(choice) => {
                        if (choice === edition) return;
                        chooseEdition(choice);
                        selectTerrain(designing ? 'biome' : saved ? 'saved' : '');
                        select('');
                     }}
                  />
               </div>
            )}
            <div
               className="stack"
               inert={locked}
               id={worldsOnly ? panelId : undefined}
               role={worldsOnly ? 'tabpanel' : undefined}
               aria-labelledby={worldsOnly ? panelId + '-' + edition : undefined}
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
                                 f.name
                                    .replace(/\.(?:litematic|mcstructure|bsmap)$/i, '')
                                    .slice(0, 80)
                              );
                        }}
                     />
                  </label>
               )}
               {isMap && (
                  <div className="stack import-destination">
                     <label>
                        Construcción de destino
                        <Select
                           label="Construcción de destino"
                           value={target?.id ?? ''}
                           change={(id) => {
                              selectTarget(items.find((item) => item.id === id));
                              fail('');
                           }}
                        >
                           <option value="">Nueva construcción</option>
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
                           : 'El mapa contiene zonas y puntos. La construcción se creará sin bloques.'}
                     </p>
                  </div>
               )}
               {(creating || kind === 'rename') && (
                  <label>
                     {worldsOnly && !saved ? 'Nombre del mundo' : 'Nombre de la construcción'}
                     <input
                        required
                        placeholder="Ej. Refugio de montaña"
                        maxLength={80}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                     />
                  </label>
               )}
               {creating && !fixed && !worldsOnly && !app.config.space && (
                  <label>
                     Edición de Minecraft
                     <Select
                        label="Edición de Minecraft"
                        value={edition}
                        change={(value) => {
                           if (value === 'java' || value === 'bedrock') chooseEdition(value);
                           selectTerrain('');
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
               {creating && app.config.space ? (
                  <p className="muted">
                     {choices.length
                        ? 'Minecraft ' + editionNames[active] + ' ' + choices[0].release
                        : 'El archivo pertenece a otra edición de Minecraft.'}
                  </p>
               ) : worldsOnly && choices.length === 1 ? (
                  <p className="muted">
                     {saved ? 'Destino · ' : ''}Minecraft {editionNames[active]}{' '}
                     {choices[0].release} · Overworld
                  </p>
               ) : (
                  creating && (
                     <div className="version-field">
                        <div className="row">
                           <label htmlFor={versionId}>
                              Versión de Minecraft {editionNames[active]}
                           </label>
                           <HelpTip label="Cómo usar otra versión" icon={<Info size={16} />}>
                              Blocksmith incluye los catálogos de Bedrock. Para añadir una versión
                              Java, iníciala al menos una vez desde Minecraft Launcher.
                           </HelpTip>
                        </div>
                        {choices.length ? (
                           <Select
                              label={'Versión de Minecraft ' + editionNames[active]}
                              id={versionId}
                              required
                              value={version}
                              change={(id) => {
                                 select(id);
                                 selectTerrain(designing && worldFormat(id) ? 'biome' : '');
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
                  )
               )}
               {worldsOnly && (terrain || canDesign) && (
                  <div
                     className="world-sources terrain-choice"
                     role="group"
                     aria-label="Origen del terreno"
                  >
                     <button
                        type="button"
                        className="btn"
                        aria-pressed={landscape === 'world'}
                        disabled={!terrain?.sources.includes('seed')}
                        onClick={() => {
                           if (landscape !== 'world') selectTerrain('world');
                        }}
                     >
                        <Sprout size={18} />
                        Semilla
                     </button>
                     <button
                        type="button"
                        className="btn"
                        aria-pressed={!!saved}
                        disabled={!terrain}
                        onClick={() => {
                           if (!saved) selectTerrain('saved');
                        }}
                     >
                        <FolderOpen size={18} />
                        Partida
                     </button>
                     <button
                        type="button"
                        className="btn"
                        aria-pressed={designing}
                        disabled={!canDesign}
                        onClick={() => selectTerrain('biome')}
                     >
                        <Mountain size={18} />
                        Bioma
                     </button>
                  </div>
               )}
               {(terrain || canDesign) && !worldsOnly && (
                  <label>
                     Terreno
                     <Select label="Terreno" value={landscape} change={selectTerrain}>
                        <option value="flat">Plano</option>
                        {terrain?.sources.includes('seed') && (
                           <option value="world">Overworld por semilla</option>
                        )}
                        {terrain && <option value="saved">Overworld de un mundo guardado</option>}
                        {canDesign && <option value="biome">Mapa de bioma</option>}
                     </Select>
                  </label>
               )}
               {designing && <BiomeFields area={biome} />}
               {!saved &&
                  !designing &&
                  terrain?.bedrockServer &&
                  !terrain.sources.includes('seed') && (
                     <p className="muted">
                        Para generar por semilla necesitas Bedrock Dedicated Server{' '}
                        {terrain.bedrockServer}. Instálalo en Ajustes → Librería → Minecraft Bedrock
                        o copia una zona de un mundo guardado.
                     </p>
                  )}
               {terrain && overworld && (
                  <div className="stack">
                     {saved ? (
                        <>
                           {saves?.length ? (
                              <label>
                                 Mundo guardado
                                 <Select
                                    label="Mundo guardado"
                                    value={worldName}
                                    required
                                    change={(value) =>
                                       chooseWorld(saves.find((s) => s.save === value))
                                    }
                                 >
                                    <option value="">Elige un mundo</option>
                                    {saves.map((info) => (
                                       <option key={info.save} value={info.save}>
                                          {info.name}
                                          {info.release ? ' · ' + info.release : ''}
                                          {info.imported
                                             ? ' · Importado'
                                             : info.name !== info.save
                                               ? ' · ' + info.save
                                               : ''}
                                       </option>
                                    ))}
                                 </Select>
                              </label>
                           ) : (
                              <p className="muted" role="status">
                                 {saves
                                    ? 'No se encontraron partidas locales de ' +
                                      editionNames[active] +
                                      '.'
                                    : 'Buscando mundos…'}
                              </p>
                           )}
                           <div className="world-sources area-files">
                              {app.config.desktop && (
                                 <button
                                    type="button"
                                    className="btn"
                                    onClick={() => void pickWorld()}
                                 >
                                    <FolderOpen size={16} />
                                    Abrir carpeta
                                 </button>
                              )}
                              <input
                                 type="file"
                                 hidden
                                 accept=".zip,.mcworld"
                                 ref={archive}
                                 onChange={(event) => {
                                    const file = event.target.files?.[0];
                                    event.target.value = '';
                                    if (file) void pickWorld(file);
                                 }}
                              />
                              <button
                                 type="button"
                                 className="btn"
                                 onClick={() => archive.current?.click()}
                              >
                                 <FileUp size={16} />
                                 ZIP o MCWORLD
                              </button>
                           </div>
                        </>
                     ) : (
                        <label>
                           Semilla
                           <input
                              value={seed}
                              onChange={(event) => setSeed(event.target.value)}
                              placeholder="Aleatoria si se deja en blanco"
                              aria-invalid={invalidSeed}
                              maxLength={21}
                              autoComplete="off"
                           />
                           {invalidSeed && (
                              <span className="error" role="alert">
                                 Usa un entero entre −9223372036854775808 y 9223372036854775807.
                              </span>
                           )}
                        </label>
                     )}
                     {!saved && (
                        <p className="muted">
                           La semilla reproduce el terreno original sin los cambios de los
                           jugadores.
                        </p>
                     )}
                     {(!saved || selected) && (
                        <>
                           <Radius value={radius} change={setRadius} />
                           <div className="row">
                              <label className="grow">
                                 Coordenada X
                                 <input
                                    type="number"
                                    required
                                    min={-limit}
                                    max={limit}
                                    value={x}
                                    onChange={(event) => setX(event.target.value)}
                                 />
                              </label>
                              <label className="grow">
                                 Coordenada Z
                                 <input
                                    type="number"
                                    required
                                    min={-limit}
                                    max={limit}
                                    value={z}
                                    onChange={(event) => setZ(event.target.value)}
                                 />
                              </label>
                           </div>
                        </>
                     )}
                  </div>
               )}
               {kind === 'create' &&
                  !worldsOnly &&
                  !overworld &&
                  !designing &&
                  plans.length > 0 && (
                     <label>
                        Plantilla
                        <Select
                           label="Plantilla"
                           value={plans.includes(template) ? template : ''}
                           change={chooseTemplate}
                        >
                           <option value="">Construcción vacía</option>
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
                     Se eliminarán <strong>{panel.project.name}</strong> y su historial. Esta acción
                     es permanente.
                  </p>
               )}
            </div>
            {selected && (
               <div inert={locked} className="area-side">
                  <WorldArea info={selected} target={areaTarget} result={result} move={move} />
               </div>
            )}
            {designing && <BiomeArea area={biome} />}
            {opening && <p role="status">Analizando la partida…</p>}
            {error && (
               <div role="alert" className="error">
                  {error}
               </div>
            )}
            {busy && overworld && (
               <p role="status">
                  {saved
                     ? result.generate
                        ? 'Completando ' +
                          result.generate +
                          (result.generate === 1 ? ' chunk.' : ' chunks.') +
                          ' Puede tardar unos minutos.'
                        : 'Cargando terreno…'
                     : 'Generando ' +
                       (radius * 2) ** 2 +
                       ' chunks en Minecraft ' +
                       editionNames[active] +
                       '. Puede tardar unos minutos.'}
               </p>
            )}
            <div className="actions">
               {selected && result.generate > 0 && result.map?.canGenerate && (
                  <button
                     className="btn prepare-area"
                     type="button"
                     disabled={locked || result.pending}
                     onClick={() => void prepare()}
                  >
                     <ScanEye size={17} />
                     {preparing ? 'Generando vista previa…' : 'Generar vista previa'}
                  </button>
               )}

               <button type="button" className="btn" onClick={close}>
                  Cancelar
               </button>
               <button
                  className={'btn ' + (kind === 'remove' ? 'danger' : 'primary')}
                  disabled={
                     locked ||
                     (overworld && !validPosition) ||
                     creationDisabled ||
                     invalidSeed ||
                     missingWorld ||
                     (kind === 'import' && !file) ||
                     (creating && !version)
                  }
               >
                  {designing
                     ? busy
                        ? 'Creando…'
                        : 'Crear mapa'
                     : saved
                       ? busy
                          ? 'Cargando…'
                          : !result.ready || !result.chunks.length
                            ? 'Cargar zona'
                            : result.chunks.length === 1
                              ? 'Cargar 1 chunk'
                              : 'Cargar ' + result.chunks.length + ' chunks'
                       : overworld
                         ? busy
                            ? 'Generando…'
                            : 'Generar terreno'
                         : target
                           ? 'Reemplazar mapa'
                           : action}
               </button>
            </div>
         </form>
      </Dialog>
   );
}
