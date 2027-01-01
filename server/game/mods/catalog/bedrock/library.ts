import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { brotliDecompressSync } from 'node:zlib';

import { z } from 'zod';

import { bedrockCatalogs } from '../../../../../shared/mod-releases.ts';
import { UserError } from '../../../../core/limits.ts';
import { contract, modTargets } from '../../rules.ts';
import { label, normalize, page, pageQuery, profile } from '../library.ts';
import { resourceQuery } from '../lookup.ts';
import { catalogQuery } from '../overview.ts';
import type { topics } from '../topics.ts';
import { bedrockId, bedrockManifest, bedrockIndex, kinds } from './schema.ts';

const categories: Record<keyof typeof topics, RegExp> = {
   platform: /system|worldload|startup|script_module|capabilit|client_system/i,
   registries: /registry|types|component|identifier|enum/i,
   blocks: /block|fluid|liquid|redstone|piston|permutation/i,
   items: /item|inventory|equipment|enchanta|container|bucket/i,
   entities: /entity|entities|famil|health|attribute|tame|breed/i,
   ai: /behavior\.|goal|attack|target|navigation|movement|pathfind|tame|filter/i,
   movement: /move|velocity|impulse|knockback|teleport|jump|sprint|swim|ride/i,
   combat: /damage|attack|hurt|projectile|health|arrow|combat|armor|death|weapon/i,
   interactions: /interact|player|use|trade|trading|tame/i,
   events: /event|signal|trigger|subscribe/i,
   world: /dimension|world|weather|gamerule|biome|timeof|difficulty/i,
   state: /property|state|permutation|tag|scoreboard/i,
   spawning: /spawn|despawn|summon|egg/i,
   worldgen: /worldgen|biome|feature|structure|height|terrain|seed|chunk/i,
   progression: /recipe|(?<!mine)craft|experience|loot|enchant|unlock|trade/i,
   presentation: /sound|particle|animation|render|geometry|texture|molang|camera|graphics/i,
   interface: /form|screen|server-ui|message|display|button|resource_pack\/ui/i,
   commands: /command|cheats|permission/i,
   networking: /server-net|packet|http|messag|network|multiplayer/i,
   packaging: /packaging|manifest|module|resource_pack|behavior_pack/i,
   project: /structure|template|editor|project|export/i,
   validation: /error|valid|exception|schema|permission/i,
};
const target = { target: bedrockId };
export const bedrockOverview = catalogQuery.extend(target);
export const bedrockResources = resourceQuery.extend(target);
export const bedrockApi = pageQuery.extend({
   ...target,
   module: label.optional(),
   owner: label.optional(),
   name: label.optional(),
   kind: kinds.optional(),
   symbol: z.string().max(2560).optional(),
   ancestors: z.boolean().optional(),
   profile: profile.optional(),
});

type Catalog = ReturnType<typeof openBedrock>;

/** Read a packaged inventory once and reject crossed archives, modules or sample releases.
 * @param id Exact Bedrock catalog identity.
 * @param bundle Embedded manifest and compressed data.
 * @param bundle.manifest JSON with source identities and totals.
 * @param bundle.archive Base64 encoded Brotli payload.
 * @returns Validated Bedrock API, resource tables and metadata.
 */
export function openBedrock(
   id: z.infer<typeof bedrockId>,
   bundle: { manifest: string; archive: string }
) {
   const release = bedrockCatalogs.find((r) => r.id === id);
   const manifest = bedrockManifest.parse(JSON.parse(bundle.manifest));
   const bytes = Buffer.from(bundle.archive, 'base64');
   if (
      !release ||
      manifest.target !== id ||
      manifest.samples !== release.samples ||
      manifest.sourceHash !== release.sha256 ||
      !isDeepStrictEqual(manifest.modules, release.modules) ||
      createHash('sha256').update(bytes).digest('hex') !== manifest.sha256
   )
      throw new UserError('El inventario no coincide con el perfil de Bedrock.');
   const data = bedrockIndex.parse(
      JSON.parse(
         brotliDecompressSync(bytes, { maxOutputLength: 48 * 1024 * 1024 }).toString('utf8')
      )
   );
   if (data.api.length !== manifest.declarations || data.resources.length !== manifest.resources)
      throw new UserError('El catálogo de Bedrock está incompleto.');
   return { ...data, manifest };
}

/** Enforce release isolation even for direct library calls.
 * @param catalog Selected snapshot.
 * @param id Target received by the operation.
 * @param pin Optional exporter link to validate.
 * @returns Nothing. Unsupported combinations throw a user-facing error.
 */
function verify(catalog: Catalog, id: string, pin?: z.infer<typeof profile>) {
   if (id !== catalog.manifest.target)
      throw new UserError('Usa la misma versión de Bedrock en toda la consulta.');
   if (pin) contract({ target: id, ...pin });
}

/** Describe stable API coverage and the actual export capabilities for a Bedrock release.
 * @param catalog Verified Bedrock snapshot.
 * @param request View, optional profile and pagination.
 * @returns Stable modules, registries, component mappings or custom examples.
 */
export function describeBedrock(catalog: Catalog, request: z.infer<typeof bedrockOverview>) {
   const { target, profile: pin, view } = request;
   verify(catalog, target, pin);
   const { modules, registries, kinds, resources, declarations, samples, sha256, license } =
      catalog.manifest;
   const profiles = modTargets()
      .filter((p) => p.id === target)
      .flatMap((p) => p.kinds.map((kind) => ({ kind, rulesVersion: p.rulesVersion })))
      .filter((p) => !pin || (p.kind === pin.kind && p.rulesVersion === pin.rulesVersion));
   if (view === 'modules')
      return page(Object.entries(modules), request, ([id, version]) => ({
         id,
         version,
         license: 'MIT',
         declarations: catalog.api.filter((e) => e.module === id).length,
      }));
   if (view === 'registries')
      return page(Object.entries(registries), request, ([registry, count]) => ({
         registry,
         count,
      }));
   if (view === 'bindings')
      return {
         target,
         profiles: profiles.map((p) => ({
            ...p,
            bindings: contract({ target, ...p }).rules.bindings,
         })),
      };
   if (view === 'composition')
      return {
         target,
         source: 'examples/nimbo/bedrock',
         custom: true,
         ...(target === 'bedrock:1.26.70' && {
            landscape: {
               source: 'examples/cempasuchil',
               testedServer: '1.26.71.1',
               assembly:
                  'export_world with type void and landscape, then embed the paired packs. Gameplay requires custom code.',
               flight: [
                  '@minecraft/server#Dimension.spawnEntity',
                  '@minecraft/server#Entity.tryTeleport',
               ],
               item: [
                  '@minecraft/server#ItemComponentRegistry.registerCustomComponent',
                  '@minecraft/server#ItemCustomComponent.onUse',
                  '@minecraft/server#ItemCustomComponent.onUseOn',
               ],
               shot: [
                  '@minecraft/server#EntityProjectileComponent.owner',
                  '@minecraft/server#EntityProjectileComponent.shoot',
                  '@minecraft/server#WorldAfterEvents.projectileHitEntity',
                  '@minecraft/server#WorldAfterEvents.projectileHitBlock',
               ],
               impact:
                  'Use minecraft:projectile.on_hit.impact_damage with a family filter and damage {min,max}. Handlers add effects. Entity.applyDamage with cause projectile and only damagingEntity was rejected by this server.',
               schema:
                  'For this format use a {min,max} range for minecraft:timer.time. Use minecraft:pushable_by_block or minecraft:pushable_by_entity instead of legacy minecraft:pushable.',
            },
         }),
         steps: [
            [
               'canopy',
               'Dimension.getBlockFromRay',
               'BlockPermutation.getState',
               'Dimension.spawnEntity',
            ],
            ['arrow', 'EntityProjectileComponent.owner', 'EntityProjectileComponent.shoot'],
            [
               'damage',
               'WorldAfterEvents.entityHurt',
               'EntityDamageSource.damagingProjectile',
               'EntityDamageSource.damagingEntity',
            ],
            ['health', 'EntityAttributeComponent.setCurrentValue'],
            [
               'victory',
               'WorldAfterEvents.entityDie',
               'Dimension.playSound',
               'Dimension.spawnParticle',
               'Dimension.spawnItem',
               'Entity.remove',
            ],
            [
               'recipe',
               'minecraft:recipe_shapeless',
               'copas:leche_de_nimbo',
               'copas:huevo_de_nimbo',
            ],
         ].map(([action, ...keys]) => ({
            action,
            symbols: keys.map((k) => (k.includes(':') ? k : '@minecraft/server#' + k)),
         })),
      };
   return {
      target,
      edition: 'bedrock',
      profiles,
      modules,
      samples,
      sha256,
      coverage: { declarations, kinds, resources, registries: Object.keys(registries).length },
      topics: Object.keys(categories),
      scope: 'Stable npm declarations including types and implicit constructors. Use script_reference with references set to a script_module ID for historical and beta names and coarse argument types. Check stable types via search_mod_api. Sample schemas can describe older formats. command_enum rows are paged in groups of 80. Only get_mod_rules defines automatic exports.',
      license,
   };
}

/** Search native declarations and optionally follow their direct and inherited bases.
 * @param catalog Verified Bedrock snapshot.
 * @param request Name, owner, module and paging controls.
 * @returns Versioned hits including exact signatures when requested.
 */
export function searchBedrockApi(catalog: Catalog, request: z.infer<typeof bedrockApi>) {
   const { target, owner, name, module, kind, symbol, topic, query, ancestors } = request;
   verify(catalog, target, request.profile);
   const owners = new Set([owner]);
   if (owner && ancestors)
      for (const o of owners) {
         for (const entry of catalog.api)
            if (!entry.owner && entry.name === o && (!module || entry.module === module))
               for (const base of entry.bases ?? []) owners.add(base);
      }
   const terms = normalize(query ?? '').split(/\s+/);
   const matches = catalog.api.filter((r) => {
      if (
         (module && module !== r.module) ||
         (symbol && symbol !== r.symbol) ||
         (kind && kind !== r.kind) ||
         (name && name !== r.name) ||
         (owner && !owners.has(r.owner ?? r.name))
      )
         return false;
      if (topic && !categories[topic].test(r.symbol)) return false;
      const key = normalize(r.symbol + ' ' + r.signature);
      return terms.every((t) => key.includes(t));
   });
   return page(matches, request, (r) => ({
      ...r,
      signature: request.detail || symbol ? r.signature : undefined,
      status: 'discovered',
   }));
}

/** Search by registry, identifier, source, free text and exact reverse reference.
 * @param catalog Verified Bedrock snapshot.
 * @param request Resource search with optional detailed parameters.
 * @returns Versioned resource summaries or detailed records.
 */
export function searchBedrockResources(
   catalog: Catalog,
   request: z.infer<typeof bedrockResources>
) {
   const { target, registry, id, source, topic, references, query } = request;
   verify(catalog, target);
   const terms = normalize(query ?? '').split(/\s+/);
   const matches = catalog.resources.filter((r) => {
      if (
         (registry && registry !== r.registry) ||
         (id && id !== r.id) ||
         (source && source !== r.source) ||
         (references && !r.references?.includes(references))
      )
         return false;
      const key = normalize([r.registry, r.name, r.id].join(' '));
      if (topic && !categories[topic].test(key)) return false;
      return terms.every((t) => key.includes(t));
   });
   return page(matches, request, ({ references, details, ...row }) => ({
      ...row,
      referenceCount: references?.length,
      ...(request.detail ? { references, details } : {}),
   }));
}
