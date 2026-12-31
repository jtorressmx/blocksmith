import type { AnimalSpec } from '../../../shared/mod-rules.ts';
import { json } from './pack.ts';

/** Compile the adult resource drops into independent pools for the behavior pack.
 * @param spec Validated animal identity and resource choices.
 * @returns JSON loot table bytes for the native Bedrock engine.
 */
export function bedrockLoot(spec: AnimalSpec): Buffer {
   return json({
      pools: spec.loot.map(({ item, count }) => ({
         rolls: 1,
         entries: [
            {
               type: 'item',
               name: 'minecraft:' + item,
               weight: 1,
               functions: [{ function: 'set_count', count }],
            },
         ],
      })),
   });
}

/** Bind life stages, player interactions and adult-only production to a species.
 * @param id Namespaced entity type shared by mates and offspring.
 * @param spec Validated behavior options and resource settings.
 * @param loot Relative path of the species loot table.
 * @param signals Client-visible event handlers for interactions without native queries.
 * @returns Native age groups and the events switching between them.
 */
export function lifeStages(
   id: string,
   spec: AnimalSpec,
   loot: string,
   signals: Record<string, object>
) {
   const { breed, food, milk, eggSeconds } = spec;
   const adult = {
      'minecraft:loot': spec.loot.length ? { table: loot } : undefined,
      'minecraft:behavior.breed': breed ? { priority: 2, speed_multiplier: 1 } : undefined,
      'minecraft:breedable': breed
         ? {
              require_tame: false,
              breed_items: [food],
              breeds_with: {
                 mate_type: id,
                 baby_type: id,
                 breed_event: { event: 'minecraft:entity_born', target: 'baby' },
              },
           }
         : undefined,
      'minecraft:interact': milk
         ? {
              interactions: [
                 {
                    on_interact: {
                       ...(signals[spec.namespace + ':milk']
                          ? { event: spec.namespace + ':milk', target: 'self' }
                          : {}),
                       filters: {
                          all_of: [
                             { test: 'is_family', subject: 'other', value: 'player' },
                             {
                                test: 'has_equipment',
                                domain: 'hand',
                                subject: 'other',
                                value: 'bucket:0',
                             },
                          ],
                       },
                    },
                    use_item: true,
                    swing: true,
                    transform_to_item: 'bucket:1',
                    play_sounds: 'milk',
                    interact_text: 'action.interact.milk',
                 },
              ],
           }
         : undefined,
      'minecraft:spawn_entity': eggSeconds
         ? {
              entities: [
                 {
                    min_wait_time: eggSeconds,
                    max_wait_time: eggSeconds * 2,
                    spawn_sound: 'plop',
                    spawn_item: 'egg',
                    spawn_item_event: signals[spec.namespace + ':lay']
                       ? { event: spec.namespace + ':lay', target: 'self' }
                       : undefined,
                 },
              ],
           }
         : undefined,
   };
   const group = spec.namespace + ':adult';
   const young = spec.namespace + ':young';
   const grow = spec.namespace + ':grow';
   return {
      component_groups: {
         [group]: adult,
         [young]: breed
            ? {
                 'minecraft:is_baby': {},
                 'minecraft:scale': { value: 0.5 },
                 'minecraft:ageable': {
                    duration: 1200,
                    feed_items: [food],
                    grow_up: { event: grow, target: 'self' },
                 },
                 'minecraft:behavior.follow_parent': { priority: 4, speed_multiplier: 1.1 },
              }
            : undefined,
      },
      events: {
         ...signals,
         'minecraft:entity_spawned': { add: { component_groups: [group] } },
         'minecraft:entity_born': breed
            ? { remove: { component_groups: [group] }, add: { component_groups: [young] } }
            : undefined,
         [grow]: breed
            ? { remove: { component_groups: [young] }, add: { component_groups: [group] } }
            : undefined,
      },
   };
}

/** Select movement goals while giving danger and player interactions higher priority.
 * @param spec Resolved animal settings for a single kind of creature.
 * @returns Behavior components for both adults and offspring.
 */
export function bedrockGoals(spec: AnimalSpec) {
   const { panic, paddle, food, swim, wander, look } = spec;
   return {
      'minecraft:behavior.float': swim ? { priority: 0 } : undefined,
      'minecraft:behavior.panic': panic ? { priority: 1, speed_multiplier: 1.6 } : undefined,
      'minecraft:behavior.tempt':
         food !== 'none' ? { priority: 3, items: [food], speed_multiplier: 1.15 } : undefined,
      'minecraft:behavior.random_swim': paddle
         ? { priority: 5, interval: 18, avoid_surface: false, xz_dist: 6, y_dist: 1 }
         : undefined,
      'minecraft:behavior.random_stroll': wander ? { priority: 6, interval: 45 } : undefined,
      'minecraft:behavior.look_at_player': look ? { priority: 7, look_distance: 8 } : undefined,
   };
}
