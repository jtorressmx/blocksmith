import type { FabricTarget } from '../../../../shared/mod-releases.ts';
import type { ModKind } from '../../../../shared/mod-rules.ts';
import { contract, modTargets } from '../rules.ts';
import type { Declaration, Member } from './schema.ts';

type Binding = { kind: ModKind; rulesVersion: number; field: string };
const goals = 'entity/ai/goal/';
const block = 'block/AbstractBlock$Settings#';
const attributes = 'entity/attribute/EntityAttributes#';
const selected: Record<string, string[]> = {
   sound: [block + 'method_9626'],
   hardness: [block + 'method_9632'],
   light: [block + 'method_9631'],
   width: ['entity/EntityType$Builder#method_17687'],
   height: ['entity/EntityType$Builder#method_17687'],
   health: [attributes + 'field_23716'],
   speed: [attributes + 'field_23719'],
   swim: [goals + 'SwimGoal#<init>/1'],
   look: [goals + 'LookAtEntityGoal#<init>/4'],
   panic: [goals + 'EscapeDangerGoal#<init>/2'],
   paddle: [goals + 'WanderAroundGoal#method_6302', 'entity/mob/MobEntity#method_5941'],
   food: [goals + 'TemptGoal#<init>/4'],
   breed: [goals + 'AnimalMateGoal#<init>/2', goals + 'FollowParentGoal#<init>/2'],
   milk: ['item/ItemUsage#method_30012', 'entity/mob/MobEntity#method_5992'],
   eggSeconds: [
      'entity/Entity#method_5706',
      'nbt/NbtCompound#method_10569',
      'nbt/NbtCompound#method_10550',
   ],
   bindings: ['world/World#method_8421', 'entity/Entity#method_5711'],
};

/** Return direct export bindings for a specific contract, including the data-only loot table.
 * @param target Fabric release for the adapter.
 * @param kind Registry requested by the author.
 * @param rulesVersion Exact exporter revision, independent of the API release.
 * @returns Contract fields paired with the native members or data files used by that adapter.
 */
export function exportBindings(target: FabricTarget, kind: ModKind, rulesVersion: number) {
   const { rules } = contract({ target, kind, rulesVersion });
   return Object.entries(rules.bindings).map(([field, binding]) => {
      const paths =
         field === 'wander'
            ? [
                 goals +
                    (rulesVersion === 1
                       ? 'WanderAroundFarGoal#<init>/2'
                       : 'WanderAroundGoal#<init>/3'),
              ]
            : selected[field];
      return {
         field,
         binding,
         members: paths?.map((path) => 'net/minecraft/' + path) ?? [],
         data: field === 'loot' ? 'data/<namespace>/loot_table/entities/<path>.json' : undefined,
      };
   });
}

/** Link each action to exactly one declaration per referenced overload.
 * @param target Exact Fabric release.
 * @param types Named class inventory of the pinned release.
 * @returns Direct spec bindings, excluding incidental implementation calls.
 */
export function bindExports(target: FabricTarget, types: Map<string, Declaration>) {
   const links = new Map<Member, Binding[]>();
   for (const profile of modTargets()) {
      if (profile.id !== target) continue;
      const { rulesVersion } = profile;
      for (const kind of profile.kinds) {
         for (const { field, members } of exportBindings(target, kind, rulesVersion)) {
            for (const key of members) {
               const [owner, selector] = key.split('#');
               const [name, arity] = selector.split('/');
               const matches = types
                  .get(owner)
                  ?.members.filter(
                     (m) =>
                        m.intermediary === name &&
                        m.access & 5 &&
                        (!arity ||
                           (m.descriptor.split(')')[0].match(/L[^;]+;|[ZBCSIJFD]/g) ?? [])
                              .length === Number(arity))
                  );
               if (matches?.length !== 1) throw new Error('Unresolved export binding ' + key);
               const [item] = matches;
               links.set(item, [...(links.get(item) ?? []), { kind, rulesVersion, field }]);
            }
         }
      }
   }
   return links;
}
