import { Copy, Download, Footprints } from 'lucide-react';
import { useEffect, useState } from 'react';

import {
   blockCommands,
   type BlockSpec,
   blockSpec,
   defaultBlock,
   type ModTarget,
} from '@shared/block-mod.ts';
import type { Appearance, WorkshopModel } from '@shared/model-family.ts';
import { downloadBlockMod, message, modTargets } from '@/api/client.ts';
import type { Workspace } from '@/app/workspace.ts';
import { Select } from '@/components/Controls.tsx';
import type { WorkshopAudio } from '@/scene/workshop/workshopAudio.ts';
import { SoundMix } from './ModelSounds.tsx';
import './block-mod.css';

const materials = {
   moss: 'Musgo',
   grass: 'Pasto',
   stone: 'Piedra',
   wood: 'Madera',
} satisfies Record<BlockSpec['sound'], string>;

/** Keep export choices and pending work attached to the open revision across inspector tabs.
 * @param name Gallery name used to suggest initial settings.
 * @returns Editable registration, target selection, submission status and their setters.
 */
export function useBlockExport(name: string) {
   const [requested, choose] = useState('');
   const [spec, set] = useState(() => defaultBlock(name));
   const [busy, exporting] = useState(false);
   const [error, fail] = useState('');
   return { requested, choose, spec, set, busy, exporting, error, fail };
}

/** Configure a single published block and show the exact installation and test commands.
 * @param props Workshop context.
 * @param props.model Published family and expected revision.
 * @param props.settings Export choices and progress for this publication.
 * @param props.selection Active variant and state, without temporary viewport transformations.
 * @param props.audio Workshop mixer for the selected Java version's step samples.
 * @param props.copy Copies the given command and reports clipboard failures.
 * @returns Local target discovery, package controls and in-game instructions.
 */
export function BlockMod({
   model,
   settings,
   selection,
   audio,
   copy,
}: {
   model: WorkshopModel;
   settings: ReturnType<typeof useBlockExport>;
   selection: Appearance;
   audio: WorkshopAudio;
   copy: Workspace['copyId'];
}) {
   const [targets, setTargets] = useState<ModTarget[]>();
   const { requested, choose, spec, set, busy, exporting, error, fail } = settings;
   const [scan, refresh] = useState(0);
   useEffect(() => {
      const controller = new AbortController();
      void modTargets(controller.signal).then(
         (items) => {
            if (!controller.signal.aborted) setTargets(items);
         },
         (reason: unknown) => {
            if (!controller.signal.aborted) {
               setTargets([]);
               fail(message(reason));
            }
         }
      );
      return () => controller.abort();
   }, [fail, scan]);

   const preferred = model.purpose?.target;
   const target =
      targets?.find((item) => item.id === requested) ??
      targets?.find(
         (item) => item.edition === preferred?.edition && item.version === preferred.version
      ) ??
      targets?.find((item) => item.edition === preferred?.edition) ??
      targets?.[0];
   const java = target?.edition === 'java';
   const audition = 'Escuchar paso de ' + materials[spec.sound].toLowerCase() + ' en Java';
   const parsed = blockSpec.safeParse(spec);
   const invalid = new Set(parsed.error?.issues.map((issue) => issue.path[0]));
   const commands = parsed.success && target && blockCommands(parsed.data, target.edition);

   /** Offer the current appearance as a mod without writing to a game profile. No inputs.
    * @returns Completion after download or an actionable error.
    */
   async function save() {
      if (!target || busy || !parsed.success) return;
      exporting(true);
      fail('');
      try {
         await downloadBlockMod(
            { id: model.id, revision: model.revision, ...selection, spec: parsed.data },
            target
         );
      } catch (reason) {
         fail(message(reason));
      } finally {
         exporting(false);
      }
   }

   if (!target)
      return (
         <section>
            <h2>Exportar bloque</h2>
            <p role="status">
               {!targets
                  ? 'Buscando versiones…'
                  : error ||
                    'No se encontró un perfil de Fabric ni un catálogo de Bedrock compatible.'}
            </p>
            {targets && (
               <button
                  className="btn rest-button"
                  onClick={() => {
                     setTargets(undefined);
                     fail('');
                     refresh(scan + 1);
                  }}
               >
                  Volver a buscar
               </button>
            )}
         </section>
      );

   return (
      <>
         <section>
            <h2>Exportar bloque</h2>
            <fieldset className="stack block-settings" disabled={busy} onChange={() => fail('')}>
               <label>
                  Versión de destino
                  <Select
                     label="Versión de destino"
                     value={target.id}
                     change={(id) => {
                        audio.stop();
                        choose(id);
                     }}
                  >
                     {targets?.map((item) => (
                        <option key={item.id} value={item.id}>
                           {item.edition === 'java'
                              ? 'Java ' + item.version + ' · Fabric ' + item.loader
                              : 'Bedrock ' + item.version}
                        </option>
                     ))}
                  </Select>
               </label>
               <div className="row block-material">
                  <label className="grow">
                     Material en el juego
                     <Select
                        label="Material en el juego"
                        value={spec.sound}
                        change={(value) => {
                           audio.stop();
                           const sound = blockSpec.shape.sound.safeParse(value);
                           if (sound.success) set({ ...spec, sound: sound.data });
                        }}
                     >
                        {Object.entries(materials).map(([id, name]) => (
                           <option key={id} value={id}>
                              {name}
                           </option>
                        ))}
                     </Select>
                  </label>
                  {java && (
                     <>
                        <button
                           className="btn"
                           title={audition}
                           aria-label={audition}
                           onClick={() => void audio.footstep(target.version, spec.sound)}
                        >
                           <Footprints size={18} />
                        </button>
                        {!model.sounds?.length && <SoundMix audio={audio} spatial={false} />}
                     </>
                  )}
               </div>
               <details>
                  <summary>Propiedades del bloque</summary>
                  <div className="stack">
                     <p>
                        Para instalar dos variantes a la vez, elige un ID de paquete distinto para
                        cada una.
                     </p>
                     <label>
                        Nombre en el juego
                        <input
                           maxLength={80}
                           value={spec.name}
                           aria-invalid={invalid.has('name')}
                           onChange={(e) => set({ ...spec, name: e.target.value })}
                        />
                        {invalid.has('name') && (
                           <span className="error">Escribe un nombre sin códigos de formato.</span>
                        )}
                     </label>
                     {(['namespace', 'path'] as const).map((key) => (
                        <label key={key}>
                           {key === 'namespace' ? 'ID del paquete' : 'ID del bloque'}
                           <input
                              maxLength={48}
                              value={spec[key]}
                              aria-invalid={invalid.has(key)}
                              onChange={(e) => set({ ...spec, [key]: e.target.value })}
                           />
                           {invalid.has(key) && (
                              <span className="error">
                                 Elige un ID disponible que empiece con una letra. Usa minúsculas
                                 sin acentos, números y guiones bajos.
                                 {key === 'namespace' && ' Mínimo dos caracteres.'}
                              </span>
                           )}
                        </label>
                     ))}
                     <div className="row">
                        <label className="grow">
                           {java ? 'Dureza' : 'Minado (s)'}
                           <input
                              type="number"
                              min={0.1}
                              max={50}
                              step={0.1}
                              value={Number.isFinite(spec.hardness) ? spec.hardness : ''}
                              aria-invalid={invalid.has('hardness')}
                              onChange={(e) => set({ ...spec, hardness: e.target.valueAsNumber })}
                           />
                           {invalid.has('hardness') && <span className="error">De 0,1 a 50.</span>}
                        </label>
                        <label className="grow">
                           Luz emitida
                           <input
                              type="number"
                              min={0}
                              max={15}
                              value={Number.isFinite(spec.light) ? spec.light : ''}
                              aria-invalid={invalid.has('light')}
                              onChange={(e) => set({ ...spec, light: e.target.valueAsNumber })}
                           />
                           {invalid.has('light') && (
                              <span className="error">Entero del 0 al 15.</span>
                           )}
                        </label>
                     </div>
                  </div>
               </details>
               <p>
                  Se exporta la apariencia actual en reposo con los sonidos del material.
                  {java && ' Necesitas JDK 21.'}
               </p>
               {!parsed.success && (
                  <span className="error" role="alert">
                     Revisa las propiedades del bloque.
                  </span>
               )}
               {error && (
                  <span className="error" role="alert">
                     {error}
                  </span>
               )}
               <button
                  className="btn primary"
                  disabled={!parsed.success || busy}
                  onClick={() => void save()}
               >
                  <Download size={16} />
                  {busy ? 'Generando…' : java ? 'Descargar mod .jar' : 'Descargar .mcaddon'}
               </button>
            </fieldset>
         </section>
         {commands && (
            <section className="block-test">
               <h2>Probar en Minecraft</h2>
               <p>
                  {java ? (
                     <>
                        Copia el archivo en <code>mods</code> junto con Fabric API{' '}
                        {target.fabricApi && target.fabricApi + ' o posterior '}para Java{' '}
                        {target.version}.
                     </>
                  ) : (
                     'Abre el archivo en Minecraft y activa los paquetes de recursos y comportamiento.'
                  )}
               </p>
               <p>
                  Usa un mundo plano nuevo con trucos. La función reemplaza el suelo bajo tus pies
                  en un área de 5 × 11 hacia +Z y coloca una muestra en <code>~ ~ ~12</code>.
               </p>
               {[
                  { label: 'Obtener el bloque', text: commands.give },
                  { label: 'Crear el área de pruebas', text: commands.test },
               ].map(({ label, text }) => (
                  <button
                     key={label}
                     className="row"
                     onClick={() => void copy(text, 'command')}
                     aria-label={'Copiar comando para ' + label.toLowerCase()}
                  >
                     <span className="grow">
                        {label}
                        <code>{text}</code>
                     </span>
                     <Copy size={16} />
                  </button>
               ))}
            </section>
         )}
      </>
   );
}
