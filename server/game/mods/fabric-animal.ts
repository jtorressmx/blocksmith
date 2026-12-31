import type { AnimalBehavior } from '../../../shared/animal-behavior.ts';
import type { AnimalSpec } from '../../../shared/mod-rules.ts';
import { json } from './pack.ts';

const foods = {
   wheat_seeds: 'field_8317',
   wheat: 'field_8861',
   carrot: 'field_8179',
   potato: 'field_8567',
   beetroot_seeds: 'field_8309',
} satisfies Record<Exclude<AnimalBehavior['food'], 'none'>, string>;

/** Emit the native adult loot table with independent pools and no juvenile drops.
 * @param spec Validated animal ID and selected resources.
 * @returns Relative data pack paths and UTF-8 loot table bytes.
 */
export function animalLoot(spec: AnimalSpec) {
   return {
      ['data/' + spec.namespace + '/loot_table/entities/' + spec.path + '.json']: json({
         type: 'minecraft:entity',
         pools: spec.loot.map(({ item, count }) => ({
            rolls: 1,
            conditions: [
               {
                  condition: 'minecraft:entity_properties',
                  entity: 'this',
                  predicate: { flags: { is_baby: false } },
               },
            ],
            entries: [
               {
                  type: 'minecraft:item',
                  name: 'minecraft:' + item,
                  functions: [{ function: 'minecraft:set_count', count }],
               },
            ],
         })),
      }),
   };
}

const swimGoal = `new class_1379(this,1.0,18) {
            /** Find an open water destination within the local navigation range. No inputs.
             * @return A water surface target or null when no route should be started.
             */
            @Override
            protected class_243 method_6302() {
               if (!Creature.this.method_5799()) return null;
               var rng = Creature.this.method_59922();
               double y = Math.floor(Creature.this.method_23318());
               for(int i=0;i<12;i++) {
                  double x = Creature.this.method_23317() + rng.method_43048(13) - 6;
                  double z = Creature.this.method_23321() + rng.method_43048(13) - 6;
                  for(int offset=0;offset>=-1;offset--) {
                     var pos=class_2338.method_49637(x,y+offset,z);
                     if(Creature.this.method_37908().method_8316(pos).method_15767(class_3486.field_15517))
                        return new class_243(x,y+offset+1,z);
                  }
               }
               return null;
            }
         }`;

/** Compose vanilla goals in priority order with optional navigation and interactions.
 * @param spec Resolved goals, food and movement settings.
 * @returns Java statements using only constant identifiers from the adapter.
 */
export function animalGoals(spec: AnimalSpec): string {
   const goals = [
      spec.swim && 'new class_1347(this)',
      spec.panic && 'new class_1374(this,1.6)',
      spec.breed && 'new class_1341(this,1.0)',
      spec.food !== 'none' &&
         `new class_1391(this,1.15,stack -> stack.method_31574(class_1802.${foods[spec.food]}),false)`,
      spec.breed && 'new class_1353(this,1.1)',
      spec.paddle && swimGoal,
      spec.wander && 'new class_1379(this,1.0,45)',
      spec.look && 'new class_1361(this,class_1657.class,8f,1f)',
   ];
   return goals
      .flatMap((goal, index) =>
         goal ? ['field_6201.method_6277(' + index + ', ' + goal + ');'] : []
      )
      .join('\n         ');
}

/** Generate a persistent, server-owned egg timer, pausing while the animal is young.
 * @param seconds Lower bound of the allowed adult interval.
 * @param animated Whether the client listens for laying events.
 * @returns Java members for one registered species or an empty string.
 */
function laying(seconds: number, animated: boolean): string {
   if (!seconds) return '';
   const ticks = seconds * 20;
   return `
      private int eggTicks = nextEgg();

      /** Choose a delay without synchronizing the flock. No inputs.
       * @return Remaining game ticks before laying.
       */
      private int nextEgg() { return ${ticks} + method_59922().method_43048(${ticks + 1}); }

      /** Update production on the logical server. No inputs or return value. */
      @Override
      public void method_6007() {
         super.method_6007();
         if (!method_37908().field_9236 && method_5805() && !method_5987() && !method_6109() && --eggTicks<=0) {
            method_5706(class_1802.field_8803);
            method_5783(class_3417.field_15219,1f,1f);
            ${animated ? 'signal(LAY);' : ''}
            eggTicks=nextEgg();
         }
      }

      /** Save the remaining interval.
       * @param tag State written with the entity.
       */
      @Override
      public void method_5652(class_2487 tag) {
         super.method_5652(tag);
         tag.method_10569("BlocksmithEggTicks",eggTicks);
      }

      /** Restore the interval when loading a saved animal.
       * @param tag State read from the world.
       */
      @Override
      public void method_5749(class_2487 tag) {
         super.method_5749(tag);
         if (tag.method_10545("BlocksmithEggTicks"))
            eggTicks=Math.max(1,tag.method_10550("BlocksmithEggTicks"));
      }`;
}

/** Hook accepted player interactions without treating a rejected feeding as a reaction.
 * @param milk Whether an adult can fill a bucket.
 * @param animated Whether the client consumes event signals.
 * @returns A native interaction override, or nothing for a static non-dairy animal.
 */
function interaction(milk: boolean, animated: boolean) {
   if (!milk && !animated) return '';
   const exchange = milk
      ? `
         if(!method_6109() && stack.method_31574(class_1802.field_8550)) {
            boolean client=method_37908().field_9236;
            if(!client) {
               player.method_6122(hand,class_5328.method_30012(stack,player,new class_1799(class_1802.field_8103)));
               method_5783(class_3417.field_14691,1f,1f);
               ${animated ? 'signal(MILK);' : ''}
            }
            return class_1269.method_29236(client);
         }`
      : '';
   return `
      /** Exchange buckets and delegate feeding to the native animal.
       * @param player Interacting player.
       * @param hand Selected hand.
       * @return Sided success for milking or the native interaction result.
       */
      @Override
      public class_1269 method_5992(class_1657 player,class_1268 hand) {
         var stack=player.method_5998(hand);
         ${exchange}
         ${animated ? 'boolean food=method_6481(stack);' : ''}
         var result=super.method_5992(player,hand);
         ${animated ? 'if(food && result.method_23665()) signal(EAT);' : ''}
         return result;
      }`;
}

/** Build native animal overrides for breeding, production and optional bucket interactions.
 * @param spec Validated rules for this species.
 * @returns Trusted members of the generated animal subclass.
 */
export function animalMethods(spec: AnimalSpec): string {
   const animated = 'bindings' in spec;
   const accepts =
      spec.breed && spec.food !== 'none'
         ? 'stack.method_31574(class_1802.' + foods[spec.food] + ')'
         : 'false';
   return `
      /** Select breeding and growth food.
       * @param stack Item offered by the player.
       * @return Whether this animal accepts it.
       */
      @Override
      public boolean method_6481(class_1799 stack) { return ${accepts}; }

      /** Supply the offspring for the native breeding lifecycle.
       * @param world Logical server world.
       * @param mate Partner chosen by the mating goal.
       * @return A new instance of the registered type, or null if disabled.
       */
      @Override
      public class_1296 method_5613(class_3218 world,class_1296 mate) {
         return ${spec.breed ? 'new Creature(TYPE,world)' : 'null'};
      }
      ${interaction(spec.milk, animated)}
      ${laying(spec.eggSeconds, animated)}`;
}
