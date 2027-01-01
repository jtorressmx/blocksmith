import { type BlockSpec, blockSpec } from '../../../shared/block-mod.ts';
import type { VoxelDesign } from '../../../shared/voxels.ts';
import { UserError } from '../../core/limits.ts';
import { compileFabric } from './fabric-compiler.ts';
import type { Ore } from './fabric-ores.ts';

const soundGroups = {
   moss: 'field_28697',
   grass: 'field_11535',
   stone: 'field_11544',
   wood: 'field_11547',
} satisfies Record<BlockSpec['sound'], string>;

/** Select the registration contract before compiling the initializer.
 * @param keyed Whether this engine requires keys during block and item construction.
 * @returns Intermediary signatures used by that release only.
 */
function blockDeclarations(keyed: boolean) {
   return {
      class_2498: `class class_2498 { public static class_2498 ${Object.values(soundGroups).join(', ')}; }`,
      class_4970$class_2251: `class class_4970$class_2251 {
      public static native class_4970$class_2251 method_9637();
      ${keyed ? 'public native class_4970$class_2251 method_63500(class_5321 key);' : ''}
      public native class_4970$class_2251 method_9626(class_2498 sounds);
      public native class_4970$class_2251 method_9632(float strength);
      public native class_4970$class_2251 method_9628(float slipperiness);
      public native class_4970$class_2251 method_22488();
      public native class_4970$class_2251 method_9631(java.util.function.ToIntFunction<Object> light);
   }`,
      class_2248: `class class_2248 {
         public class_2248(class_4970$class_2251 settings) {}
         public static native class_265 method_9541(double x,double y,double z,double u,double v,double w);
         protected native class_265 method_9530(class_2680 state,class_1922 world,class_2338 pos,class_3726 context);
         protected native class_265 method_9549(class_2680 state,class_1922 world,class_2338 pos,class_3726 context);
      }`,
      class_265: 'class class_265 {}',
      class_259:
         'class class_259 { public static native class_265 method_1084(class_265 first,class_265 next); }',
      class_2680: 'class class_2680 {}',
      class_1922: 'interface class_1922 {}',
      class_2338: 'class class_2338 {}',
      class_3726: 'interface class_3726 {}',
      class_2465:
         'class class_2465 extends class_2248 { public class_2465(class_4970$class_2251 settings){super(settings);} }',
      class_8923:
         'class class_8923 extends class_2248 { protected class_8923(class_4970$class_2251 settings){super(settings);} }',
      class_1921: 'class class_1921 { public static native class_1921 method_23583(); }',
      class_1792$class_1793: keyed
         ? `class class_1792$class_1793 {
      public native class_1792$class_1793 method_63686(class_5321 key);
      public native class_1792$class_1793 method_63685();
   }`
         : 'class class_1792$class_1793 {}',
      class_1935: 'interface class_1935 {}',
      class_1747: `class class_1747 implements class_1935 {
      public class_1747(class_2248 block, class_1792$class_1793 settings) {}
   }`,
      class_5321:
         'class class_5321 { public static native class_5321 method_29179(class_5321 registry, class_2960 id); }',
      class_7924:
         'class class_7924 { public static class_5321 field_41254, field_41197, field_41245; }',
      class_2893$class_2895:
         'class class_2893$class_2895 { public static class_2893$class_2895 field_13176; }',
      class_7706: 'class class_7706 { public static class_5321 field_40743; }',
   };
}

export const signatures = {
   'net.fabricmc.fabric.api.biome.v1': {
      BiomeModifications:
         'class BiomeModifications { public static native void addFeature(java.util.function.Predicate<?> filter, net.minecraft.class_2893$class_2895 step, net.minecraft.class_5321 key); }',
      BiomeSelectors:
         'class BiomeSelectors { public static native java.util.function.Predicate<?> foundInOverworld(); }',
   },
   'net.fabricmc.fabric.api.blockrenderlayer.v1': {
      BlockRenderLayerMap:
         'interface BlockRenderLayerMap { BlockRenderLayerMap INSTANCE=null; void putBlock(net.minecraft.class_2248 block,net.minecraft.class_1921 layer); }',
   },
   'net.fabricmc.fabric.api.event': {
      Event: 'abstract class Event<T> { public abstract void register(T callback); }',
   },
   'net.fabricmc.fabric.api.itemgroup.v1': {
      ItemGroupEvents: `class ItemGroupEvents {
         public interface ModifyEntries { void modifyEntries(FabricItemGroupEntries entries); }
         public static native net.fabricmc.fabric.api.event.Event<ModifyEntries>
            modifyEntriesEvent(net.minecraft.class_5321 group);
      }`,
      FabricItemGroupEntries: `class FabricItemGroupEntries {
         public native void method_45421(net.minecraft.class_1935 item);
      }`,
   },
};

/** Name a unique JVM class for each generated block mod.
 * @param namespace Validated portable mod and registry identifier.
 * @returns Fully qualified initializer name for fabric.mod.json.
 */
export function entrypoint(namespace: string): string {
   return 'blocksmith.generated.Block_' + namespace;
}

export type Registration = {
   spec: BlockSpec;
   slippery?: boolean;
} & (
   | { shape?: 'cube' | 'pillar' | 'glass' }
   | { shape: 'cuboids'; design: Extract<VoxelDesign, { cuboids: unknown }> }
);

/** Bake one immutable outline and collision shape per custom block.
 * @param entry Validated registration with bounded pixel boxes.
 * @param index Numeric class suffix within this initializer.
 * @returns Nested block declaration or an empty string for built-in shapes.
 */
function customBlock(entry: Registration, index: number) {
   if (entry.shape !== 'cuboids') return '';
   const boxes = entry.design.cuboids.map(({ at, size }) => {
      const coords = [...at, ...at.map((n, i) => n + size[i])];
      if (!coords.every((n) => Number.isInteger(n) && n >= 0 && n <= 16))
         throw new UserError('Los prismas deben estar dentro del bloque.');
      return 'method_9541(' + coords.join(',') + ')';
   });
   const union = boxes.reduce((a, b) => 'class_259.method_1084(' + a + ',' + b + ')');
   return `private static final class Shape${index} extends class_2248 {
      private static final class_265 SHAPE = ${union};
      /** Construct the block. @param settings Material settings. */
      Shape${index}(class_4970$class_2251 settings) { super(settings); }
      ${['method_9530', 'method_9549']
         .map(
            (method) => `
      /** Use the painted volume for selection and collision.
       * @param state Placed state.
       * @param world Block view.
       * @param pos Block position.
       * @param context Querying entity context.
       * @return Union of all solid prisms.
       */
      @Override protected class_265 ${method}(class_2680 state,class_1922 world,class_2338 pos,class_3726 context) { return SHAPE; }`
         )
         .join('')}
   }`;
}

/** Generate a block registration in its own lexical scope.
 * @param entry Validated material and placement choices.
 * @param keyed Whether this engine requires registry keys before construction.
 * @param index Numeric suffix for a custom shape.
 * @returns One registration statement group without user-defined source.
 */
function registration(entry: Registration, keyed: boolean, index: number) {
   const checked = blockSpec.safeParse(entry.spec);
   if (!checked.success)
      throw new UserError('Revisa las propiedades del bloque antes de compilarlo.');
   const { namespace, path, sound, hardness, light } = checked.data;
   const type =
      entry.shape === 'cuboids'
         ? 'Shape' + index
         : entry.shape === 'pillar'
           ? 'class_2465'
           : entry.shape === 'glass'
             ? 'PaneBlock'
             : 'class_2248';
   return `{
      var id = class_2960.method_60655("${namespace}", "${path}");
      var settings = class_4970$class_2251.method_9637()
         ${keyed ? '.method_63500(class_5321.method_29179(class_7924.field_41254, id))' : ''}
         .method_9626(class_2498.${soundGroups[sound]})
         ${entry.shape === 'glass' || entry.shape === 'cuboids' ? '.method_22488()' : ''}
         ${entry.slippery ? '.method_9628(0.98f)' : ''}
         .method_9632(${hardness}f)
         .method_9631(state -> ${light});
      var block = new ${type}(settings);
      ${entry.shape === 'glass' ? 'windows.add(block);' : ''}
      var itemSettings = new class_1792$class_1793()
         ${keyed ? '.method_63686(class_5321.method_29179(class_7924.field_41197, id)).method_63685()' : ''};
      var item = new class_1747(block, itemSettings);
      class_2378.method_10230(class_7923.field_41175, id, block);
      class_2378.method_10230(class_7923.field_41178, id, item);
      ItemGroupEvents.modifyEntriesEvent(class_7706.field_40743)
         .register(entries -> entries.method_45421(item));
   }`;
}

/** Compile trusted Java templates for one namespace. No client rendering code runs on the server.
 * @param entries Validated blocks with optional placement and physics.
 * @param keyed Whether registry keys must be assigned before constructing the elements.
 * @param ores Optional Overworld features for selected cubes in Fabric 1.21.1.
 * @returns Only initializer bytecode, including optional client and glass classes.
 */
export async function fabricClasses(
   entries: Registration[],
   keyed: boolean,
   ores: Ore[] = []
): Promise<Record<string, Uint8Array>> {
   const blocks = entries.map((entry, i) => registration(entry, keyed, i)).join('\n');
   const name = entrypoint(entries[0].spec.namespace);
   const features = ores
      .map(
         ({ block }) => `
      BiomeModifications.addFeature(BiomeSelectors.foundInOverworld(),class_2893$class_2895.field_13176,
         class_5321.method_29179(class_7924.field_41245,class_2960.method_60655("${entries[0].spec.namespace}","${block}")));`
      )
      .join('\n');
   const className = name.slice(name.lastIndexOf('.') + 1);
   const glass = entries.some((e) => e.shape === 'glass');
   if (glass && keyed) throw new UserError('La capa translúcida requiere Fabric 1.21.1.');
   const client = glass
      ? `
   private static final java.util.List<class_2248> windows=new java.util.ArrayList<>();
   private static final class PaneBlock extends class_8923 {
      /** @param settings Non-opaque glass with full collision. */
      PaneBlock(class_4970$class_2251 settings) { super(settings); }
   }
   public static final class Client implements net.fabricmc.api.ClientModInitializer {
      /** Bind only transparent blocks to the translucent layer. No inputs or return value. */
      @Override public void onInitializeClient(){
         for (class_2248 block:windows)
            net.fabricmc.fabric.api.blockrenderlayer.v1.BlockRenderLayerMap.INSTANCE.putBlock(block,class_1921.method_23583());
      }
   }`
      : '';
   const source = `package blocksmith.generated;
import net.fabricmc.api.ModInitializer;
import net.fabricmc.fabric.api.biome.v1.*;
import net.fabricmc.fabric.api.itemgroup.v1.ItemGroupEvents;
import net.minecraft.*;

public final class ${className} implements ModInitializer {
   ${client}
   ${entries.map(customBlock).join('\n')}
   /** Register blocks and their inventory items. No inputs or return value. */
   @Override public void onInitialize(){
      ${blocks}
      ${features}
   }
}`;
   return compileFabric({ [className]: source }, blockDeclarations(keyed), signatures);
}
