import type { Behavior } from '../../../shared/behavior.ts';
import { type BlockSpec, blockSpec } from '../../../shared/block-mod.ts';
import { type ItemSpec, reactiveBlock, reactiveItem } from '../../../shared/mod-rules.ts';
import { UserError } from '../../core/limits.ts';
import type { BlockMesh } from './block-mesh.ts';
import { inventoryItem } from './fabric-behavior.ts';
import { blockApi, blockMembers, blockTypes, registerTile } from './fabric-block.ts';
import { compileFabric } from './fabric-compiler.ts';

const soundGroups = {
   moss: 'field_28697',
   grass: 'field_11535',
   stone: 'field_11544',
   wood: 'field_11547',
} satisfies Record<BlockSpec['sound'], string>;

const intermediary1211 = {
   class_2498: `class class_2498 { public static class_2498 ${Object.values(soundGroups).join(', ')}; }`,
   class_4970$class_2251: `class class_4970$class_2251 {
      public static native class_4970$class_2251 method_9637();
      public native class_4970$class_2251 method_22488();
      public native class_4970$class_2251 method_9626(class_2498 sounds);
      public native class_4970$class_2251 method_9632(float strength);
      public native class_4970$class_2251 method_9631(java.util.function.ToIntFunction<Object> light);
   }`,
   ...blockTypes,
   class_1935: 'interface class_1935 {}',
   class_5321: 'class class_5321 {}',
   class_7706: 'class class_7706 { public static class_5321 field_40743; }',
};

const signatures = {
   ...blockApi,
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

/** Compile a single initializer against disposable Minecraft 1.21.1 intermediary declarations.
 * @param spec Portable block settings validated before generating source code.
 * @param spec.namespace Unique mod ID used to own the block and item.
 * @param spec.path Block and item path within the namespace.
 * @param spec.name Display name kept in localization files only.
 * @param spec.sound Native material group for footsteps and other block sounds.
 * @param spec.hardness Mining strength and blast resistance.
 * @param spec.light Constant light level between 0 and 15.
 * @param spec.behavior Optional validated instance rules.
 * @param shape Native geometry for a non-cubic placement.
 * @returns Only the initializer bytecode, keyed by its relative JAR entry.
 */
export async function fabricClasses(
   spec: BlockSpec & { behavior?: Behavior },
   shape?: BlockMesh
): Promise<Record<string, Uint8Array>> {
   const checked = ('behavior' in spec ? reactiveBlock : blockSpec).safeParse(spec);
   if (!checked.success)
      throw new UserError('Revisa las propiedades del bloque antes de compilarlo.');
   const { namespace, path, sound, hardness, light } = checked.data;
   const program = spec.behavior;
   const carried = program?.objects.some((o) => o.target.kind === 'item');
   const name = entrypoint(namespace);
   const className = name.slice(name.lastIndexOf('.') + 1);
   const source = `package blocksmith.generated;
import net.fabricmc.api.ModInitializer;
import net.fabricmc.fabric.api.itemgroup.v1.ItemGroupEvents;
import net.minecraft.*;

public final class ${className} implements ModInitializer {
   ${program ? blockMembers(program, shape) : ''}
   ${program && carried ? inventoryItem(program, true) : ''}
   /** Register the placeable block and its inventory item during common initialization. No inputs or return value. */
   @Override
   public void onInitialize() {
      var id = class_2960.method_60655("${namespace}", "${path}");
      var settings = class_4970$class_2251.method_9637()
         .method_9626(class_2498.${soundGroups[sound]})
         .method_9632(${hardness}f)
         .method_9631(state -> ${light})${shape ? '.method_22488()' : ''};
      var block = new ${program ? 'Reactive' : 'class_2248'}(settings);
      var item = ${carried ? 'new Carried(block)' : 'new class_1747(block, new class_1792$class_1793())'};
      class_2378.method_10230(class_7923.field_41175, id, block);
      class_2378.method_10230(class_7923.field_41178, id, item);
      ${program ? registerTile : ''}
      ItemGroupEvents.modifyEntriesEvent(class_7706.field_40743)
         .register(entries -> entries.method_45421(item));
   }
}`;
   return compileFabric({ [className]: source }, intermediary1211, signatures);
}

/** Compile an independent inventory item for Java 1.21.1.
 * @param spec Validated identity and per-stack behavior.
 * @returns Initializer and nested inventory classes.
 */
export function itemClasses(spec: ItemSpec) {
   const { namespace, path, behavior } = reactiveItem.parse(spec);
   const name = 'Item_' + namespace;
   const source = `package blocksmith.generated;
import net.fabricmc.api.ModInitializer;
import net.minecraft.*;

public final class ${name} implements ModInitializer {
   ${inventoryItem(behavior, false)}
   /** Register the inventory item. No inputs or return value. */
   @Override public void onInitialize(){
      var id=class_2960.method_60655("${namespace}","${path}");
      class_2378.method_10230(class_7923.field_41178,id,new Carried());
   }
}`;
   return compileFabric({ [name]: source }, intermediary1211, signatures);
}
