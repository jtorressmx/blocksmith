import { z } from 'zod';

export const foodItems = [
   'none',
   'wheat_seeds',
   'wheat',
   'carrot',
   'beetroot_seeds',
   'potato',
] as const;
export const lootItems = [
   'cod',
   'salmon',
   'feather',
   'chicken',
   'leather',
   'beef',
   'egg',
   'rabbit',
   'porkchop',
] as const;
export const maxDrops = 6;
export const animalBehavior = z.strictObject({
   panic: z.boolean().describe('Flee after taking damage or catching fire.'),
   paddle: z.boolean().describe('Navigate across water at the surface. Requires swim.'),
   food: z
      .enum(foodItems)
      .describe(
         'Follow players holding this food. With breeding enabled it also feeds adults and accelerates baby growth.'
      ),
   breed: z
      .boolean()
      .describe(
         'Feed two adults to produce a baby of the same species. Requires food other than none.'
      ),
   milk: z.boolean().describe('Exchange an empty bucket for milk on an adult.'),
   eggSeconds: z
      .int()
      .min(0)
      .max(3600)
      .describe(
         'Adult egg interval in seconds, randomized up to twice this value. Zero disables laying.'
      ),
   loot: z
      .array(z.strictObject({ item: z.enum(lootItems), count: z.int().min(1).max(16) }))
      .max(maxDrops)
      .describe('Independent guaranteed adult death drops. Empty disables drops.'),
});
export type AnimalBehavior = z.infer<typeof animalBehavior>;
export const presetName = z.enum(['duck', 'chicken', 'cow']);
export const animalPresets = {
   duck: {
      panic: true,
      paddle: true,
      food: 'wheat_seeds',
      breed: true,
      milk: false,
      eggSeconds: 300,
      loot: [
         { item: 'cod', count: 1 },
         { item: 'salmon', count: 1 },
      ],
   },
   chicken: {
      panic: true,
      paddle: false,
      food: 'wheat_seeds',
      breed: true,
      milk: false,
      eggSeconds: 300,
      loot: [
         { item: 'chicken', count: 1 },
         { item: 'feather', count: 2 },
      ],
   },
   cow: {
      panic: true,
      paddle: false,
      food: 'wheat',
      breed: true,
      milk: true,
      eggSeconds: 0,
      loot: [
         { item: 'beef', count: 2 },
         { item: 'leather', count: 1 },
      ],
   },
} satisfies Record<z.infer<typeof presetName>, AnimalBehavior>;
/** Apply the same movement and interaction defaults in the workshop and MCP.
 * @param name Selected species template.
 * @returns Behavior fields that preserve the creature's identity and physical properties.
 */
export function presetActions(name: keyof typeof animalPresets) {
   return { ...animalPresets[name], swim: true, wander: true, look: true };
}

export const neutralBehavior: AnimalBehavior = {
   panic: true,
   paddle: false,
   food: 'none',
   breed: false,
   milk: false,
   eggSeconds: 0,
   loot: [],
};

/** Detect conflicting choices while allowing incomplete private drafts.
 * @param spec Partial selection of independent animal goals and resources.
 * @returns A correction for the first conflict, or undefined for compatible choices.
 */
export function behaviorProblem(
   spec: Partial<AnimalBehavior> & { swim?: boolean }
): string | undefined {
   if (spec.paddle && spec.swim === false) return 'Activa la flotación para navegar en el agua.';
   if (spec.breed && spec.food === 'none')
      return 'Elige un alimento para permitir la reproducción.';
}
