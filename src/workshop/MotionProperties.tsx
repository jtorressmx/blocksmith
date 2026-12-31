import {
   type MotionBinding,
   motionLabels,
   motionProblem,
   motionTriggers,
   repeating,
} from '@shared/entity-motion.ts';
import type { AnimalSpec } from '@shared/mod-rules.ts';
import { inScope, type Appearance, type WorkshopModel } from '@shared/model-family.ts';
import { Select } from '@/components/Controls.tsx';
import type { ModChanges } from './ModProperties.tsx';

/** Map in-scope event clips to native game triggers without editing the publication.
 * @param props Selected creature and temporary export edits.
 * @param props.model Published events and animation library.
 * @param props.selection Current appearance in the workshop.
 * @param props.spec Active AI actions and associated game clips.
 * @param props.change Replaces the complete bindings list for this download.
 * @returns Compatible event/clip pairs for each trigger plus any correction to apply.
 */
export function MotionProperties({
   model,
   selection,
   spec,
   change,
}: {
   model: WorkshopModel;
   selection: Appearance;
   spec: AnimalSpec & { bindings: MotionBinding[] };
   change: (edits: ModChanges) => void;
}) {
   const { bindings } = spec;
   const { variantId = 'base', stateId } = selection;
   const options = (model.animations ?? []).flatMap((clip) => {
      if (!inScope(clip, variantId, stateId)) return [];
      return (model.events ?? []).flatMap((event) =>
         clip.eventIds?.includes(event.id) && inScope(event, variantId, stateId)
            ? [
                 {
                    value: event.id + '.' + clip.id,
                    eventId: event.id,
                    animationId: clip.id,
                    label: event.name === clip.name ? clip.name : event.name + ' · ' + clip.name,
                    loop: clip.mode === 'loop' || clip.mode === 'pingPong',
                 },
              ]
            : []
      );
   });
   return (
      <details>
         <summary>Animaciones en el juego ({bindings.length})</summary>
         <div className="stack">
            <p>
               {options.length
                  ? 'Cada acción reproduce la animación del evento elegido. Los movimientos continuos usan ciclos.'
                  : 'Vincula una animación a un evento del modelo para usarla en Minecraft.'}
            </p>
            {motionTriggers.map((trigger) => {
               const current = bindings.find((b) => b.trigger === trigger);
               const value = current ? current.eventId + '.' + current.animationId : '';
               const choices = options.filter((o) => o.loop === repeating(trigger));
               const unavailable = current && !choices.some((o) => o.value === value);
               if (!current && !choices.length) return null;
               const conflict =
                  current && motionProblem(model, { ...spec, bindings: [current] }, selection);
               return (
                  <label key={trigger}>
                     {motionLabels[trigger]}
                     <Select
                        label={'Animación · ' + motionLabels[trigger]}
                        value={value}
                        change={(id) => {
                           const selected = choices.find((o) => o.value === id);
                           const next = bindings.filter((b) => b.trigger !== trigger);
                           if (selected)
                              next.push({
                                 trigger,
                                 eventId: selected.eventId,
                                 animationId: selected.animationId,
                              });
                           change({ bindings: next });
                        }}
                     >
                        <option value="">Sin animación</option>
                        {unavailable && <option value={value}>No disponible</option>}
                        {choices.map((o) => (
                           <option key={o.value} value={o.value}>
                              {o.label}
                           </option>
                        ))}
                     </Select>
                     {conflict && <span className="error">{conflict}</span>}
                  </label>
               );
            })}
         </div>
      </details>
   );
}
