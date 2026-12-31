import { z } from 'zod';

import { animalPresets, neutralBehavior, presetName } from '../../../shared/animal-behavior.ts';
import { animalSpec, defaultEntity, rulesKey } from '../../../shared/mod-rules.ts';
import { UserError } from '../limits.ts';
import { prepareModel } from './models.ts';

export const animalEdit = rulesKey.extend({
   rulesVersion: z.literal(2),
   preset: presetName
      .optional()
      .describe('Apply these animal actions before changes. Omit for incremental edits.'),
   changes: animalSpec
      .partial()
      .optional()
      .describe(
         'Overrides for identity, attributes, AI, drops and interactions. Replace loot as a complete list.'
      ),
});

/** Configure an animal from one immutable draft, retaining its geometry and publication binding.
 * @param draft Validated private model, optionally pinned to the same release.
 * @param edit Explicit rules, optional preset and selected fields.
 * @param edit.target Exact release ID from the catalog.
 * @param edit.rulesVersion Supported animal rule revision.
 * @param edit.preset Behavior defaults to apply before individual overrides.
 * @param edit.changes Partial overrides, including explicit false and empty loot lists.
 * @returns A new reviewed candidate without changing the original or writing to the gallery.
 */
export function configureAnimal(
   draft: ReturnType<typeof prepareModel>['draft'],
   edit: z.infer<typeof animalEdit>
) {
   const { target, rulesVersion, preset, changes } = edit;
   const previous = draft.mod;
   if (
      previous &&
      (previous.kind !== 'entity' ||
         previous.target !== target ||
         previous.rulesVersion !== rulesVersion)
   )
      throw new UserError(
         'El modelo ya tiene otro perfil. Cambia el destino explícitamente con preview_model antes de configurar el animal.'
      );
   const spec = {
      ...defaultEntity(draft.name, draft.design.size),
      ...neutralBehavior,
      ...previous?.spec,
      ...(preset ? { ...animalPresets[preset], swim: true, wander: true, look: true } : {}),
      ...changes,
   };
   return prepareModel({ mod: { kind: 'entity', target, rulesVersion, spec } }, draft);
}
