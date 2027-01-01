import type { AnimalBehavior } from '../../../shared/animal-behavior.ts';
import { pixels } from '../../../shared/behavior.ts';
import type { AnimalSpec, EntitySpec } from '../../../shared/mod-rules.ts';
import { behaviorMembers, heldStack } from './fabric-behavior.ts';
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
 * @param reactive Whether tick and persistence also serve authored rules.
 * @returns Java members for one registered species or an empty string.
 */
function laying(seconds: number, animated: boolean, reactive: boolean): string {
   if (!seconds && !reactive) return '';
   const ticks = seconds * 20;
   return `
      ${
         seconds
            ? `private int eggTicks = nextEgg();

      /** Choose a delay without synchronizing the flock. No inputs.
       * @return Remaining game ticks before laying.
       */
      private int nextEgg() { return ${ticks} + method_59922().method_43048(${ticks + 1}); }`
            : ''
      }

      /** Update production on the logical server. No inputs or return value. */
      @Override
      public void method_6007() {
         super.method_6007();
         if (method_37908().field_9236 || !method_5805() || method_5987())return;
         ${reactive ? 'if(fireTick())syncPaint();' : ''}
         ${
            seconds
               ? `if (!method_6109() && --eggTicks<=0) {
            method_5706(class_1802.field_8803);
            method_5783(class_3417.field_15219,1f,1f);
            ${animated ? 'signal(LAY);' : ''}
            eggTicks=nextEgg();
         }`
               : ''
         }
      }

      /** Save the remaining interval.
       * @param tag State written with the entity.
       */
      @Override
      public void method_5652(class_2487 tag) {
         super.method_5652(tag);
         ${seconds ? 'tag.method_10569("BlocksmithEggTicks",eggTicks);' : ''}
         ${reactive ? 'tag.method_10566("Blocksmith",saveRules());' : ''}
      }

      /** Restore the interval when loading a saved animal.
       * @param tag State read from the world.
       */
      @Override
      public void method_5749(class_2487 tag) {
         super.method_5749(tag);
         ${
            seconds
               ? `if (tag.method_10545("BlocksmithEggTicks"))
            eggTicks=Math.max(1,tag.method_10550("BlocksmithEggTicks"));`
               : ''
         }
         ${reactive ? 'loadRules(tag.method_10562("Blocksmith"));syncPaint();' : ''}
      }`;
}

/** Hook accepted player interactions without treating a rejected feeding as a reaction.
 * @param milk Whether an adult can fill a bucket.
 * @param animated Whether the client consumes event signals.
 * @param reactive Whether main hand uses also dispatch authored rules.
 * @returns A native interaction override, or nothing for a static non-dairy animal.
 */
function interaction(milk: boolean, animated: boolean, reactive: boolean) {
   if (!milk && !animated && !reactive) return '';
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
         ${reactive ? 'if(hand==class_1268.field_5808 && !method_37908().field_9236 && fireUse(player,-1))syncPaint();' : ''}
         var stack=player.method_5998(hand);
         ${exchange}
         ${animated ? 'boolean food=method_6481(stack);' : ''}
         var result=super.method_5992(player,hand);
         ${animated ? 'if(food && result.method_23665()) signal(EAT);' : ''}
         return result;
      }`;
}

/** Bind the shared rules to native target selection, damage events and synchronized appearance.
 * @param spec Creature with a validated v4 program.
 * @returns Server-side members with a client-readable texture index.
 */
function creatureRules(spec: Extract<EntitySpec, { behavior: unknown }>) {
   const visual = pixels(spec.behavior).length > 0;
   return `
      ${heldStack}
      ${behaviorMembers(spec.behavior, 'entity', spec.bindings)}
      private class_1657 focus;

      /** Switch the native target and cancel stale paths.
       * @param player New valid player or null to disengage.
       */
      private void focus(class_1657 player){
         if(focus!=player)method_5942().method_6340();
         focus=player;
         method_5980(player);
      }
      /** Release departed, dead or ineligible players. No inputs or return value. */
      private void checkFocus(){
         if(focus!=null && (!focus.method_5805() || focus.method_31481() || focus.method_7337() || focus.method_7325() || focus.method_37908()!=method_37908())) focus(null);
      }
      /** Observe damage accepted by the superclass.
       * @param source Damage cause.
       * @param amount Incoming hit strength.
       * @return Vanilla acceptance result.
       */
      @Override public boolean method_5643(class_1282 source,float amount){
         boolean accepted=super.method_5643(source,amount);
         if(accepted && !method_37908().field_9236 && fireHurt())syncPaint();
         return accepted;
      }
      ${
         visual
            ? `
      private static final class_2940 COLOR=class_2945.method_12791(Creature.class,class_2943.field_13327);
      /** Include the texture mask in spawn and change packets.
       * @param builder Vanilla tracker definition.
       */
      @Override protected void method_5693(class_2945$class_9222 builder){
         super.method_5693(builder);
         builder.method_56912(COLOR,0);
      }
      /** Read this entity's texture selection. No inputs.
       * @return Synchronized texture index.
       */
      int color(){return (Integer)method_5841().method_12789(COLOR);}
      `
            : ''
      }
      /** Publish visual changes to tracking players. No inputs or return value. */
      private void syncPaint(){${visual ? 'method_5841().method_12778(COLOR,paint);' : ''}}
   `;
}

/** Build native animal overrides for breeding, production and optional bucket interactions.
 * @param spec Validated rules for this species.
 * @returns Trusted members of the generated animal subclass.
 */
export function animalMethods(spec: Extract<EntitySpec, AnimalSpec>): string {
   const animated = 'bindings' in spec && !!spec.bindings;
   const reactive = 'behavior' in spec;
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
      ${interaction(spec.milk, animated, reactive)}
      ${laying(spec.eggSeconds, animated, reactive)}
      ${reactive ? creatureRules(spec) : ''}`;
}
