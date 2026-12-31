import { z } from 'zod';

import {
   animalBehavior,
   animalPresets,
   behaviorProblem,
   neutralBehavior,
} from '../../../shared/animal-behavior.ts';
import type { Behavior } from '../../../shared/behavior.ts';
import {
   blockLevels,
   blockProblem,
   blockSpec,
   columnProblem,
   defaultBlock,
   reservedNamespaces,
} from '../../../shared/block-mod.ts';
import {
   motionProblem,
   motionTriggers,
   repeating,
   rigProblem,
} from '../../../shared/entity-motion.ts';
import { bedrockReleases, fabricCatalogs, modCatalogs } from '../../../shared/mod-releases.ts';
import {
   animatedSpec,
   animalSpec,
   defaultEntity,
   entityProblem,
   entitySpec,
   modKind,
   modProfile,
   modProfiles,
   reactiveBlock,
   reactiveEntity,
   reactiveItem,
   rulesKey,
   type ModConfiguration,
   type ModKind,
   type ModTarget,
} from '../../../shared/mod-rules.ts';
import { appearance, type ModelFamily } from '../../../shared/model-family.ts';
import { UserError } from '../../core/limits.ts';
import { hostileSpec } from './fabric-hostile.ts';
import { oreSpec } from './fabric-ores.ts';
import { toolSpec } from './fabric-tools.ts';
import { addressProblem, capabilities, validateBehavior } from './behavior.ts';

export const ruleQuery = rulesKey.extend({ kind: modKind });
type Query = z.infer<typeof ruleQuery>;

const fabric = {
   block: {
      sound: 'BlockSoundGroup',
      hardness: 'AbstractBlock.Settings.strength',
      light: 'AbstractBlock.Settings.luminance',
   },
   entity: {
      width: 'EntityType.Builder.dimensions',
      height: 'EntityType.Builder.dimensions',
      health: 'GENERIC_MAX_HEALTH',
      speed: 'GENERIC_MOVEMENT_SPEED',
      swim: 'SwimGoal',
      wander: 'WanderAroundFarGoal',
      look: 'LookAtEntityGoal(PlayerEntity)',
   },
};
const bedrock = {
   block: {
      sound: 'blocks.json',
      hardness: 'minecraft:destructible_by_mining.seconds_to_destroy',
      light: 'minecraft:light_emission',
   },
   entity: {
      width: 'minecraft:collision_box.width',
      height: 'minecraft:collision_box.height',
      health: 'minecraft:health',
      speed: 'minecraft:movement',
      swim: 'minecraft:behavior.float',
      wander: 'minecraft:behavior.random_stroll',
      look: 'minecraft:behavior.look_at_player',
   },
};

const blockV1 = {
   schema: blockSpec,
   problem: blockProblem,
   actions: ['sound', 'hardness', 'light'],
   automatic: [
      'registration',
      'placeable item',
      'full collision',
      'survival drop',
      'test function',
   ],
   geometry: {
      category: 'block',
      design: 'One solid 16 x 16 x 16 cuboid at [0,0,0] in a 16 x 16 x 16 canvas.',
   },
};
const creatureV1 = {
   schema: entitySpec,
   problem: entityProblem,
   actions: ['swim', 'wander', 'look'],
   units: { width: 'blocks', height: 'blocks', health: 'points', speed: 'movement attribute' },
   automatic: ['registration', 'rigid renderer', 'physics', 'summon'],
   geometry: {
      category: 'creature',
      design: 'Non-overlapping rigid cuboids. Origin at the bottom center of the canvas, front +Z.',
   },
};
const animalV2 = {
   ...creatureV1,
   schema: animalSpec,
   automatic: [...creatureV1.automatic, 'test function'],
   actions: [...creatureV1.actions, ...Object.keys(animalBehavior.shape)],
   units: { ...creatureV1.units, eggSeconds: 'seconds', loot: 'items per adult' },
};
const javaActions = {
   ...fabric.entity,
   wander: 'WanderAroundGoal',
   panic: 'EscapeDangerGoal',
   paddle: 'EntityNavigation + water targets',
   food: 'TemptGoal',
   breed: 'AnimalMateGoal + FollowParentGoal',
   milk: 'interactMob + ItemUsage.exchangeStack',
   eggSeconds: 'saved egg timer',
   loot: 'entity loot table',
};
const bedrockActions = {
   ...bedrock.entity,
   panic: 'minecraft:behavior.panic',
   paddle: 'minecraft:behavior.random_swim',
   food: 'minecraft:behavior.tempt',
   breed: 'minecraft:breedable',
   milk: 'minecraft:interact',
   eggSeconds: 'minecraft:spawn_entity',
   loot: 'minecraft:loot',
};
const animalV3 = {
   ...animalV2,
   schema: animatedSpec,
   actions: [...animalV2.actions, 'bindings'],
   automatic: [
      'registration',
      'articulated renderer',
      'physics',
      'summon',
      'test function',
      'animation controller',
   ],
   geometry: {
      category: 'creature',
      design:
         'One joint owner per painted cuboid. Axis-aligned rest frames, absolute pivots, front +Z. Unassigned cuboids stay fixed.',
   },
};
const fabricBlock = {
   ...blockV1,
   bindings: fabric.block,
   units: { hardness: 'block hardness', light: 'light level' },
};
const elements = {
   'fabric-1.21.11-v1': { block: fabricBlock },
   'fabric-1.21.1-v4': {
      block: {
         ...blockV1,
         schema: reactiveBlock,
         problem: columnProblem,
         geometry: {
            category: 'block',
            design:
               'One vertical column up to 16 × 128 × 16 pixels. Non-overlapping cuboids at native scale, fixed front +Z. Each occupied 16 px level needs geometry from the base up. Place with the item. All levels share the base inventory and state. Use behavior.objects=[] for static geometry.',
         },
         automatic: [
            'registration',
            'placeable item',
            'per-level outline and collision from rest cuboids',
            'survival drop',
            'test function',
         ],
         bindings: { ...fabric.block, behavior: 'BlockEntity + BlockItem' },
         units: { hardness: 'block hardness', light: 'light level' },
      },
      entity: {
         ...animalV3,
         schema: reactiveEntity,
         bindings: {
            ...javaActions,
            bindings: 'Optional v3 motion controller',
            behavior: 'Server entity events + tracked texture',
         },
      },
      item: {
         schema: reactiveItem,
         problem: () => undefined,
         geometry: { category: 'item', design: 'Painted cuboids scaled to fit one block.' },
         automatic: ['registration', 'inventory model'],
         actions: [],
         units: {},
         bindings: { behavior: 'Item.inventoryTick + custom data' },
      },
   },
   'fabric-1.21.1-v3': {
      entity: {
         ...animalV3,
         bindings: {
            ...javaActions,
            bindings: 'Client pose sampler + server entity status events',
         },
      },
   },
   'bedrock-v3': {
      entity: {
         ...animalV3,
         automatic: [...animalV3.automatic, 'spawn egg'],
         bindings: {
            ...bedrockActions,
            bindings: 'Resource pack animation controller and synced properties',
         },
      },
   },
   'fabric-1.21.1-v2': { entity: { ...animalV2, bindings: javaActions } },
   'bedrock-v2': {
      entity: {
         ...animalV2,
         automatic: [...animalV2.automatic, 'spawn egg'],
         bindings: bedrockActions,
      },
   },
   'fabric-1.21.1-v1': {
      block: fabricBlock,
      entity: { ...creatureV1, bindings: fabric.entity },
   },
   'bedrock-v1': {
      block: {
         ...blockV1,
         bindings: bedrock.block,
         units: { hardness: 'seconds', light: 'light level' },
      },
      entity: {
         ...creatureV1,
         bindings: bedrock.entity,
         automatic: [...creatureV1.automatic, 'spawn egg'],
      },
   },
} satisfies Record<
   ModTarget['adapter'],
   Partial<
      Record<
         ModKind,
         {
            schema: z.ZodObject;
            problem: typeof blockProblem;
            geometry: typeof creatureV1.geometry;
            actions: string[];
            automatic: string[];
            units: Record<string, string>;
            bindings: Record<string, string>;
         }
      >
   >
>;

/** List the static catalog independently of game installations or compiler availability.
 * @param kind Optional registry to filter by.
 * @returns All matching versioned targets, including their runtime requirements.
 */
export function modTargets(kind?: ModKind) {
   return modProfiles.filter((profile) => !kind || profile.kinds.includes(kind));
}

/** Group discovery and export capabilities by engine, without loading class inventories.
 * @param kind Optional restriction on export profiles. Catalog access is independent of kind.
 * @returns One row per exact release, including those without a Java API index.
 */
export function modReleases(kind?: ModKind) {
   const profiles = modTargets(kind);
   return [
      ...fabricCatalogs,
      ...bedrockReleases.map(({ version }) => ({
         edition: 'bedrock' as const,
         id: 'bedrock:' + version,
         version,
      })),
   ].map((release) => ({
      ...release,
      catalog: modCatalogs.some((entry) => entry.id === release.id),
      exports: profiles
         .filter((p) => p.id === release.id)
         .map(({ rulesVersion, kinds }) => ({ rulesVersion, kinds: kind ? [kind] : kinds })),
   }));
}

/** Bind an exact catalog entry to a supported adapter, without falling forward to a newer revision.
 * @param query Pinned target, rule version and registry.
 * @returns The resolved profile, native field bindings and build/runtime dependencies.
 */
export function contract(query: Query) {
   const target = modProfile(query);
   if (!target)
      throw new UserError(
         'La combinación de destino, versión de reglas y tipo no está disponible. Consulta list_mod_targets.'
      );
   const adapter = elements[target.adapter];
   const rules =
      query.kind === 'entity'
         ? 'entity' in adapter
            ? adapter.entity
            : undefined
         : query.kind === 'item'
           ? 'item' in adapter
              ? adapter.item
              : undefined
           : 'block' in adapter
             ? adapter.block
             : undefined;
   if (!rules) throw new UserError('El perfil no incluye este tipo de elemento.');
   return {
      target,
      adapter: target.adapter,
      rules,
      build:
         target.edition === 'java' ? ['JDK ' + target.java + ' or later with javac on PATH'] : [],
      requirements:
         target.edition === 'java'
            ? [
                 'Java ' + target.java,
                 'Minecraft ' + target.version,
                 'Fabric Loader >= ' + target.loader,
                 'Fabric API >= ' + target.fabricApi + ' for Minecraft ' + target.version,
              ]
            : [
                 'Minecraft Bedrock ' + target.version + ' (minimum engine version)',
                 'Activate the behavior and resource packs in the world.',
              ],
   };
}

/** Describe the actual validation schema, native bindings and automatic behavior for the selected adapter.
 * @param query Exact catalog key and element type requested by the agent.
 * @returns Machine-readable fields, constraints, defaults, action bindings and available catalog lookup.
 */
export function describeRules(query: Query) {
   const { rules, ...resolved } = contract(query);
   const { schema, geometry, bindings, actions, units, automatic } = rules;
   const defaults =
      query.kind === 'entity' ? defaultEntity('Example', [16, 16, 16]) : defaultBlock('Example');
   const animated = schema === animatedSpec || schema === reactiveEntity;
   const behavior = capabilities(resolved.adapter, query.kind);
   const exampleProgram: Behavior = {
      objects: [
         {
            id: 'self',
            target: { kind: query.kind },
            state: [{ id: 'age', initial: 0 }],
            rules: [
               {
                  id: 'count',
                  event: query.kind === 'item' ? 'inventoryTick' : 'tick',
                  priority: 0,
                  when: [],
                  actions: [{ op: 'add', state: 'age', value: 1 }],
               },
            ],
         },
      ],
   };
   const animals = animated || schema === animalSpec;
   const exampleBinding = { trigger: 'walk', eventId: 'walking', animationId: 'stride' };
   return {
      ...resolved,
      catalog: modCatalogs.some((item) => item.id === resolved.target.id)
         ? {
              tool: 'get_mod_catalog',
              target: query.target,
              view: 'bindings',
              profile: { kind: query.kind, rulesVersion: query.rulesVersion },
           }
         : undefined,
      behavior,
      animation: animated
         ? {
              priority: motionTriggers,
              repeating: motionTriggers.filter(repeating),
              single: motionTriggers.filter((trigger) => !repeating(trigger)),
              instructions:
                 'Create structure, events and clips first. A clip must include eventId in eventIds. Bind each trigger at most once. Use loop or pingPong for repeating states and once, rest or hold for single actions. Replace the full bindings list. Only scoped events and clips available in the exported appearance can play.',
              sampling:
                 '20 Hz with linear interpolation, up to 100000 joint samples including the static root. Includes layers and variant overrides. Single actions return to locomotion after one clip. Death holds the last frame.',
              detection:
                 resolved.target.edition === 'java'
                    ? 'Server signals for feeding, milking, laying and panic. Movement, water, hurt and death from the entity.'
                    : 'Feeding uses entry into love mode. Panic uses movement after injury or while burning. Milk and eggs use synchronized events.',
           }
         : undefined,
      presets: animals && !behavior.supported ? animalPresets : undefined,
      constraints: animals
         ? [
              'paddle requires swim',
              'breed requires food other than none',
              'loot replaces the full list',
           ]
         : undefined,
      kind: query.kind,
      rulesVersion: query.rulesVersion,
      geometry: { style: 'minecraft', pixelsPerBlock: 16, ...geometry },
      spec: z.toJSONSchema(schema, { io: 'input' }),
      project:
         query.target === 'fabric:1.21.1'
            ? {
                 tool: 'export_mod_project',
                 gameTest:
                    'Optional offline server verification with JDK 21, cached Gradle 9.9.2 and Loom 1.15.5. Checks registrations, block light and collision height, item durability, entity health, hostile melee and plains ore inclusion. Does not test client rendering.',
                 ores: 'Up to 16 distinct selected cubes as Overworld ore veins in new chunks only. Inclusive uniform heights, minY ≤ maxY.',
                 oreSpec: z.toJSONSchema(oreSpec, { io: 'input' }),
                 entities:
                    'Up to 8 published entity pins (v1–3), including v3 motion. Pass id, revision, optional variantId and stateId. Only v1 accepts hostile for native player targeting, melee, XP, optional tracked health and hit feedback. Summon manually. No automatic spawning.',
                 hostile: z.toJSONSchema(hostileSpec, { io: 'input' }),
                 tools: 'Published Minecraft items at 16×16×1. Pass id, revision, optional variantId and stateId, and spec per tool. Use one shared namespace with the published blocks. All paths must be distinct.',
                 toolSpec: z.toJSONSchema(toolSpec, { io: 'input' }),
              }
            : undefined,
      blockSet:
         query.kind === 'block' && resolved.target.edition === 'java'
            ? {
                 tool: 'export_block_set',
                 max: 64,
                 sharedNamespace: true,
                 slippery: 0.98,
                 shapes:
                    resolved.target.version === '1.21.1'
                       ? ['cube', 'pillar', 'glass', 'cuboids']
                       : ['cube', 'pillar'],
                 placement:
                    'Export-only choices per block. Pillars orient up/down along the placement axis. Glass keeps full collision with uniform alpha 1–254. For Fabric 1.21.1 cuboids, publish 1–32 painted boxes on a 16³ block canvas with a complete v1 spec. The single-block modStatus cube restriction applies only to ordinary exports. Fixed orientation, outline and collision match the boxes.',
              }
            : undefined,
      reservedNamespaces,
      bindings,
      actions,
      units,
      automatic,
      excluded: [
         animated
            ? 'workshop effects, audio, markers and authored transitions'
            : 'workshop animations, effects and audio clips',
         'automatic world spawning',
         'custom code',
      ],
      example: {
         ...query,
         spec: behavior.supported
            ? {
                 ...(query.kind === 'item'
                    ? { name: defaults.name, namespace: defaults.namespace, path: defaults.path }
                    : defaults),
                 ...(query.kind === 'entity' ? neutralBehavior : {}),
                 behavior: exampleProgram,
              }
            : animals
              ? {
                   ...defaults,
                   ...animalPresets.duck,
                   ...(animated ? { bindings: [exampleBinding] } : {}),
                }
              : defaults,
      },
   };
}

/** Enforce the pin on both edited families and imported documents.
 * @param family Validated gallery family or prospective draft.
 * @param mod Optional fields belonging to one particular game contract.
 * @returns Nothing. Conflicts are reported before publication.
 */
export function validateModFamily(family: ModelFamily, mod: ModConfiguration): void {
   const { target, rules } = contract(mod);
   const intent = family.purpose?.target;
   const conflict =
      mod.kind === 'entity' && (behaviorProblem(mod.spec) ?? motionProblem(family, mod.spec));
   if (conflict) throw new UserError(conflict);
   if (mod.spec.behavior && !capabilities(target.adapter, mod.kind).supported)
      throw new UserError(
         'Falta la capacidad behavior en ' + target.adapter + '. Consulta get_mod_rules.'
      );
   if (!rules.schema.partial().safeParse(mod.spec).success)
      throw new UserError('Revisa los campos admitidos por el perfil con get_mod_rules.');
   if (family.style !== 'minecraft' || family.purpose?.category !== rules.geometry.category)
      throw new UserError(
         'El tipo de mod debe coincidir con la categoría del modelo de Minecraft.'
      );
   if (
      (intent?.edition && intent.edition !== target.edition) ||
      (intent?.version && intent.version !== target.version)
   )
      throw new UserError('El destino de purpose.target no coincide con el perfil del mod.');
   validateBehavior(family, mod, target);
}

/** Check the current selection without filling missing fields or running a compiler.
 * @param family Validated private or published family.
 * @param resolved Effective geometry, rig and appearance identity for the requested selection.
 * @returns Explicit pending fields and geometry problem when the family has a mod configuration.
 */
export function modStatus(family: ModelFamily, resolved = appearance(family)) {
   const { design, variant, state, structure } = resolved;
   const selected = { variantId: variant?.id ?? 'base', stateId: state?.id };
   const { mod } = family;
   if (!mod) return;
   const {
      rules: { schema, problem },
   } = contract(mod);
   const missing = Object.keys(schema.shape).filter(
      (key) => !(schema === reactiveEntity && key === 'bindings') && !Object.hasOwn(mod.spec, key)
   );
   const geometry =
      problem(family, design) ??
      (mod.spec.behavior
         ? addressProblem(mod.spec.behavior, resolved, mod.kind === 'block')
         : undefined) ??
      (mod.kind === 'entity' && mod.spec.bindings
         ? rigProblem(structure, family.animations, mod.spec.bindings)
         : undefined);
   const conflict =
      mod.kind === 'entity'
         ? (behaviorProblem(mod.spec) ?? motionProblem(family, mod.spec, selected))
         : undefined;
   const workshopOnly =
      mod.kind === 'block'
         ? {
              animations: family.animations?.map((a) => a.id) ?? [],
              sounds: family.sounds?.map((s) => s.id) ?? [],
              effects: family.visuals?.effects?.map((e) => e.id) ?? [],
           }
         : undefined;
   return {
      ready: !missing.length && !geometry && !conflict,
      missing,
      geometry,
      conflict,
      workshopOnly,
      placement:
         schema === reactiveBlock && !geometry && 'cuboids' in design && design.cuboids
            ? {
                 levels: blockLevels(design.cuboids),
                 cuboids: design.cuboids.length,
                 front: '+Z',
                 collision: 'union of rest cuboids',
                 selection: 'union of rest cuboids',
              }
            : undefined,
   };
}
