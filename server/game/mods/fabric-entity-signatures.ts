export const entityIntermediary1211 = {
   class_1299: 'class class_1299 {}',
   class_1299$class_4049: `interface class_1299$class_4049 {
      class_1297 create(class_1299 type, class_1937 world);
   }`,
   class_1299$class_1300: `class class_1299$class_1300 {
      public static native class_1299$class_1300 method_5903(class_1299$class_4049 factory, class_1311 group);
      public native class_1299$class_1300 method_17687(float width, float height);
      public native class_1299 method_5905(String id);
   }`,
   class_1311: 'class class_1311 { public static class_1311 field_6294; }',
   class_1937: 'class class_1937 {}',
   class_1297: 'class class_1297 { public native boolean method_5767(); }',
   class_1309:
      'abstract class class_1309 extends class_1297 { public float field_6259, field_6241; }',
   class_1308: `abstract class class_1308 extends class_1309 {
      public static native class_5132$class_5133 method_26828();
      protected class_1355 field_6201;
      protected native void method_5959();
      public native void method_5971();
   }`,
   class_1314: `abstract class class_1314 extends class_1308 {
      protected class_1314(class_1299 type, class_1937 world) {}
   }`,
   class_5134: 'class class_5134 { public static class_6880 field_23716, field_23719; }',
   class_6880: 'interface class_6880 {}',
   class_5132$class_5133: `class class_5132$class_5133 {
      public native class_5132$class_5133 method_26868(class_6880 attribute, double value);
   }`,
   class_1352: 'abstract class class_1352 {}',
   class_1355:
      'class class_1355 { public native void method_6277(int priority, class_1352 goal); }',
   class_1347: 'class class_1347 extends class_1352 { public class_1347(class_1308 mob) {} }',
   class_1657: 'abstract class class_1657 extends class_1309 {}',
   class_1361: `class class_1361 extends class_1352 {
      public class_1361(class_1308 mob, Class<? extends class_1309> target, float range, float chance) {}
   }`,
   class_3532: `class class_3532 {
      public static native float method_17821(float delta, float start, float end);
   }`,
   class_1394: `class class_1394 extends class_1352 {
      public class_1394(class_1314 mob, double speed) {}
   }`,
   class_5617: 'interface class_5617 { class_897 create(class_5617$class_5618 context); }',
   class_5617$class_5618: 'class class_5617$class_5618 {}',
   class_897: `abstract class class_897 {
      protected float field_4673;
      protected class_897(class_5617$class_5618 context) {}
      public abstract class_2960 method_3931(class_1297 entity);
      public native void method_3936(class_1297 entity, float yaw, float tickDelta, class_4587 matrices, class_4597 buffers, int light);
   }`,
   class_4597: 'interface class_4597 { class_4588 getBuffer(class_1921 layer); }',
   class_1921:
      'class class_1921 { public static native class_1921 method_23578(class_2960 texture); }',
   class_4608: 'class class_4608 { public static int field_21444; }',
   class_4587: `class class_4587 {
      public native void method_22903();
      public native void method_22909();
      public native void method_22907(org.joml.Quaternionf rotation);
      public native class_4587$class_4665 method_23760();
   }`,
   class_4587$class_4665: 'class class_4587$class_4665 {}',
   class_7833: `interface class_7833 {
      class_7833 field_40716 = null;
      org.joml.Quaternionf rotationDegrees(float degrees);
   }`,
   class_4588: `interface class_4588 {
      class_4588 method_56824(class_4587$class_4665 matrix, float x, float y, float z);
      class_4588 method_39415(int color);
      class_4588 method_22913(float u, float v);
      class_4588 method_22922(int overlay);
      class_4588 method_60803(int light);
      class_4588 method_60831(class_4587$class_4665 matrix, float x, float y, float z);
   }`,
};

export const entityApi = {
   'org.joml': { Quaternionf: 'class Quaternionf {}' },
   'net.fabricmc.fabric.api.object.builder.v1.entity': {
      FabricDefaultAttributeRegistry: `class FabricDefaultAttributeRegistry {
         public static native void register(net.minecraft.class_1299 type, net.minecraft.class_5132$class_5133 attributes);
      }`,
   },
   'net.fabricmc.fabric.api.client.rendering.v1': {
      EntityRendererRegistry: `class EntityRendererRegistry {
         public static native void register(net.minecraft.class_1299 type, net.minecraft.class_5617 factory);
      }`,
   },
};
