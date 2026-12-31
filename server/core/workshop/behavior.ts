import { z } from 'zod';

import { localId } from '../../../shared/animation-schema.ts';
import { behaviorObject, initialState, runEvent, testEvent } from '../../../shared/behavior.ts';
import { blockContact, blockOwner } from '../../../shared/block-contact.ts';
import { reactiveBlock } from '../../../shared/mod-rules.ts';
import { appearance } from '../../../shared/model-family.ts';
import { validateTest } from '../../game/mods/behavior.ts';
import { contract, modStatus, validateModFamily } from '../../game/mods/rules.ts';
import { UserError } from '../limits.ts';
import { prepareModel } from './models.ts';

type Draft = ReturnType<typeof prepareModel>['draft'];
export const behaviorEdit = z.strictObject({
   upsert: z.array(behaviorObject).min(1).max(16).optional(),
   remove: z.array(localId).min(1).max(16).optional(),
});
export const behaviorReview = z.strictObject({
   behavior: reactiveBlock.shape.behavior
      .optional()
      .describe('Optional full replacement to validate without retaining a draft.'),
   steps: z.array(testEvent).max(32).optional(),
});

/** Apply complete object edits to the private family, preserving unrelated objects.
 * @param draft Previous immutable candidate with an explicit pin.
 * @param edit Object patch.
 * @param edit.upsert Objects with complete state and rules, keyed by stable ID.
 * @param edit.remove Existing IDs to remove before additions.
 * @returns A validated publication candidate with no durable changes.
 */
export function editBehavior(draft: Draft, edit: z.infer<typeof behaviorEdit>) {
   const mod = draft.mod;
   if (!mod || mod.rulesVersion !== 4)
      throw new UserError('Fija primero el perfil de reglas v4 en preview_model.mod.');
   const objects = new Map(mod.spec.behavior?.objects.map((o) => [o.id, o]));
   for (const id of edit.remove ?? [])
      if (!objects.delete(id)) throw new UserError('No existe el objeto ' + id + '.');
   const additions = edit.upsert ?? [];
   if (new Set(additions.map((o) => o.id)).size !== additions.length)
      throw new UserError('Hay objetos repetidos en upsert.');
   for (const object of additions) objects.set(object.id, object);
   if (objects.size > 16 || (!objects.size && mod.kind !== 'block'))
      throw new UserError(
         'Define entre 1 y 16 objetos. Solo un bloque estático admite una lista vacía.'
      );
   const behavior = { objects: [...objects.values()] };
   return prepareModel({ mod: { ...mod, spec: { ...mod.spec, behavior } } }, draft);
}

/** Validate and rehearse observations without publishing or mutating the session.
 * @param draft Validated family containing the target geometry.
 * @param review Test request.
 * @param review.behavior Optional candidate replacing all objects for this call.
 * @param review.steps Bounded synthetic event sequence, starting from a fresh instance.
 * @returns Readiness, program, ordered trace and final local state.
 */
export function reviewBehavior(draft: Draft, review: z.infer<typeof behaviorReview>) {
   const prior = draft.mod;
   const behavior = review.behavior ?? prior?.spec.behavior;
   if (!prior || !behavior)
      throw new UserError('Falta mod.spec.behavior. Usa edit_behavior con un perfil compatible.');
   const mod = { ...prior, spec: { ...prior.spec, behavior } };
   const family = { ...draft, mod };
   validateModFamily(family, mod);
   const { target } = contract(mod);
   let state = initialState(behavior, mod.kind);
   const { design, structure } = appearance(family);
   const boxes = 'cuboids' in design ? (design.cuboids ?? []) : [];
   let budget = 4000;
   const trace = (review.steps ?? []).map((input) => {
      validateTest(target, mod, input);
      budget -= input.repeat ?? 1;
      if (budget < 0) throw new UserError('Reduce la prueba a un máximo de 4000 eventos.');
      const contact = input.hit && blockContact(boxes, input.hit);
      if (input.hit && !contact)
         throw new UserError(
            'El impacto requiere el origen de un prisma y coordenadas de una cara expuesta.'
         );
      const part = contact ? blockOwner(contact.box, structure) : undefined;
      const { state: next, ...step } = runEvent(behavior, state, input, part);
      state = next;
      return { input, part, ...step };
   });
   return {
      valid: true,
      modStatus: modStatus(family),
      behavior,
      trace,
      state,
      scope: 'Synthetic server events, one survival player, a vanilla stack. Counts are per step. Movement, healing, damage, world drops and signals are requests. No physics or client playback.',
   };
}
