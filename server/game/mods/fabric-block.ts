import { type Behavior, pixels } from '../../../shared/behavior.ts';
import { blockContact, blockOwner } from '../../../shared/block-contact.ts';
import type { Cuboid } from '../../../shared/cuboids.ts';
import type { BlockMesh } from './block-mesh.ts';
import { behaviorMembers, heldStack } from './fabric-behavior.ts';

export const blockApi = {
   'net.fabricmc.fabric.api.object.builder.v1.block.entity': {
      FabricBlockEntityTypeBuilder: `class FabricBlockEntityTypeBuilder {
         public interface Factory {net.minecraft.class_2586 create(net.minecraft.class_2338 pos,net.minecraft.class_2680 state);}
         public static native FabricBlockEntityTypeBuilder create(Factory factory,net.minecraft.class_2248... blocks);
         public native net.minecraft.class_2591 build();
      }`,
   },
};
export const blockTypes = {
   class_1309: 'class class_1309 {}',
   class_1922: 'interface class_1922 {}',
   class_265: 'class class_265 {}',
   class_259: `class class_259 {
      public static native class_265 method_1073();
      public static native class_265 method_1084(class_265 first,class_265 second);
   }`,
   class_3726:
      'interface class_3726 {static class_3726 method_16194(){throw new AssertionError();}}',
   class_1750:
      'class class_1750 {public native class_2338 method_8037(); public native class_1937 method_8045();}',
   class_1268: 'class class_1268 {public static class_1268 field_5808;}',
   class_1297: 'class class_1297 {}',
   class_1657: `class class_1657 extends class_1297 {
      public native class_1799 method_5998(class_1268 hand);
      public native void method_6122(class_1268 hand,class_1799 stack);
      public native void method_6025(float amount);
   }`,
   class_1937: `class class_1937 {
      public boolean field_9236;
      public native class_2680 method_8320(class_2338 pos);
      public native boolean method_24794(class_2338 pos);
      public native boolean method_22347(class_2338 pos);
      public native boolean method_8628(class_2680 state,class_2338 pos,class_3726 context);
      public native boolean method_8650(class_2338 pos,boolean moved);
      public native class_2586 method_8321(class_2338 pos);
      public native boolean method_8501(class_2338 pos,class_2680 state);
   }`,
   class_1792$class_1793:
      'class class_1792$class_1793 {public native class_1792$class_1793 method_7889(int count);}',
   class_1792: `class class_1792 implements class_1935 {
      public class_1792(class_1792$class_1793 settings){}
      public native void method_7888(class_1799 stack,class_1937 world,class_1297 entity,int slot,boolean selected);
   }`,
   class_1747: `class class_1747 extends class_1792 {
      public class_1747(class_2248 block,class_1792$class_1793 settings){super(settings);}
   }`,
   class_9331: 'class class_9331 {}',
   class_9334: 'class class_9334 {public static class_9331 field_49628;}',
   class_9279: `class class_9279 {
      public static class_9279 field_49302;
      public static native void method_57452(class_9331 key,class_1799 stack,java.util.function.Consumer<class_2487> edit);
      public native class_2487 method_57461();
   }`,
   class_1799: `class class_1799 {
      public class_1799(class_1935 item){}
      public static class_1799 field_8037;
      public native boolean method_7960();
      public native int method_7947();
      public native int method_7914();
      public native void method_7934(int count);
      public native void method_7933(int count);
      public static native boolean method_31577(class_1799 a,class_1799 b);
      public native boolean method_31574(class_1792 item);
      public native class_1799 method_7971(int count);
      public native Object method_57825(class_9331 key,Object fallback);
      public native class_2520 method_57375(class_7225$class_7874 lookup);
      public static native class_1799 method_57359(class_7225$class_7874 lookup,class_2487 tag);
   }`,
   class_1277: `class class_1277 {
      public class_1277(int size){}
      public native class_1799 method_5438(int index);
      public native void method_5447(int index,class_1799 stack);
   }`,
   class_2338:
      'class class_2338 {public native class_2338 method_10069(int x,int y,int z);public native class_2338 method_10086(int levels);public native int method_10263();public native int method_10264();public native int method_10260();}',
   class_2350: 'class class_2350 {public native int method_10146();}',
   class_243: 'class class_243 {public double field_1352,field_1351,field_1350;}',
   class_3965:
      'class class_3965 {public native class_2350 method_17780();public native class_243 method_17784();}',
   class_9062: 'class class_9062 {public static native class_9062 method_55644(boolean client);}',
   class_7225$class_7874: 'interface class_7225$class_7874 {}',
   class_2591: 'class class_2591 {}',
   class_2586: `class class_2586 {
      public class_2586(class_2591 type,class_2338 pos,class_2680 state){}
      public native void method_5431();
      public native class_1937 method_10997();
      public native class_2338 method_11016();
      protected native void method_11007(class_2487 tag,class_7225$class_7874 lookup);
      protected native void method_11014(class_2487 tag,class_7225$class_7874 lookup);
   }`,
   class_5558:
      'interface class_5558 {void tick(class_1937 world,class_2338 pos,class_2680 state,class_2586 entity);}',
   class_2343: `interface class_2343 {
      class_2586 method_10123(class_2338 pos,class_2680 state);
      class_5558 method_31645(class_1937 world,class_2680 state,class_2591 type);
   }`,
   class_2769: 'class class_2769 {}',
   class_2758:
      'class class_2758 extends class_2769 {public static native class_2758 method_11867(String name,int low,int high);}',
   class_2689$class_2690:
      'class class_2689$class_2690 {public native class_2689$class_2690 method_11667(class_2769... properties);}',
   class_2680: `class class_2680 {
      public native class_2248 method_26204();
      public native Object method_11657(class_2769 key,Comparable value);
      public native Comparable method_11654(class_2769 key);
   }`,
   class_2248: `class class_2248 implements class_1935 {
      public class_2248(class_4970$class_2251 settings){}
      public static native class_265 method_9541(double x,double y,double z,double x2,double y2,double z2);
      protected native class_265 method_9530(class_2680 state,class_1922 world,class_2338 pos,class_3726 context);
      protected native class_265 method_9549(class_2680 state,class_1922 world,class_2338 pos,class_3726 context);
      public native class_2680 method_9605(class_1750 context);
      public native void method_9567(class_1937 world,class_2338 pos,class_2680 state,class_1309 placer,class_1799 stack);
      protected native void method_9515(class_2689$class_2690 builder);
      protected native class_9062 method_55765(class_1799 stack,class_2680 state,class_1937 world,class_2338 pos,class_1657 player,class_1268 hand,class_3965 hit);
      protected native void method_9536(class_2680 state,class_1937 world,class_2338 pos,class_2680 next,boolean moved);
      public static native void method_9577(class_1937 world,class_2338 pos,class_1799 stack);
   }`,
};

export const registerTile = `
   TYPE=net.fabricmc.fabric.api.object.builder.v1.block.entity.FabricBlockEntityTypeBuilder.create(Tile::new,block).build();
   class_2378.method_10230(class_7923.field_41181,id,TYPE);`;

/** Construct cached native shapes from the same fragments as the block models.
 * @param shape Exported sections in local pixel coordinates.
 * @returns Java geometry callbacks and placement guards for the generated block.
 */
function shapeMembers(shape: BlockMesh) {
   const { sections } = shape;
   const multi = sections.length > 1;
   const shapes = sections.map((section, i) =>
      section
         .map(
            ({ from, to }) =>
               'SHAPES[' +
               i +
               ']=class_259.method_1084(SHAPES[' +
               i +
               '],method_9541(' +
               [...from, ...to].join(',') +
               '));'
         )
         .join('\n')
   );
   return `
      private static final class_265[] SHAPES=new class_265[${sections.length}];
      static {
         java.util.Arrays.fill(SHAPES,class_259.method_1073());
         ${shapes.join('\n')}
      }
      /** Return the visible selection shape for this section.
       * @param state Section and texture values.
       * @param world Block view.
       * @param pos Cell position.
       * @param context Selection context.
       * @return Solid prism union only.
       */
      @Override protected class_265 method_9530(class_2680 state,class_1922 world,class_2338 pos,class_3726 context){
         return SHAPES[level(state)];
      }
      /** Collide against the same geometry as selection.
       * @param state Section and texture values.
       * @param world Block view.
       * @param pos Cell position.
       * @param context Collision context.
       * @return Cached cell shape.
       */
      @Override protected class_265 method_9549(class_2680 state,class_1922 world,class_2338 pos,class_3726 context){
         return SHAPES[level(state)];
      }
      ${
         multi
            ? `
      /** Check every upper position before consuming an item or writing a cell.
       * @param context Item placement context.
       * @return Base state or null for a blocked column.
       */
      @Override public class_2680 method_9605(class_1750 context){
         var state=super.method_9605(context);
         if(state==null)return null;
         var world=context.method_8045();
         for(int i=1;i<SHAPES.length;i++){
            var pos=context.method_8037().method_10086(i);
            if(!world.method_24794(pos) || !world.method_22347(pos) ||
               !world.method_8628((class_2680)state.method_11657(SECTION,i),pos,class_3726.method_16194()))return null;
         }
         return state;
      }
      /** Place each upper section from the single registration item.
       * @param world Active level.
       * @param pos Base position.
       * @param state Placed base.
       * @param placer Placing actor.
       * @param stack Item being placed.
       */
      @Override public void method_9567(class_1937 world,class_2338 pos,class_2680 state,class_1309 placer,class_1799 stack){
         super.method_9567(world,pos,state,placer,stack);
         if(world.field_9236)return;
         for(int i=1;i<SHAPES.length;i++){
            var upper=pos.method_10086(i);
            if(!world.method_22347(upper)||!world.method_8501(upper,(class_2680)state.method_11657(SECTION,i))){
               world.method_8650(pos,false);
               method_9577(world,pos,new class_1799(this));
               return;
            }
         }
      }`
            : ''
      }
   `;
}

/** Compile face and part tests for the actual point returned by the native outline raycast.
 * @param program Local state owners in mask order.
 * @param shape Optional column geometry. Full cubes retain the original texture pipeline.
 * @returns A Java selector that can match a part and one of its pixels together.
 */
function hitSelector(program: Behavior, shape?: BlockMesh) {
   const boxes: Cuboid[] = shape?.boxes ?? [{ at: [0, 0, 0], size: [16, 16, 16], color: '' }];
   const checks: string[] = [];
   for (const [i, { target }] of program.objects.entries()) {
      if (target.kind === 'pixel') {
         const contact = blockContact(boxes, target);
         if (!contact) continue;
         const [x, y, z] = contact.voxel;
         const side = ['down', 'up', 'north', 'south', 'west', 'east'].indexOf(target.face);
         checks.push(`if(side==${side} && x==${x} && y==${y} && z==${z}) mask|=${1 << i};`);
      }
      if (target.kind === 'part')
         for (const box of boxes) {
            if (blockOwner(box, shape?.structure) !== target.partId) continue;
            const inside = box.at.map(
               (n, j) => `${'xyz'[j]}>=${n} && ${'xyz'[j]}<${n + box.size[j]}`
            );
            checks.push('if(' + inside.join(' && ') + ')mask|=' + (1 << i) + ';');
         }
   }
   return `
      /** Resolve parent contact in model coordinates, moving just inside the struck face.
       * @param pos Shared base position.
       * @param hit Native block hit.
       * @return Mask of all directly struck objects.
       */
      private static int address(class_2338 pos,class_3965 hit){
         var point=hit.method_17784();
         int side=hit.method_17780().method_10146();
         int x=(int)Math.floor((point.field_1352-pos.method_10263())*16+(side==4?0.0001:side==5?-0.0001:0));
         int y=(int)Math.floor((point.field_1351-pos.method_10264())*16+(side==0?0.0001:side==1?-0.0001:0));
         int z=(int)Math.floor((point.field_1350-pos.method_10260())*16+(side==2?0.0001:side==3?-0.0001:0));
         int mask=0;
         ${checks.join('\n')}
         return mask;
      }`;
}

/** Generate one server-owned inventory and state machine per placed block.
 * @param program Validated rules and texture switches.
 * @param shape Optional native column and matching model data.
 * @returns Nested Java types for placement, ticking, player use and save/load.
 */
export function blockMembers(program: Behavior, shape?: BlockMesh) {
   const levels = shape?.sections.length ?? 1;
   const multi = levels > 1;
   const use = program.objects.some((o) => o.rules.some((r) => r.event === 'use'));
   const ticks = program.objects.some((o) => o.rules.some((r) => r.event === 'tick'));
   const limit = (1 << pixels(program).length) - 1;
   return `
   private static class_2591 TYPE;
   ${limit ? 'private static final class_2758 COLOR=class_2758.method_11867("paint",0,' + limit + ');' : ''}
   ${multi ? 'private static final class_2758 SECTION=class_2758.method_11867("section",0,' + (levels - 1) + ');' : ''}
   /** Resolve the vertical offset of a placed cell.
    * @param state Current state.
    * @return Zero at the shared base.
    */
   private static int level(class_2680 state){return ${multi ? '(Integer)state.method_11654(SECTION)' : '0'};}
   private static final class Reactive extends class_2248 implements class_2343 {
      /** Initialize a placeable block.
       * @param settings Material and light properties.
       */
      Reactive(class_4970$class_2251 settings){super(settings);}
      ${shape ? shapeMembers(shape) : ''}
      ${
         limit || multi
            ? `/** Include the section index and texture mask when applicable.
       * @param builder Vanilla state definition.
       */
      @Override protected void method_9515(class_2689$class_2690 builder){builder.method_11667(${[...(multi ? ['SECTION'] : []), ...(limit ? ['COLOR'] : [])].join(',')});}`
            : ''
      }
      /** Create a new instance.
       * @param pos World position.
       * @param state Current block state.
       * @return Empty persistent tile at the base or null above.
       */
      @Override public class_2586 method_10123(class_2338 pos,class_2680 state){return level(state)==0?new Tile(pos,state):null;}
      /** Tick loaded instances on the logical server.
       * @param world Owning level.
       * @param state Current state.
       * @param type Requested tile type.
       * @return Server ticker or null.
       */
      @Override public class_5558 method_31645(class_1937 world,class_2680 state,class_2591 type){
         return ${
            ticks
               ? `world.field_9236 || level(state)!=0 || type!=TYPE ? null : (w,p,s,entity)->{
            Tile tile=(Tile)entity;
            if(tile.fireTick())tile.commit(w,p,s);
         }`
               : 'null'
         };
      }
      ${
         use
            ? `${hitSelector(program, shape)}
      /** Dispatch the main hand once on the server.
       * @param stack Offered stack.
       * @param state Current block state.
       * @param world Level.
       * @param pos Block position.
       * @param player Interacting player.
       * @param hand Interaction hand.
       * @param hit Ray intersection.
       * @return Sided interaction response.
       */
      @Override protected class_9062 method_55765(class_1799 stack,class_2680 state,class_1937 world,class_2338 pos,class_1657 player,class_1268 hand,class_3965 hit){
         if(!world.field_9236 && hand==class_1268.field_5808){
            var base=pos.method_10086(-level(state));
            if(world.method_8321(base) instanceof Tile tile && tile.fireUse(player,address(base,hit)))
               tile.commit(world,base,world.method_8320(base));
         }
         return class_9062.method_55644(world.field_9236);
      }`
            : ''
      }
      /** Release stored items only when the block itself is removed.
       * @param state Old state.
       * @param world Level.
       * @param pos Block position.
       * @param next Replacement state.
       * @param moved Piston flag.
       */
      @Override protected void method_9536(class_2680 state,class_1937 world,class_2338 pos,class_2680 next,boolean moved){
         if(!world.field_9236 && next.method_26204()!=this){
            if(world.method_8321(pos) instanceof Tile tile && !tile.slot().method_7960())method_9577(world,pos,tile.slot());
            ${
               multi
                  ? `
            int offset=level(state);
            var base=pos.method_10086(-offset);
            for(int i=0;i<(offset==0?SHAPES.length:1);i++){
               if(i==offset)continue;
               var other=base.method_10086(i);
               var current=world.method_8320(other);
               if(current.method_26204()==this && level(current)==i)world.method_8650(other,false);
            }`
                  : ''
            }
         }
         super.method_9536(state,world,pos,next,moved);
      }
   }

   private static final class Tile extends class_2586 {
      private final class_1277 inventory=new class_1277(1);
      /** Open a fresh slot.
       * @param pos Block position.
       * @param state Current block state.
       */
      Tile(class_2338 pos,class_2680 state){super(TYPE,pos,state);}
      /** Read the inventory. No inputs.
       * @return Live stack or empty.
       */
      private class_1799 slot(){return inventory.method_5438(0);}
      /** Replace the slot contents.
       * @param stack Stored stack or empty.
       */
      private void put(class_1799 stack){inventory.method_5447(0,stack);}
      /** Fill compatible stock without exceeding either limit.
       * @param hand Live held stack.
       * @param item Required input.
       * @param limit Authored capacity.
       */
      private void insert(class_1799 hand,class_1792 item,int limit){
         var stored=slot();
         if(!hand.method_31574(item)||(!stored.method_7960()&&!class_1799.method_31577(stored,hand)))return;
         int count=Math.min(hand.method_7947(),Math.min(limit,hand.method_7914())-stored.method_7947());
         if(count<=0)return;
         if(stored.method_7960())put(hand.method_7971(count));
         else {hand.method_7934(count);stored.method_7933(count);}
      }
      ${heldStack}
      ${behaviorMembers(program, 'block')}
      /** Commit all actions in this dispatch together.
       * @param world Server level.
       * @param pos Block position.
       * @param state Prior visible state.
       */
      private void commit(class_1937 world,class_2338 pos,class_2680 state){
         method_5431();
         ${
            limit
               ? `if((Integer)state.method_11654(COLOR)!=paint){
            for(int i=0;i<${levels};i++){
               var cell=pos.method_10086(i);
               var old=world.method_8320(cell);
               if(old.method_26204()==state.method_26204() && level(old)==i)
                  world.method_8501(cell,(class_2680)old.method_11657(COLOR,paint));
            }
         }`
               : ''
         }
      }
      /** Save both inventory and local state.
       * @param tag Chunk data.
       * @param lookup Registry lookup for item components.
       */
      @Override protected void method_11007(class_2487 tag,class_7225$class_7874 lookup){
         super.method_11007(tag,lookup);
         tag.method_10566("Blocksmith",saveRules());
         tag.method_10566("Slot",slot().method_57375(lookup));
      }
      /** Restore one world snapshot without replaying actions.
       * @param tag Saved data.
       * @param lookup Item registry lookup.
       */
      @Override protected void method_11014(class_2487 tag,class_7225$class_7874 lookup){
         super.method_11014(tag,lookup);
         loadRules(tag.method_10562("Blocksmith"));
         put(class_1799.method_57359(lookup,tag.method_10562("Slot")));
      }
   }`;
}
