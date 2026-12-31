import { type Behavior, pixels } from '../../../shared/behavior.ts';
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
   class_1268: 'class class_1268 {public static class_1268 field_5808;}',
   class_1297: 'class class_1297 {}',
   class_1657: `class class_1657 extends class_1297 {
      public native class_1799 method_5998(class_1268 hand);
      public native void method_6122(class_1268 hand,class_1799 stack);
      public native void method_6025(float amount);
   }`,
   class_1937: `class class_1937 {
      public boolean field_9236;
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
      'class class_2338 {public native int method_10263();public native int method_10264();public native int method_10260();}',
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
   class_2248: `class class_2248 {
      public class_2248(class_4970$class_2251 settings){}
      protected native void method_9515(class_2689$class_2690 builder);
      protected native class_9062 method_55765(class_1799 stack,class_2680 state,class_1937 world,class_2338 pos,class_1657 player,class_1268 hand,class_3965 hit);
      protected native void method_9536(class_2680 state,class_1937 world,class_2338 pos,class_2680 next,boolean moved);
      public static native void method_9577(class_1937 world,class_2338 pos,class_1799 stack);
   }`,
};

export const registerTile = `
   TYPE=net.fabricmc.fabric.api.object.builder.v1.block.entity.FabricBlockEntityTypeBuilder.create(Tile::new,block).build();
   class_2378.method_10230(class_7923.field_41181,id,TYPE);`;

/** Generate one server-owned inventory and state machine per placed block.
 * @param program Validated rules and texture switches.
 * @returns Nested Java types for placement, ticking, player use and save/load.
 */
export function blockMembers(program: Behavior) {
   const limit = (1 << pixels(program).length) - 1;
   return `
   private static class_2591 TYPE;
   ${limit ? 'private static final class_2758 COLOR=class_2758.method_11867("paint",0,' + limit + ');' : ''}
   private static final class Reactive extends class_2248 implements class_2343 {
      /** Initialize a placeable block.
       * @param settings Material and light properties.
       */
      Reactive(class_4970$class_2251 settings){super(settings);}
      ${
         limit
            ? `/** Include the texture mask in synchronized block state.
       * @param builder Vanilla state definition.
       */
      @Override protected void method_9515(class_2689$class_2690 builder){builder.method_11667(COLOR);}`
            : ''
      }
      /** Create a new instance.
       * @param pos World position.
       * @param state Current block state.
       * @return Empty persistent tile.
       */
      @Override public class_2586 method_10123(class_2338 pos,class_2680 state){return new Tile(pos,state);}
      /** Tick loaded instances on the logical server.
       * @param world Owning level.
       * @param state Current state.
       * @param type Requested tile type.
       * @return Server ticker or null.
       */
      @Override public class_5558 method_31645(class_1937 world,class_2680 state,class_2591 type){
         return world.field_9236 || type!=TYPE ? null : (w,p,s,entity)->{
            Tile tile=(Tile)entity;
            if(tile.fireTick())tile.commit(w,p,s);
         };
      }
      /** Convert a relative coordinate into one of sixteen columns.
       * @param value Position on a unit face.
       * @return Bounded cell index.
       */
      private static int cell(double value){return Math.clamp((int)Math.floor(value*16),0,15);}
      /** Resolve a full-cube hit using the same outer orientation as the painted face.
       * @param pos Block origin.
       * @param hit Ray intersection supplied by Minecraft.
       * @return Packed side, row and column.
       */
      private static int address(class_2338 pos,class_3965 hit){
         var point=hit.method_17784();
         double x=point.field_1352-pos.method_10263(),y=point.field_1351-pos.method_10264(),z=point.field_1350-pos.method_10260();
         int side=hit.method_17780().method_10146();
         int u=cell(switch(side){case 2->1-x;case 4->z;case 5->1-z;default->x;});
         int v=cell(switch(side){case 0->1-z;case 1->z;default->1-y;});
         return side*256+v*16+u;
      }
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
         if(!world.field_9236 && hand==class_1268.field_5808 && world.method_8321(pos) instanceof Tile tile && tile.fireUse(player,address(pos,hit)))tile.commit(world,pos,state);
         return class_9062.method_55644(world.field_9236);
      }
      /** Release stored items only when the block itself is removed.
       * @param state Old state.
       * @param world Level.
       * @param pos Block position.
       * @param next Replacement state.
       * @param moved Piston flag.
       */
      @Override protected void method_9536(class_2680 state,class_1937 world,class_2338 pos,class_2680 next,boolean moved){
         if(!world.field_9236 && next.method_26204()!=this && world.method_8321(pos) instanceof Tile tile && !tile.slot().method_7960())
            method_9577(world,pos,tile.slot());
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
       * @param stack One item or empty.
       */
      private void put(class_1799 stack){inventory.method_5447(0,stack);}
      ${heldStack}
      ${behaviorMembers(program, 'block')}
      /** Commit all actions in this dispatch together.
       * @param world Server level.
       * @param pos Block position.
       * @param state Prior visible state.
       */
      private void commit(class_1937 world,class_2338 pos,class_2680 state){
         method_5431();
         ${limit ? 'if((Integer)state.method_11654(COLOR)!=paint)world.method_8501(pos,(class_2680)state.method_11657(COLOR,paint));' : ''}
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
