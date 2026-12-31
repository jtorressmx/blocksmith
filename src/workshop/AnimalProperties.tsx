import { Plus, X } from 'lucide-react';

import {
   animalBehavior,
   foodItems,
   lootItems,
   maxDrops,
   presetActions,
   presetName,
} from '@shared/animal-behavior.ts';
import type { AnimalSpec } from '@shared/mod-rules.ts';
import { Select } from '@/components/Controls.tsx';
import { type ModChanges, NumberField } from './ModProperties.tsx';

const templates = { duck: 'Pato', chicken: 'Gallina', cow: 'Vaca' };
const names = {
   none: 'Ninguno',
   wheat_seeds: 'Semillas de trigo',
   wheat: 'Trigo',
   carrot: 'Zanahoria',
   beetroot_seeds: 'Semillas de remolacha',
   potato: 'Papa',
   cod: 'Bacalao crudo',
   salmon: 'Salmón crudo',
   feather: 'Pluma',
   chicken: 'Pollo crudo',
   leather: 'Cuero',
   beef: 'Carne de res cruda',
   egg: 'Huevo',
   rabbit: 'Conejo crudo',
   porkchop: 'Chuleta cruda',
};
const actions = [
   ['panic', 'Huir al recibir daño'],
   ['paddle', 'Nadar en superficie'],
   ['breed', 'Reproducirse al comer'],
   ['milk', 'Dar leche con una cubeta'],
] as const;
const rules = animalBehavior.shape;
const drop = rules.loot.element.shape;
type Editor = { change: (values: ModChanges) => void };

/** Offer reusable behavior defaults without changing the model or its attributes.
 * @param props Workshop callbacks.
 * @param props.change Applies a set of temporary export edits.
 * @returns One button per available preset.
 */
export function AnimalPresets({ change }: Editor) {
   return (
      <div className="mob-goals" role="group" aria-label="Plantillas de comportamiento">
         <strong>Aplicar plantilla</strong>
         <div className="row animal-presets">
            {presetName.options.map((name) => (
               <button
                  type="button"
                  className="btn"
                  key={name}
                  onClick={() => change(presetActions(name))}
               >
                  {templates[name]}
               </button>
            ))}
         </div>
         <p>Reemplaza el comportamiento, los productos y el botín de esta exportación.</p>
      </div>
   );
}

/** Configure animal interactions and adult-only drops using the shared v2 limits.
 * @param props Behavior controls for the active profile.
 * @param props.spec Editable animal settings with defaults filled in.
 * @param props.change Applies changes to the current export only.
 * @returns Animal goals, feeding, production and a bounded list of loot entries.
 */
export function AnimalProperties({ spec, change }: Editor & { spec: AnimalSpec }) {
   const { loot, eggSeconds } = spec;
   return (
      <>
         <div className="mob-goals" role="group" aria-label="Interacciones">
            <strong>Interacciones</strong>
            {actions.map(([key, label]) => (
               <label className="row" key={key}>
                  <input
                     className="switch"
                     type="checkbox"
                     checked={spec[key]}
                     onChange={(event) => {
                        const enabled = event.target.checked;
                        change(
                           key === 'paddle' && enabled
                              ? { paddle: true, swim: true }
                              : { [key]: enabled }
                        );
                     }}
                  />
                  {label}
               </label>
            ))}
         </div>
         <label>
            Alimento para atraer{spec.breed && ' y criar'}
            <Select
               label="Alimento"
               value={spec.food}
               change={(value) => change({ food: rules.food.parse(value) })}
            >
               {foodItems.map((item) => (
                  <option key={item} value={item}>
                     {names[item]}
                  </option>
               ))}
            </Select>
         </label>
         <div className="mob-goals">
            <NumberField
               label="Tiempo mínimo entre huevos (s)"
               value={eggSeconds}
               rule={rules.eggSeconds}
               change={(seconds) => change({ eggSeconds: seconds })}
            />
            <p>
               {eggSeconds > 0 && rules.eggSeconds.safeParse(eggSeconds).success
                  ? 'Los adultos ponen un huevo cada ' +
                    eggSeconds +
                    ' a ' +
                    eggSeconds * 2 +
                    ' segundos.'
                  : 'Usa 0 para desactivar la puesta de huevos.'}
            </p>
         </div>
         <div className="mob-goals" role="group" aria-label="Botín de adultos">
            <strong>Botín al morir un adulto</strong>
            {loot.map(({ item, count }, index) => (
               <div key={index} className="animal-drop">
                  <label>
                     Objeto
                     <Select
                        label={'Objeto ' + (index + 1)}
                        value={item}
                        change={(value) =>
                           change({
                              loot: loot.with(index, { item: drop.item.parse(value), count }),
                           })
                        }
                     >
                        {lootItems.map((value) => (
                           <option value={value} key={value}>
                              {names[value]}
                           </option>
                        ))}
                     </Select>
                  </label>
                  <NumberField
                     label="Cantidad"
                     rule={drop.count}
                     value={count}
                     change={(value) => change({ loot: loot.with(index, { item, count: value }) })}
                  />
                  <button
                     type="button"
                     className="btn"
                     aria-label={'Quitar ' + names[item]}
                     onClick={() =>
                        change({ loot: loot.filter((_, position) => position !== index) })
                     }
                  >
                     <X size={16} />
                  </button>
               </div>
            ))}
            <button
               type="button"
               className="btn"
               disabled={loot.length >= maxDrops}
               onClick={() => change({ loot: [...loot, { item: 'feather', count: 1 }] })}
            >
               <Plus size={16} /> Añadir objeto
            </button>
         </div>
      </>
   );
}
