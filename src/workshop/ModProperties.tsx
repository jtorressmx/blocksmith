import { type BlockSpec, blockSpec } from '@shared/block-mod.ts';
import { type EntitySpec, entitySpec } from '@shared/mod-rules.ts';

type Properties = BlockSpec | EntitySpec;
export type ModChanges = Partial<BlockSpec> | Partial<EntitySpec>;
type Controls = {
   spec: Properties;
   change: (edits: ModChanges) => void;
   invalid: ReadonlySet<PropertyKey>;
};
const goals = [
   ['swim', 'Mantenerse a flote'],
   ['wander', 'Pasear'],
   ['look', 'Mirar al jugador'],
] as const;

/** Edit numbers without replacing an empty or invalid field with a gameplay default.
 * @param props Numeric property controls.
 * @param props.label Player-facing property and unit.
 * @param props.value Current value or NaN while editing.
 * @param props.rule Validation and numeric limits shared with the game exporter.
 * @param props.change Receives the new number or NaN when the field is empty.
 * @returns A labeled input with its correction next to the field.
 */
export function NumberField({
   label,
   value,
   rule,
   change,
}: {
   label: string;
   value: number;
   rule: typeof blockSpec.shape.hardness;
   change: (value: number) => void;
}) {
   const invalid = !rule.safeParse(value).success;
   return (
      <label className="grow">
         {label}
         <input
            type="number"
            min={rule.minValue ?? undefined}
            max={rule.maxValue ?? undefined}
            step={rule.isInt ? 1 : 'any'}
            value={Number.isFinite(value) ? value : ''}
            aria-invalid={invalid}
            onChange={(e) => change(e.target.valueAsNumber)}
         />
         {invalid && (
            <span className="error">
               {rule.isInt ? 'Entero de' : 'De'} {rule.minValue} a {rule.maxValue}.
            </span>
         )}
      </label>
   );
}

/** Configure passive movement and entity attributes for the current appearance.
 * @param props Native entity settings.
 * @param props.spec Resolved defaults, saved properties and temporary edits.
 * @param props.change Receives only the changed properties.
 * @returns Native behavior choices and physical properties.
 */
export function CreatureProperties({
   spec,
   change,
}: Pick<Controls, 'change'> & { spec: EntitySpec }) {
   return (
      <>
         <div className="mob-goals" role="group" aria-label="Comportamiento">
            <strong>Comportamiento</strong>
            {goals.map(([key, label]) => (
               <label className="row" key={key}>
                  <input
                     className="switch"
                     type="checkbox"
                     checked={spec[key]}
                     onChange={(event) => change({ [key]: event.target.checked })}
                  />
                  {label}
               </label>
            ))}
         </div>
         <div className="row">
            <NumberField
               label="Vida (puntos)"
               rule={entitySpec.shape.health}
               value={spec.health}
               change={(health) => change({ health })}
            />
            <NumberField
               label="Velocidad"
               rule={entitySpec.shape.speed}
               value={spec.speed}
               change={(speed) => change({ speed })}
            />
         </div>
         <div className="row">
            <NumberField
               label="Ancho (bloques)"
               rule={entitySpec.shape.width}
               value={spec.width}
               change={(width) => change({ width })}
            />
            <NumberField
               label="Alto (bloques)"
               rule={entitySpec.shape.height}
               value={spec.height}
               change={(height) => change({ height })}
            />
         </div>
      </>
   );
}

/** Edit the portable identity and any advanced block properties for one package.
 * @param props Shared registration controls.
 * @param props.spec Effective block or creature properties.
 * @param props.change Receives only the edited values.
 * @param props.invalid Keys rejected by the selected schema.
 * @param props.java Whether mining uses block strength instead of seconds.
 * @returns Collapsible package settings common to the supported item types.
 */
export function ModProperties({ spec, change, invalid, java }: Controls & { java: boolean }) {
   const block = 'sound' in spec;
   return (
      <details>
         <summary>{block ? 'Propiedades del bloque' : 'Nombre e identificadores'}</summary>
         <div className="stack">
            <p>
               Para instalar dos variantes a la vez, elige un ID de paquete distinto para cada una.
            </p>
            <label>
               Nombre en el juego
               <input
                  maxLength={80}
                  value={spec.name}
                  aria-invalid={invalid.has('name')}
                  onChange={(e) => change({ name: e.target.value })}
               />
               {invalid.has('name') && (
                  <span className="error">Escribe un nombre sin códigos de formato.</span>
               )}
            </label>
            {(['namespace', 'path'] as const).map((key) => (
               <label key={key}>
                  {key === 'namespace'
                     ? 'ID del paquete'
                     : block
                       ? 'ID del bloque'
                       : 'ID de la entidad'}
                  <input
                     maxLength={48}
                     value={spec[key]}
                     aria-invalid={invalid.has(key)}
                     onChange={(e) => change({ [key]: e.target.value })}
                  />
                  {invalid.has(key) && (
                     <span className="error">
                        Elige un ID disponible que empiece con una letra. Usa minúsculas sin
                        acentos, números y guiones bajos.
                        {key === 'namespace' && ' Mínimo dos caracteres.'}
                     </span>
                  )}
               </label>
            ))}
            {block && (
               <div className="row">
                  <NumberField
                     label={java ? 'Dureza' : 'Minado (s)'}
                     rule={blockSpec.shape.hardness}
                     value={spec.hardness}
                     change={(hardness) => change({ hardness })}
                  />
                  <NumberField
                     label="Luz emitida"
                     rule={blockSpec.shape.light}
                     value={spec.light}
                     change={(light) => change({ light })}
                  />
               </div>
            )}
         </div>
      </details>
   );
}
