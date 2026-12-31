import {
   type Behavior,
   type BehaviorAction,
   type BehaviorEvent,
   type BehaviorObject,
   orderedRules,
   pixels,
} from '../../../shared/behavior.ts';
import type { MotionBinding } from '../../../shared/entity-motion.ts';
import type { ModKind } from '../../../shared/mod-rules.ts';

const comparisons = { eq: '==', ne: '!=', lt: '<', lte: '<=', gt: '>', gte: '>=' };

/** Compile one validated object program without evaluating input as source.
 * @param program Checked state declarations and operations.
 * @param kind Storage instance receiving these rules.
 * @param bindings Resolved transient signals on the creature, when present.
 * @returns Java storage members, persistence helpers and typed event handlers.
 */
export function behaviorMembers(program: Behavior, kind: ModKind, bindings?: MotionBinding[]) {
   const isItem = kind === 'item';
   const texels = pixels(program);
   const fields = new Map<string, string>();
   const members: string[] = [],
      save: string[] = [],
      load: string[] = [];
   for (const object of program.objects) {
      if ((object.target.kind === 'item') !== isItem) continue;
      for (const { id, initial } of object.state) {
         const key = object.id + '.' + id;
         const name = 'field' + fields.size;
         fields.set(key, name);
         const flag = typeof initial === 'boolean';
         members.push('private ' + (flag ? 'boolean' : 'int') + ' ' + name + '=' + initial + ';');
         save.push('tag.method_10569("' + key + '",' + name + (flag ? '?1:0' : '') + ');');
         const read = 'tag.method_10550("' + key + '")';
         load.push(
            'if(tag.method_10545("' +
               key +
               '")) ' +
               name +
               '=' +
               (flag ? read + '!=0' : 'Math.clamp(' + read + ',-1000000,1000000)') +
               ';'
         );
      }
      if (object.target.kind === 'pixel') {
         const bit = 1 << texels.findIndex((p) => p.id === object.id);
         const key = object.id + '.painted';
         save.push('tag.method_10569("' + key + '", (paint & ' + bit + ')==0?0:1);');
         load.push('if(tag.method_10550("' + key + '")!=0) paint|=' + bit + ';');
      }
   }

   /** Return an intermediary registry lookup for a checked vanilla item.
    * @param id Namespaced vanilla ID from the version catalog.
    * @returns Java expression resolving an item by identifier.
    */
   function item(id: string) {
      return (
         '(class_1792)class_7923.field_41178.method_10223(class_2960.method_60655("minecraft","' +
         id.slice(10) +
         '"))'
      );
   }

   /** Emit a guarded mutation or native gameplay call.
    * @param a One schema-checked instruction.
    * @param owner Local identifier for field lookup.
    * @param bit Stable bit for the addressed pixel.
    * @returns Java statement using only validated constants.
    */
   function action(a: BehaviorAction, owner: string, bit: number) {
      const field = 'state' in a ? fields.get(owner + '.' + a.state) : undefined;
      switch (a.op) {
         case 'set':
            return field + '=' + a.value + ';';
         case 'add':
            return field + '=Math.clamp(' + field + '+(' + a.value + '),-1000000,1000000);';
         case 'targetNearest':
            return (
               'focus(method_37908().method_18459(method_23317(),method_23318(),method_23321(),' +
               a.radius +
               'd,true));'
            );
         case 'clearTarget':
            return 'focus(null);';
         case 'navigate':
            return 'if(focus!=null)method_5942().method_6335(focus,' + a.speed + 'd);';
         case 'damage':
            return (
               'if(focus!=null)focus.method_5643(method_48923().method_48812(this),' +
               a.amount +
               'f);'
            );
         case 'signal':
            return (
               'signal(' +
               bindings?.find((b) => b.eventId === a.eventId)?.trigger.toUpperCase() +
               ');'
            );
         case 'heal':
            return 'player.method_6025(' + a.amount + 'f);';
         case 'insert':
            return 'insert(held(player),' + item(a.item) + ',' + (a.capacity ?? 1) + ');';
         case 'drop':
            return (
               'class_2248.method_9577(method_10997(),method_11016().method_10069(' +
               a.offset.join(',') +
               '),new class_1799(' +
               item(a.item) +
               '));'
            );
         case 'consume':
            return 'if(slot().method_31574(' + item(a.item) + ')) slot().method_7934(1);';
         case 'store':
            return 'if(slot().method_7960()) put(new class_1799(' + item(a.item) + '));';
         case 'take':
            return 'if(held(player).method_7960() && !slot().method_7960()){player.method_6122(class_1268.field_5808,slot());put(class_1799.field_8037);}';
         case 'paint':
            return a.enabled ? 'paint|=' + bit + ';' : 'paint&=~' + bit + ';';
      }
   }

   /** Emit a predicate over typed instance or event data.
    * @param object Owner of local fields and optional UV address.
    * @param c Validated condition.
    * @param bit Pixel mask for this target.
    * @returns Side-effect-free Java expression.
    */
   function condition(
      object: BehaviorObject,
      c: BehaviorObject['rules'][number]['when'][number],
      bit: number
   ) {
      const data: Record<string, string> = {
         target: '(focus!=null)',
         visible: '(focus!=null && method_6057(focus))',
         distance: 'method_5739(focus)',
         selected: 'selected',
         slotCount: 'slot().method_7947()',
         heldCount: 'held(player).method_7947()',
         painted: '((paint & ' + bit + ')!=0)',
         hit: '((pixel & ' + (1 << program.objects.indexOf(object)) + ')!=0)',
      };
      if (typeof c.value === 'string') {
         const stack = c.data === 'slot' ? 'slot()' : 'held(player)';
         return (
            (c.op === 'ne' ? '!' : '') +
            stack +
            (c.value === 'empty' ? '.method_7960()' : '.method_31574(' + item(c.value) + ')')
         );
      }
      const left = c.data.startsWith('state.')
         ? fields.get(object.id + '.' + c.data.slice(6))
         : data[c.data];
      return (
         '(' +
         (c.data === 'distance' ? 'focus!=null && ' : '') +
         left +
         comparisons[c.op] +
         c.value +
         ')'
      );
   }
   const handlers: Record<BehaviorEvent, string[]> = {
      tick: [],
      use: [],
      hurt: [],
      inventoryTick: [],
   };
   for (const { object, rule } of orderedRules(program)) {
      if ((object.target.kind === 'item') !== isItem) continue;
      const bit = 1 << texels.findIndex((p) => p.id === object.id);
      const guard = rule.when.map((c) => condition(object, c, bit)).join(' && ') || 'true';
      const body = rule.actions.map((a) => action(a, object.id, bit)).join('\n');
      handlers[rule.event].push('if(' + guard + '){ran=true;' + body + '}');
   }
   const events: BehaviorEvent[] = isItem
      ? ['inventoryTick']
      : kind === 'entity'
        ? ['tick', 'use', 'hurt']
        : ['tick', 'use'];
   const methods = events.map((event) => {
      const params =
         event === 'use'
            ? 'class_1657 player,int pixel'
            : isItem
              ? 'class_1657 player,boolean selected'
              : '';
      const docs = params
         ? '@param player Interacting player or carrier.\n * ' +
           (isItem
              ? '@param selected Whether the stack is selected.'
              : '@param pixel Contact mask, unused by entities.')
         : 'No inputs.';
      return `/** Dispatch ${event} in rule order.
       * ${docs}
       * @return Whether any rule matched.
       */
      private boolean fire${event[0].toUpperCase() + event.slice(1)}(${params}){
         ${kind === 'entity' ? 'checkFocus();' : ''}
         boolean ran=false;
         ${handlers[event].join('\n')}
         return ran;
      }`;
   });
   return `
      ${members.join('\n')}
      ${isItem ? '' : 'private int paint;'}
      /** Write local state to an isolated compound. No inputs.
       * @return Serializable state including active color switches.
       */
      private class_2487 saveRules(){
         var tag=new class_2487();
         ${save.join('\n')}
         return tag;
      }
      /** Restore known fields by stable key.
       * @param tag Persistent instance values.
       */
      private void loadRules(class_2487 tag){
         ${isItem ? '' : 'paint=0;'}
         ${load.join('\n')}
      }
      ${methods.join('\n')}`;
}

export const heldStack = `
   /** Inspect the current hand after earlier actions.
    * @param player Interacting player.
    * @return Live main-hand stack.
    */
   private static class_1799 held(class_1657 player){return player.method_5998(class_1268.field_5808);}`;

/** Emit a registered item, optionally placeable, with per-stack state in vanilla custom data.
 * @param program Behavior declarations including an inventory target.
 * @param placeable Whether this is the block's registration item.
 * @returns Nested Java class for the registered item.
 */
export function inventoryItem(program: Behavior, placeable: boolean) {
   return `
   private static final class Memory{
      ${behaviorMembers(program, 'item')}
   }
   private static final class Carried extends ${placeable ? 'class_1747' : 'class_1792'} {
      /** Configure a single independently stateful item. ${placeable ? '\n       * @param block Block placed by this item.' : 'No inputs.'}
       */
      Carried(${placeable ? 'class_2248 block' : ''}){
         super(${placeable ? 'block,' : ''}new class_1792$class_1793().method_7889(1));
      }
      /** Advance only the server's copy of a player's item.
       * @param stack Registered inventory stack.
       * @param world Active world.
       * @param carrier Owner entity.
       * @param slot Inventory position.
       * @param selected Whether the player holds this slot.
       */
      @Override public void method_7888(class_1799 stack,class_1937 world,class_1297 carrier,int slot,boolean selected){
         super.method_7888(stack,world,carrier,slot,selected);
         if(world.field_9236 || !(carrier instanceof class_1657 player))return;
         var key=class_9334.field_49628;
         var data=((class_9279)stack.method_57825(key,class_9279.field_49302)).method_57461().method_10562("Blocksmith");
         var memory=new Memory();
         memory.loadRules(data);
         if(memory.fireInventoryTick(player,selected)){
            var next=memory.saveRules();
            if(!next.equals(data)) class_9279.method_57452(key,stack,tag->tag.method_10566("Blocksmith",next));
         }
      }
   }`;
}
