import { z } from 'zod';

import type { AnimalBehavior } from './animal-behavior.ts';
import { type Animation, localId } from './animation-schema.ts';
import { inScope, type Appearance, type ModelFamily } from './model-family.ts';
import type { Structure } from './model-parts.ts';

export const motionTriggers = [
   'death',
   'hurt',
   'eat',
   'milk',
   'lay',
   'panic',
   'swim',
   'walk',
   'idle',
] as const;
export type MotionTrigger = (typeof motionTriggers)[number];
export const motionLabels = {
   death: 'Morir',
   hurt: 'Recibir daño',
   eat: 'Comer',
   milk: 'Ordeño',
   lay: 'Poner un huevo',
   panic: 'Huir',
   swim: 'Nadar',
   walk: 'Caminar',
   idle: 'Reposo',
} satisfies Record<MotionTrigger, string>;
export const motionBindings = z
   .array(
      z.strictObject({
         trigger: z.enum(motionTriggers),
         eventId: localId.describe('Workshop event declared by the model.'),
         animationId: localId.describe('Clip linked to that event through eventIds.'),
      })
   )
   .min(1)
   .max(motionTriggers.length)
   .describe('One event and clip per game trigger. Replaces the full list.');
export type MotionBinding = z.infer<typeof motionBindings>[number];

/** Decide whether a trigger persists until a different gameplay state takes over.
 * @param trigger Native action or state selected by the author.
 * @returns True for cyclic locomotion and rest states.
 */
export function repeating(trigger: MotionTrigger) {
   return trigger === 'idle' || trigger === 'walk' || trigger === 'swim' || trigger === 'panic';
}

/** Calculate an evenly timed cycle including the return leg of ping-pong clips.
 * @param clip Workshop time and playback settings.
 * @returns Period in milliseconds, step count and whether to reflect the second half.
 */
export function sampleTiming(clip: Animation) {
   const ping = clip.mode === 'pingPong';
   const cycles = ping ? 2 : 1;
   return {
      ping,
      duration: clip.durationMs * cycles,
      steps: Math.ceil(clip.durationMs / 50) * cycles,
   };
}

/** Check the exporter's coordinate and resource constraints before sampling a selected rig.
 * @param structure Resolved parts and local rest axes.
 * @param clips Author's clip library for the model.
 * @param bindings Gameplay clips selected for export.
 * @returns A geometry or sampling budget problem when the selected rig cannot be exported.
 */
export function rigProblem(
   structure: Structure | undefined,
   clips: Animation[] | undefined,
   bindings: MotionBinding[]
) {
   if (!structure) return 'Define las piezas y pivotes antes de exportar animaciones.';
   for (const part of structure.parts) {
      if (part.rest?.rotation?.some((n) => n !== 0) || part.rest?.scale?.some((n) => n !== 1))
         return (
            'Usa ejes de reposo sin giro ni escala en «' +
            part.name +
            '». Define el movimiento en las pistas.'
         );
   }
   let budget = 100000;
   for (const binding of bindings) {
      const clip = clips?.find((c) => c.id === binding.animationId);
      if (clip) budget -= (sampleTiming(clip).steps + 1) * (structure.parts.length + 1);
      if (budget < 0)
         return 'Reduce la duración de los clips o el número de piezas. Límite de 100 000 muestras de articulaciones.';
   }
}

/** Check the full chain from enabled AI actions to workshop events and clips.
 * @param model Family containing the shared workshop declarations.
 * @param spec Editable or complete settings for one animal.
 * @param selected Optional appearance to check before export.
 * @returns The first conflict or undefined when no links are invalid.
 */
export function motionProblem(
   model: Pick<ModelFamily, 'events' | 'animations'>,
   spec: Partial<AnimalBehavior> & { swim?: boolean; bindings?: MotionBinding[] },
   selected?: Appearance
): string | undefined {
   const seen = new Set<MotionTrigger>();
   for (const { trigger, eventId, animationId } of spec.bindings ?? []) {
      const label = motionLabels[trigger];
      if (seen.has(trigger)) return 'Elige una sola animación para «' + label + '».';
      seen.add(trigger);
      if (
         (trigger === 'panic' && spec.panic === false) ||
         (trigger === 'milk' && spec.milk === false) ||
         (trigger === 'eat' && spec.breed === false) ||
         (trigger === 'lay' && spec.eggSeconds === 0) ||
         (trigger === 'swim' && spec.swim === false)
      )
         return 'Activa la acción «' + label + '» o quita su animación.';
      const event = model.events?.find((e) => e.id === eventId);
      const clip = model.animations?.find((c) => c.id === animationId);
      if (!event || !clip?.eventIds?.includes(eventId))
         return (
            'Vincula la animación «' + animationId + '» al evento «' + eventId + '» de la criatura.'
         );
      if (
         selected &&
         (!inScope(event, selected.variantId ?? 'base', selected.stateId) ||
            !inScope(clip, selected.variantId ?? 'base', selected.stateId))
      )
         return (
            'El evento o la animación de «' + label + '» no está disponible para esta apariencia.'
         );
      if (repeating(trigger) !== (clip.mode === 'loop' || clip.mode === 'pingPong'))
         return (
            'Usa ' +
            (repeating(trigger) ? 'loop o pingPong' : 'once, rest o hold') +
            ' para «' +
            label +
            '».'
         );
   }
}
