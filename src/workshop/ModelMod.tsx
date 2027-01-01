import { Copy, Download, Footprints } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { behaviorProblem, neutralBehavior } from '@shared/animal-behavior.ts';
import {
   blockCommands,
   blockLevels,
   usesColumn,
   type BlockSpec,
   blockSpec,
   defaultBlock,
} from '@shared/block-mod.ts';
import { motionProblem, rigProblem } from '@shared/entity-motion.ts';
import {
   animatedSpec,
   animalSpec,
   animalTestCommand,
   defaultEntity,
   type EntitySpec,
   entitySpec,
   type ModTarget,
   type ItemSpec,
   reactiveBlock,
   reactiveEntity,
   reactiveItem,
   summonCommand,
} from '@shared/mod-rules.ts';
import { appearance, type Appearance, type WorkshopModel } from '@shared/model-family.ts';
import type { Point } from '@shared/types.ts';
import { downloadModelMod, message, modTargets } from '@/api/client.ts';
import type { Workspace } from '@/app/workspace.ts';
import { Select } from '@/components/Controls.tsx';
import type { WorkshopAudio } from '@/scene/workshop/workshopAudio.ts';
import { AnimalProperties, AnimalPresets } from './AnimalProperties.tsx';
import { SoundMix } from './ModelSounds.tsx';
import { CreatureProperties, type ModChanges, ModProperties } from './ModProperties.tsx';
import { MotionProperties } from './MotionProperties.tsx';
import './model-mod.css';

const materials = {
   moss: 'Musgo',
   grass: 'Pasto',
   stone: 'Piedra',
   wood: 'Madera',
} satisfies Record<BlockSpec['sound'], string>;

/** Keep user edits while recalculating unsaved dimensions for the selected appearance.
 * @param model Current publication, including any stored export profile.
 * @param size Effective dimensions of the selected design in pixels.
 * @returns Editable registration, target selection and pending work shared across tabs.
 */
export function useModExport(model: WorkshopModel, size: Point) {
   const [requested, choose] = useState('');
   const [edits, setEdits] = useState<ModChanges>({});
   const [busy, exporting] = useState(false);
   const [error, fail] = useState('');
   const [showBounds, bounds] = useState(false);
   const entity = model.purpose?.category === 'creature';
   const spec = useMemo((): BlockSpec | EntitySpec => {
      const defaults = entity ? defaultEntity(model.name, size) : defaultBlock(model.name);
      return { ...defaults, ...model.mod?.spec, ...edits };
   }, [entity, model, size, edits]);

   /** Preserve unrelated edits when updating a field.
    * @param values New values for the edited properties.
    * @returns Nothing.
    */
   function change(values: ModChanges) {
      setEdits((prior) => ({ ...prior, ...values }));
   }
   return { requested, choose, spec, change, busy, exporting, error, fail, showBounds, bounds };
}

/** Format an edition and release without implying that a local client is required.
 * @param profile Static catalog entry.
 * @returns A concise game target for the selector or a locked publication.
 */
function profileName(profile: ModTarget) {
   return (
      (profile.edition === 'java' ? 'Java ' : 'Bedrock ') +
      profile.version +
      (profile.edition === 'java' ? ' · Fabric' : '')
   );
}

/** Distinguish multiple revisions of one game profile in the selector.
 * @param profile Catalog entry for one game release and rule version.
 * @returns Stable local option value, independent of display order.
 */
function profileKey(profile: ModTarget) {
   return profile.id + '@' + profile.rulesVersion;
}

/** Offer installation guidance and safe, manually triggered commands for one profile.
 * @param props Validated package selection.
 * @param props.target Exact game and rules profile.
 * @param props.spec Effective block or entity properties.
 * @param props.column Whether the test function only grants an assembly item.
 * @param props.copy Receives an exact command and its clipboard category.
 * @returns Installation instructions with the commands for this content kind.
 */
function GameTest({
   target,
   spec,
   column,
   copy,
}: {
   target: ModTarget;
   spec: BlockSpec | EntitySpec | ItemSpec;
   column: boolean;
   copy: Workspace['copyId'];
}) {
   const block = 'sound' in spec;
   const commands = [];
   if (block) {
      const { give, test } = blockCommands(spec, target.edition);
      commands.push({ label: 'Obtener el bloque', text: give });
      if (!column) commands.push({ label: 'Crear el área de pruebas', text: test });
   } else if ('width' in spec) {
      commands.push({ label: 'Invocar la criatura', text: summonCommand(spec) });
      if ('panic' in spec)
         commands.push({
            label: spec.paddle ? 'Crear estanque con dos adultos' : 'Probar con dos adultos',
            text: animalTestCommand(spec, target),
         });
   } else
      commands.push({
         label: 'Obtener el objeto',
         text: '/give @s ' + spec.namespace + ':' + spec.path,
      });
   return (
      <section className="mod-test">
         <h2>Probar en Minecraft</h2>
         <p>
            {target.edition === 'java' ? (
               <>
                  Usa Fabric Loader {target.loader} o posterior para Java {target.version}. Copia el
                  archivo en <code>mods</code> junto con Fabric API {target.fabricApi} o posterior.
               </>
            ) : (
               'Abre el archivo en Minecraft y activa los paquetes de recursos y comportamiento.'
            )}
         </p>
         <p>
            Usa un mundo plano nuevo con trucos.
            {'panic' in spec && (
               <>
                  {' '}
                  La función invoca dos adultos.
                  {spec.paddle &&
                     ' Reemplaza 13 × 15 bloques de terreno a tres bloques de profundidad hacia +Z para crear un estanque.'}
                  {spec.food !== 'none' && ' Recibirás su alimento.'}
                  {spec.milk && ' Recibirás una cubeta.'}
               </>
            )}
            {column && ' Coloca el objeto con espacio libre encima.'}
            {block && !column && (
               <>
                  {' '}
                  La función reemplaza el suelo bajo tus pies en un área de 5 × 11 hacia +Z y coloca
                  una muestra en <code>~ ~ ~12</code>.
               </>
            )}
         </p>
         {commands.map(({ label, text }) => (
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
   );
}

/** Configure a published block or creature using its saved rules or an explicit catalog target.
 * @param props Workshop context.
 * @param props.model Published family and expected revision.
 * @param props.settings Export choices and progress for this publication.
 * @param props.selection Active variant and state, without temporary viewport transformations.
 * @param props.audio Workshop mixer for the selected Java version's step samples.
 * @param props.copy Copies the given command and reports clipboard failures.
 * @returns Supported profiles, package controls and in-game instructions.
 */
export function ModelMod({
   model,
   settings,
   selection,
   audio,
   copy,
}: {
   model: WorkshopModel;
   settings: ReturnType<typeof useModExport>;
   selection: Appearance;
   audio: WorkshopAudio;
   copy: Workspace['copyId'];
}) {
   const [targets, setTargets] = useState<ModTarget[]>();
   const { requested, choose, spec, change, busy, exporting, error, fail } = settings;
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

   const block = 'sound' in spec;
   const item = model.mod?.kind === 'item';
   const design = block ? appearance(model, selection).design : undefined;
   const column = !!design && usesColumn(model, design, model.mod?.spec.behavior);
   const reactive = model.mod?.rulesVersion === 4 || column;
   const kind = item ? 'item' : block ? 'block' : 'entity';
   const title = item ? 'Exportar objeto' : block ? 'Exportar bloque' : 'Exportar criatura';
   const hasClips = model.animations?.some((clip) => clip.eventIds?.length);
   const profiles = targets
      ?.filter(
         (item) =>
            item.kinds.includes(kind) &&
            (!column || item.rulesVersion === 4) &&
            (item.rulesVersion !== 4 || reactive) &&
            (item.rulesVersion !== 3 || hasClips || model.mod?.rulesVersion === 3)
      )
      .sort((a, b) => b.rulesVersion - a.rulesVersion);
   const saved = model.mod;
   const preferred = model.purpose?.target;
   const target = saved
      ? profiles?.find(
           (item) =>
              saved.kind === kind &&
              item.id === saved.target &&
              item.rulesVersion === saved.rulesVersion
        )
      : profiles?.find((item) =>
           requested
              ? profileKey(item) === requested
              : (!preferred?.edition || item.edition === preferred.edition) &&
                (!preferred?.version || item.version === preferred.version)
        );
   const picker = (
      <label>
         Perfil de destino
         <Select
            label="Perfil de destino"
            value={target ? profileKey(target) : ''}
            change={(id) => {
               audio.stop();
               choose(id);
            }}
         >
            {!target && (
               <option value="" disabled>
                  Elige un perfil
               </option>
            )}
            {profiles?.map((item) => (
               <option key={profileKey(item)} value={profileKey(item)}>
                  {profileName(item)} · Reglas v{item.rulesVersion}
               </option>
            ))}
         </Select>
      </label>
   );
   const java = target?.edition === 'java';
   const audition = block
      ? 'Escuchar paso de ' + materials[spec.sound].toLowerCase() + ' en Java'
      : undefined;
   const animal =
      !block && (target?.rulesVersion === 2 || target?.rulesVersion === 3 || reactive)
         ? { ...neutralBehavior, ...spec }
         : undefined;
   const animated =
      animal &&
      (target?.rulesVersion === 3 || (reactive && 'bindings' in animal && animal.bindings))
         ? { bindings: [], ...animal }
         : undefined;
   const effective = animated ? appearance(model, selection) : undefined;
   const chosen = { variantId: effective?.variant?.id ?? 'base', stateId: effective?.state?.id };
   const partial =
      saved &&
      !item &&
      Object.keys(animated ?? animal ?? spec).some((key) => !Object.hasOwn(saved.spec, key));
   const conflict =
      (column &&
      target &&
      ((preferred?.edition && target.edition !== preferred.edition) ||
         (preferred?.version && target.version !== preferred.version))
         ? 'La geometría necesita Fabric 1.21.1 v4, incompatible con el destino del modelo. Conserva el diseño y revisa el perfil antes de exportar.'
         : undefined) ??
      (animal && behaviorProblem(animal)) ??
      (animated &&
         (!animated.bindings.length
            ? 'Elige al menos una animación en «Animaciones en el juego».'
            : (motionProblem(model, animated, chosen) ??
              rigProblem(effective?.structure, model.animations, animated.bindings))));
   const parsed = item
      ? reactiveItem.safeParse(saved?.spec)
      : reactive
        ? block
           ? reactiveBlock.safeParse(saved ? spec : { ...spec, behavior: { objects: [] } })
           : reactiveEntity.safeParse(animal)
        : block
          ? blockSpec.safeParse(spec)
          : animated
            ? animatedSpec.safeParse(animated)
            : animal
              ? animalSpec.strip().safeParse(animal)
              : entitySpec.strip().safeParse(spec);
   const invalid = new Set(parsed.error?.issues.map((issue) => issue.path[0]));

   /** Offer the current appearance as a mod without writing to a game profile. No inputs.
    * @returns Completion after download or an actionable error.
    */
   async function save() {
      if (!target || busy || !parsed.success || conflict) return;
      exporting(true);
      fail('');
      try {
         const content =
            'sound' in parsed.data
               ? { kind: 'block' as const, spec: parsed.data }
               : 'width' in parsed.data
                 ? { kind: 'entity' as const, spec: parsed.data }
                 : { kind: 'item' as const, spec: parsed.data };
         await downloadModelMod(
            {
               id: model.id,
               revision: model.revision,
               ...selection,
               target: target.id,
               rulesVersion: target.rulesVersion,
               ...content,
            },
            target
         );
      } catch (reason) {
         fail(message(reason));
      } finally {
         exporting(false);
      }
   }

   if (!target && !saved && profiles?.length)
      return (
         <section>
            <h2>{title}</h2>
            <p role="status">
               {preferred?.version
                  ? 'Este modelo no se puede exportar para ' +
                    preferred.version +
                    '. Elige otro perfil para esta descarga.'
                  : 'El perfil solicitado no está disponible. Elige otro para esta descarga.'}
            </p>
            {picker}
         </section>
      );
   if (!target)
      return (
         <section>
            <h2>{title}</h2>
            <p role="status">
               {!targets
                  ? 'Cargando perfiles…'
                  : error ||
                    (saved
                       ? 'El perfil guardado ' +
                         saved.target +
                         ' con reglas v' +
                         saved.rulesVersion +
                         ' no está disponible para este modelo. Actualiza el perfil al publicar una nueva revisión.'
                       : 'No hay perfiles compatibles con este tipo de modelo.')}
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
                  Volver a cargar
               </button>
            )}
         </section>
      );

   return (
      <>
         <section>
            <h2>{title}</h2>
            <fieldset className="stack mod-settings" disabled={busy} onChange={() => fail('')}>
               {saved ? (
                  <dl className="mod-target">
                     <div>
                        <dt>Perfil guardado</dt>
                        <dd>{profileName(target)}</dd>
                     </div>
                     <div>
                        <dt>Reglas</dt>
                        <dd>Revisión {target.rulesVersion}</dd>
                     </div>
                  </dl>
               ) : (
                  picker
               )}
               {partial && (
                  <p role="status">
                     El perfil está incompleto. Revisa los valores sugeridos antes de descargar.
                  </p>
               )}
               {item ? null : block ? (
                  <div className="row block-material">
                     <label className="grow">
                        Material en el juego
                        <Select
                           label="Material en el juego"
                           value={spec.sound}
                           change={(value) => {
                              audio.stop();
                              const sound = blockSpec.shape.sound.safeParse(value);
                              if (sound.success) change({ sound: sound.data });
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
               ) : (
                  <>
                     {animated && (
                        <MotionProperties
                           model={model}
                           selection={chosen}
                           spec={animated}
                           change={change}
                        />
                     )}
                     {animal && <AnimalPresets change={change} />}
                     <CreatureProperties spec={spec} change={change} />
                     <button
                        className="rig-toggle"
                        aria-pressed={settings.showBounds}
                        onClick={() => settings.bounds(!settings.showBounds)}
                     >
                        Mostrar caja de colisión
                     </button>
                     {animal && <AnimalProperties spec={animal} change={change} />}
                  </>
               )}
               {!item && (
                  <ModProperties spec={spec} change={change} invalid={invalid} java={java} />
               )}
               <p>
                  {column && design?.cuboids && (
                     <>
                        La selección y la colisión siguen el modelo en reposo. Ocupa{' '}
                        {blockLevels(design.cuboids) === 1
                           ? 'un bloque'
                           : blockLevels(design.cuboids) + ' bloques de altura'}
                        .{' '}
                     </>
                  )}
                  {block &&
                  (model.animations?.length ||
                     model.sounds?.length ||
                     model.visuals?.effects?.length)
                     ? 'Las animaciones, los sonidos personalizados y los efectos del bloque solo se reproducen en el taller. '
                     : ''}
                  {reactive && saved?.spec.behavior?.objects.length
                     ? 'El mod incluye las reglas guardadas. Los eventos de prueba no cambian el estado inicial.'
                     : block
                       ? 'Se exporta la apariencia actual en reposo con los sonidos del material.'
                       : animated
                         ? 'Se exportan la apariencia actual y las animaciones vinculadas a las acciones del juego.'
                         : 'La criatura usa el modelo en reposo y el comportamiento nativo que elijas.'}
                  {java && ' Para generar el archivo necesitas JDK ' + target.java + '.'}
                  {saved && !item && ' Los ajustes solo se aplican a esta exportación.'}
               </p>
               {(!parsed.success || conflict) && (
                  <span className="error" role="alert">
                     {conflict ??
                        (reactive && !saved?.spec.behavior
                           ? 'Falta definir el comportamiento en el taller.'
                           : 'Revisa las propiedades del modelo.')}
                  </span>
               )}
               {error && (
                  <span className="error" role="alert">
                     {error}
                  </span>
               )}
               <button
                  className="btn primary"
                  disabled={!parsed.success || !!conflict || busy}
                  onClick={() => void save()}
               >
                  <Download size={16} />
                  {busy ? 'Generando…' : java ? 'Descargar mod .jar' : 'Descargar .mcaddon'}
               </button>
            </fieldset>
         </section>
         {parsed.success && !conflict && (
            <GameTest column={column} target={target} spec={parsed.data} copy={copy} />
         )}
      </>
   );
}
