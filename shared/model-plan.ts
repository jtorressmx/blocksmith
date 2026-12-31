import { z } from 'zod';

import { localId } from './animation-schema.ts';

const name = z.string().trim().min(1).max(80);
const detail = z.string().trim().min(1).max(400);
const pixelArt = z
   .strictObject({
      palette: z.record(z.string().regex(/^[a-zA-Z0-9]$/), z.string().regex(/^#[0-9a-fA-F]{6}$/)),
      rows: z
         .array(z.string().regex(/^[a-zA-Z0-9.]{1,32}$/))
         .min(1)
         .max(32),
   })
   .describe(
      'Square pixel sketch, 1–32 pixels per side. One letter or number per color, dot for transparency. Prefer 16×16.'
   );
const member = z.strictObject({ id: localId, name });
const illustrated = member.extend({ sketch: pixelArt });
const ids = z.array(localId).max(32);

export const planSections = [
   'variants',
   'states',
   'animations',
   'events',
   'sounds',
   'effects',
] as const;
export const modelPlan = z.strictObject({
   base: pixelArt.describe('Sketch the base model before creating its geometry.'),
   inventory: z.strictObject({
      name,
      icon: pixelArt,
      kind: z
         .enum(['item', 'spawn_egg', 'concept'])
         .describe('Use concept for a representative icon when the model is not obtainable.'),
   }),
   variants: z
      .array(illustrated)
      .max(16)
      .describe('Every alternate appearance with its own sketch. The base is implicit.'),
   states: z.array(member).max(32),
   animations: z
      .array(member.extend({ action: detail }))
      .max(64)
      .describe('All clips with stable IDs and a description of the movement.'),
   events: z.array(member).max(64),
   sounds: z.array(member).max(64),
   effects: z.array(member).max(64),
   dependencies: z
      .array(illustrated.extend({ role: detail }))
      .max(32)
      .describe(
         'Draw each ingredient, drop, projectile and other related object. Reuse its ID in inputs or outputs.'
      ),
   functions: z
      .array(
         member.extend({
            trigger: detail,
            result: detail,
            eventId: localId.optional(),
            animationId: localId.optional(),
            inputs: ids,
            outputs: ids,
            scene: pixelArt
               .optional()
               .describe(
                  'Optional storyboard panel of the action, e.g. disappearing and dropping loot.'
               ),
         })
      )
      .min(1)
      .max(64)
      .describe(
         'Describe what happens and when, including placement or display for static objects. Chains share dependency IDs.'
      ),
});
export type ModelPlan = z.infer<typeof modelPlan>;
export type Sketch = ModelPlan['inventory']['icon'];
export type PlanCard = { planId: string; name: string; replace?: { id: string; revision: number } };
export type SavedPlan = PlanCard & { plan: ModelPlan };
