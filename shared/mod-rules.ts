import { z } from 'zod';

import { animalBehavior } from './animal-behavior.ts';
import { behaviorSchema } from './behavior.ts';
import { blockSpec, defaultBlock, type BlockSpec } from './block-mod.ts';
import { motionBindings } from './entity-motion.ts';
import type { ModelFamily, StaticDesign } from './model-family.ts';
import type { Point } from './types.ts';

export type ModTarget = {
   id: string;
   version: string;
   rulesVersion: number;
   kinds: ModKind[];
} & (
   | {
        edition: 'java';
        adapter: 'fabric-1.21.1-v1' | 'fabric-1.21.1-v2' | 'fabric-1.21.1-v3' | 'fabric-1.21.1-v4';
        java: number;
        loader: string;
        fabricApi: string;
     }
   | { edition: 'bedrock'; adapter: 'bedrock-v1' | 'bedrock-v2' | 'bedrock-v3' }
);

export const entitySpec = blockSpec.pick({ namespace: true, path: true, name: true }).extend({
   width: z
      .number()
      .min(0.1)
      .max(8)
      .describe('Square collision footprint in blocks, centered on X and Z.'),
   height: z.number().min(0.1).max(8).describe('Collision height in blocks above the feet.'),
   health: z.int().min(1).max(1024).describe('Maximum health in points (two points per heart).'),
   speed: z.number().min(0.01).max(1).describe('Base movement attribute, not blocks per second.'),
   swim: z.boolean().describe('Stay afloat in water.'),
   wander: z.boolean().describe('Pick nearby destinations and walk to them.'),
   look: z.boolean().describe('Look at nearby players.'),
});
export const animalSpec = entitySpec.extend(animalBehavior.shape);
export const animatedSpec = animalSpec.extend({ bindings: motionBindings });
export type AnimatedSpec = z.infer<typeof animatedSpec>;
export type AnimalSpec = z.infer<typeof animalSpec>;
export const reactiveEntity = animalSpec.extend({
   bindings: motionBindings.optional(),
   behavior: behaviorSchema,
});
export const reactiveBlock = blockSpec.extend({
   behavior: behaviorSchema.extend({
      objects: z
         .array(behaviorSchema.shape.objects.element)
         .max(16)
         .describe('Use an empty list for a static assembly.'),
   }),
});
export const reactiveItem = blockSpec
   .pick({ namespace: true, path: true, name: true })
   .extend({ behavior: behaviorSchema });
export type ItemSpec = z.infer<typeof reactiveItem>;
export type EntitySpec =
   z.infer<typeof entitySpec> | AnimalSpec | AnimatedSpec | z.infer<typeof reactiveEntity>;
export const modKind = z.enum(['block', 'entity', 'item']);
export type ModKind = z.infer<typeof modKind>;
export const rulesKey = z.strictObject({
   target: z.string().min(1).max(80).describe('Exact target ID returned by list_mod_targets.'),
   rulesVersion: z
      .int()
      .positive()
      .describe('Pinned rules revision for this target, independent of the model revision.'),
});
export const modConfiguration = z.discriminatedUnion('kind', [
   rulesKey.extend({ kind: z.literal('block'), spec: reactiveBlock.partial() }),
   rulesKey.extend({ kind: z.literal('entity'), spec: reactiveEntity.partial() }),
   rulesKey.extend({ kind: z.literal('item'), spec: reactiveItem.partial() }),
]);
export type ModConfiguration = z.infer<typeof modConfiguration>;
export type ModelModRequest = z.infer<typeof rulesKey> & {
   id: string;
   revision: number;
   variantId?: string;
   stateId?: string;
} & (
      | { kind: 'block'; spec: BlockSpec }
      | { kind: 'entity'; spec: EntitySpec }
      | { kind: 'item'; spec: ItemSpec }
   );

export const fabric1211 = {
   id: 'fabric:1.21.1',
   adapter: 'fabric-1.21.1-v1',
   edition: 'java',
   version: '1.21.1',
   java: 21,
   loader: '0.19.3',
   fabricApi: '0.116.13',
   rulesVersion: 1,
   kinds: ['block', 'entity'],
} satisfies ModTarget;

export const fabricAnimals = {
   ...fabric1211,
   adapter: 'fabric-1.21.1-v2',
   rulesVersion: 2,
   kinds: ['entity'],
} satisfies ModTarget;

const bedrockV1 = ['1.26.70', '1.26.30', '1.21.80'];

export const modProfiles: ModTarget[] = [
   fabric1211,
   fabricAnimals,
   { ...fabricAnimals, adapter: 'fabric-1.21.1-v3', rulesVersion: 3 },
   {
      ...fabric1211,
      adapter: 'fabric-1.21.1-v4',
      rulesVersion: 4,
      kinds: ['block', 'entity', 'item'],
   },
   ...bedrockV1.map((version): ModTarget => ({
      id: 'bedrock:' + version,
      edition: 'bedrock',
      adapter: 'bedrock-v3',
      version,
      rulesVersion: 3,
      kinds: ['entity'],
   })),
   ...bedrockV1.map((version): ModTarget => ({
      id: 'bedrock:' + version,
      edition: 'bedrock',
      adapter: 'bedrock-v2',
      version,
      rulesVersion: 2,
      kinds: ['entity'],
   })),
   ...bedrockV1.map((version): ModTarget => ({
      id: 'bedrock:' + version,
      edition: 'bedrock',
      adapter: 'bedrock-v1',
      version,
      rulesVersion: 1,
      kinds: ['block', 'entity'],
   })),
];

/** Check for an exact engine release in the first Bedrock adapter.
 * @param version Full engine release without the edition prefix.
 * @returns Whether the version is in the static support matrix.
 */
export function supportsBedrock(version: string): boolean {
   return bedrockV1.includes(version);
}

/** Select the correct function separator for a species test.
 * @param spec Validated animal registration.
 * @param target Exact engine and rules release.
 * @returns Player command for the optional in-game demonstration.
 */
export function animalTestCommand(spec: AnimalSpec, target: ModTarget): string {
   return '/function ' + spec.namespace + (target.edition === 'java' ? ':' : '/') + 'test';
}

/** Resolve a stable contract without consulting the host's installed clients.
 * @param key Target, contract revision and element being configured.
 * @param key.target Exact catalog ID.
 * @param key.rulesVersion Version chosen by the author.
 * @param key.kind Requested game registry.
 * @returns Exact profile or undefined for an unsupported combination.
 */
export function modProfile({
   target,
   rulesVersion,
   kind,
}: Pick<ModConfiguration, 'target' | 'rulesVersion' | 'kind'>) {
   return modProfiles.find(
      (p) => p.id === target && p.rulesVersion === rulesVersion && p.kinds.includes(kind)
   );
}

/** Suggest a passive creature with dimensions matching its canvas.
 * @param name Gallery name to use for display and stable identifiers.
 * @param size Width, height and depth in workshop pixels.
 * @returns Editable defaults without assigning them to a model.
 */
export function defaultEntity(name: string, size: Point): EntitySpec {
   const { namespace, path } = defaultBlock(name);
   return {
      namespace,
      path,
      name,
      width: Math.max(0.1, Math.min(8, Math.max(size[0], size[2]) / 16)),
      height: Math.max(0.1, Math.min(8, size[1] / 16)),
      health: 10,
      speed: 0.25,
      swim: true,
      wander: true,
      look: true,
   };
}

/** Check the selected appearance against the rigid creature adapter.
 * @param model Draft, publication or viewer snapshot.
 * @param design Resolved canvas including the chosen appearance.
 * @returns First actionable incompatibility, if any.
 */
export function entityProblem(
   model: Pick<ModelFamily, 'style' | 'purpose' | 'pixelsPerBlock'>,
   design: ModelFamily['design'] | StaticDesign
): string | undefined {
   if (model.style !== 'minecraft' || model.purpose?.category !== 'creature')
      return 'Elige una criatura de estilo Minecraft.';
   if ((model.pixelsPerBlock ?? 16) !== 16 || !('cuboids' in design) || !design.cuboids?.length)
      return 'Usa prismas pintados a 16 píxeles por bloque para la criatura.';
}

/** Create a command for the registered creature at the player's position.
 * @param spec Validated creature identity and settings.
 * @returns Command accepted by both supported editions.
 */
export function summonCommand(spec: EntitySpec): string {
   return '/summon ' + spec.namespace + ':' + spec.path + ' ~ ~ ~';
}

/** Name an installable package using only validated portable identifiers.
 * @param spec Validated registration settings.
 * @param target Selected game edition and release.
 * @param revision Published family revision.
 * @returns File name with the edition-specific extension.
 */
export function modFilename(
   spec: Pick<BlockSpec, 'namespace'>,
   target: ModTarget,
   revision: number
): string {
   return (
      spec.namespace +
      '-' +
      target.version +
      (target.rulesVersion === 1 ? '' : '-v' + target.rulesVersion) +
      '-r' +
      revision +
      (target.edition === 'java' ? '.jar' : '.mcaddon')
   );
}
