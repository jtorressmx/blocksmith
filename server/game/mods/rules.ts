import { z } from 'zod';
import { blockProblem, blockSpec, defaultBlock } from '../../../shared/block-mod.ts';
import {
   defaultEntity,
   entityProblem,
   entitySpec,
   fabric1211,
   modKind,
   modProfile,
   modProfiles,
   rulesKey,
   supportsBedrock,
   type ModConfiguration,
   type ModKind,
} from '../../../shared/mod-rules.ts';
import type { ModelFamily } from '../../../shared/model-family.ts';
import { UserError } from '../../core/limits.ts';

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
      wander: 'WanderAroundGoal',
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

/** List the static catalog independently of game installations or compiler availability.
 * @param kind Optional registry to filter by.
 * @returns All matching versioned targets, including their runtime requirements.
 */
export function modTargets(kind?: ModKind) {
   return modProfiles.filter((profile) => !kind || profile.kinds.includes(kind));
}

/** Bind an exact catalog entry to a supported adapter, without falling forward to a newer revision.
 * @param query Pinned target, rule version and registry.
 * @returns The resolved profile, native field bindings and build/runtime dependencies.
 */
export function contract(query: Query) {
   const target = modProfile(query);
   if (target === fabric1211)
      return {
         target,
         adapter: 'fabric-1.21.1-v1' as const,
         bindings: fabric[query.kind],
         build: ['JDK ' + target.java + ' or later with javac on PATH'],
         requirements: [
            'Java ' + target.java,
            'Minecraft ' + target.version,
            'Fabric Loader >= ' + target.loader,
            'Fabric API >= ' + target.fabricApi + ' for Minecraft ' + target.version,
         ],
      };
   if (
      target?.edition === 'bedrock' &&
      target.rulesVersion === 1 &&
      supportsBedrock(target.version)
   )
      return {
         target,
         adapter: 'bedrock-v1' as const,
         bindings: bedrock[query.kind],
         build: [],
         requirements: [
            'Minecraft Bedrock ' + target.version + ' (minimum engine version)',
            'Activate the behavior and resource packs in the world.',
         ],
      };
   throw new UserError(
      'La combinación de destino, versión de reglas y tipo no está disponible. Consulta list_mod_targets.'
   );
}

/** Describe the actual validation schema, native bindings and automatic behavior for the selected adapter.
 * @param query Exact catalog key and element type requested by the agent.
 * @returns Machine-readable fields, constraints, defaults and action bindings.
 */
export function describeRules(query: Query) {
   const resolved = contract(query);
   const entity = query.kind === 'entity';
   const schema = entity ? entitySpec : blockSpec;
   const defaults = entity ? defaultEntity('Example', [16, 16, 16]) : defaultBlock('Example');
   return {
      ...resolved,
      kind: query.kind,
      geometry: {
         style: 'minecraft',
         category: entity ? 'creature' : 'block',
         pixelsPerBlock: 16,
         design: entity
            ? 'Non-overlapping rigid cuboids. Origin at the bottom center of the canvas, front +Z.'
            : 'One solid 16 x 16 x 16 cuboid at [0,0,0] in a 16 x 16 x 16 canvas.',
      },
      spec: z.toJSONSchema(schema, { io: 'input' }),
      actions: entity ? ['swim', 'wander', 'look'] : ['sound', 'hardness', 'light'],
      units: entity
         ? { width: 'blocks', height: 'blocks', health: 'points', speed: 'movement attribute' }
         : {
              hardness: resolved.target.edition === 'java' ? 'block hardness' : 'seconds',
              light: 'light level',
           },
      automatic: entity
         ? [
              'registration',
              'rigid renderer',
              'physics',
              'summon',
              ...(resolved.target.edition === 'bedrock' ? ['spawn egg'] : []),
           ]
         : ['registration', 'placeable item', 'full collision', 'survival drop', 'test function'],
      excluded: [
         'workshop animations, effects and audio clips',
         'automatic world spawning',
         'custom code',
      ],
      example: { ...query, spec: defaults },
   };
}

/** Enforce the pin on both edited families and imported documents.
 * @param family Validated gallery family or prospective draft.
 * @param mod Optional fields belonging to one particular game contract.
 * @returns Nothing. Conflicts are reported before publication.
 */
export function validateModFamily(family: ModelFamily, mod: ModConfiguration): void {
   const { target } = contract(mod);
   const intent = family.purpose?.target;
   if (
      family.style !== 'minecraft' ||
      family.purpose?.category !== (mod.kind === 'block' ? 'block' : 'creature')
   )
      throw new UserError(
         'El tipo de mod debe coincidir con la categoría del modelo de Minecraft.'
      );
   if (
      (intent?.edition && intent.edition !== target.edition) ||
      (intent?.version && intent.version !== target.version)
   )
      throw new UserError('El destino de purpose.target no coincide con el perfil del mod.');
}

/** Check the current selection without filling missing fields or running a compiler.
 * @param family Validated private or published family.
 * @param design Selected appearance to check, defaulting to the original.
 * @returns Explicit pending fields and geometry problem when the family has a mod configuration.
 */
export function modStatus(family: ModelFamily, design = family.design) {
   const { mod } = family;
   if (!mod) return;
   const block = mod.kind === 'block';
   const schema = block ? blockSpec : entitySpec;
   const missing = Object.keys(schema.shape).filter((key) => !Object.hasOwn(mod.spec, key));
   const geometry = block ? blockProblem(family, design) : entityProblem(family, design);
   return { ready: !missing.length && !geometry, missing, geometry };
}
