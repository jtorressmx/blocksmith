import { type BlockSpec, blockSpec } from '../../../shared/block-mod.ts';
import { UserError } from '../../core/limits.ts';
import { compileFabric } from './fabric-compiler.ts';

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
      public native class_4970$class_2251 method_9631(java.util.function.ToIntFunction<Object> light);
   }`,
      class_2248: 'class class_2248 { public class_2248(class_4970$class_2251 settings) {} }',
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
      class_5321: keyed
         ? 'class class_5321 { public static native class_5321 method_29179(class_5321 registry, class_2960 id); }'
         : 'class class_5321 {}',
      ...(keyed
         ? { class_7924: 'class class_7924 { public static class_5321 field_41254, field_41197; }' }
         : {}),
      class_7706: 'class class_7706 { public static class_5321 field_40743; }',
   };
}

const signatures = {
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

/** Compile a single initializer against the selected Minecraft intermediary declarations.
 * @param spec Portable block settings validated before generating source code.
 * @param spec.namespace Unique mod ID used to own the block and item.
 * @param spec.path Block and item path within the namespace.
 * @param spec.name Display name kept in localization files only.
 * @param spec.sound Native material group for footsteps and other block sounds.
 * @param spec.hardness Mining strength and blast resistance.
 * @param spec.light Constant light level between 0 and 15.
 * @param keyed Whether registry keys must be assigned before constructing the elements.
 * @returns Only the initializer bytecode, keyed by its relative JAR entry.
 */
export async function fabricClasses(
   spec: BlockSpec,
   keyed: boolean
): Promise<Record<string, Uint8Array>> {
   const checked = blockSpec.safeParse(spec);
   if (!checked.success)
      throw new UserError('Revisa las propiedades del bloque antes de compilarlo.');
   const { namespace, path, sound, hardness, light } = checked.data;
   const name = entrypoint(namespace);
   const className = name.slice(name.lastIndexOf('.') + 1);
   const source = `package blocksmith.generated;
import net.fabricmc.api.ModInitializer;
import net.fabricmc.fabric.api.itemgroup.v1.ItemGroupEvents;
import net.minecraft.*;

public final class ${className} implements ModInitializer {
   /** Register the placeable block and its inventory item during common initialization. No inputs or return value. */
   @Override
   public void onInitialize() {
      var id = class_2960.method_60655("${namespace}", "${path}");
      var settings = class_4970$class_2251.method_9637()
         ${keyed ? '.method_63500(class_5321.method_29179(class_7924.field_41254, id))' : ''}
         .method_9626(class_2498.${soundGroups[sound]})
         .method_9632(${hardness}f)
         .method_9631(state -> ${light});
      var block = new class_2248(settings);
      var itemSettings = new class_1792$class_1793()
         ${keyed ? '.method_63686(class_5321.method_29179(class_7924.field_41197, id)).method_63685()' : ''};
      var item = new class_1747(block, itemSettings);
      class_2378.method_10230(class_7923.field_41175, id, block);
      class_2378.method_10230(class_7923.field_41178, id, item);
      ItemGroupEvents.modifyEntriesEvent(class_7706.field_40743)
         .register(entries -> entries.method_45421(item));
   }
}`;
   return compileFabric({ [className]: source }, blockDeclarations(keyed), signatures);
}
