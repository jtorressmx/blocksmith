import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { type BlockSpec, blockSpec } from '../../../shared/block-mod.ts';
import { UserError } from '../../core/limits.ts';

const compile = promisify(execFile);
const soundGroups = {
   moss: 'field_28697',
   grass: 'field_11535',
   stone: 'field_11544',
   wood: 'field_11547',
} satisfies Record<BlockSpec['sound'], string>;

const intermediary1211 = {
   class_2960:
      'class class_2960 { public static native class_2960 method_60655(String namespace, String path); }',
   class_2378: `interface class_2378 {
      static Object method_10230(class_2378 registry, class_2960 id, Object entry) { throw new AssertionError(); }
   }`,
   class_7922: 'interface class_7922 extends class_2378 {}',
   class_7923: 'class class_7923 { public static class_7922 field_41175, field_41178; }',
   class_2498: `class class_2498 { public static class_2498 ${Object.values(soundGroups).join(', ')}; }`,
   class_4970$class_2251: `class class_4970$class_2251 {
      public static native class_4970$class_2251 method_9637();
      public native class_4970$class_2251 method_9626(class_2498 sounds);
      public native class_4970$class_2251 method_9632(float strength);
      public native class_4970$class_2251 method_9631(java.util.function.ToIntFunction<Object> light);
   }`,
   class_2248: 'class class_2248 { public class_2248(class_4970$class_2251 settings) {} }',
   class_1792$class_1793: 'class class_1792$class_1793 {}',
   class_1935: 'interface class_1935 {}',
   class_1747: `class class_1747 implements class_1935 {
      public class_1747(class_2248 block, class_1792$class_1793 settings) {}
   }`,
   class_5321: 'class class_5321 {}',
   class_7706: 'class class_7706 { public static class_5321 field_40743; }',
};

const signatures = {
   'net.minecraft': intermediary1211,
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
 * @param loaderJar Absolute local Fabric Loader JAR providing ModInitializer.
 * @param spec Portable block settings validated before generating source code.
 * @param spec.namespace Unique mod ID used to own the block and item.
 * @param spec.path Block and item path within the namespace.
 * @param spec.name Display name kept in localization files only.
 * @param spec.sound Native material group for footsteps and other block sounds.
 * @param spec.hardness Mining strength and blast resistance.
 * @param spec.light Constant light level between 0 and 15.
 * @returns Only the initializer bytecode, keyed by its relative JAR entry.
 */
export async function fabricClasses(
   loaderJar: string,
   spec: BlockSpec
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
         .method_9626(class_2498.${soundGroups[sound]})
         .method_9632(${hardness}f)
         .method_9631(state -> ${light});
      var block = new class_2248(settings);
      var item = new class_1747(block, new class_1792$class_1793());
      class_2378.method_10230(class_7923.field_41175, id, block);
      class_2378.method_10230(class_7923.field_41178, id, item);
      ItemGroupEvents.modifyEntriesEvent(class_7706.field_40743)
         .register(entries -> entries.method_45421(item));
   }
}`;
   const cwd = await mkdtemp(join(tmpdir(), 'blocksmith-fabric-'));
   try {
      for (const [owner, types] of Object.entries(signatures)) {
         const stubs = join(cwd, ...owner.split('.'));
         await mkdir(stubs, { recursive: true });
         for (const [type, declaration] of Object.entries(types)) {
            await writeFile(join(stubs, type + '.java'), `package ${owner}; public ${declaration}`);
         }
      }
      await writeFile(join(cwd, className + '.java'), source);
      await compile(
         'javac',
         [
            '--release',
            '21',
            '-g:none',
            '-proc:none',
            '-implicit:none',
            '-classpath',
            loaderJar,
            '-sourcepath',
            '.',
            '-d',
            '.',
            className + '.java',
         ],
         { cwd, timeout: 30_000, windowsHide: true }
      );
      const file = name.replaceAll('.', '/') + '.class';
      return { [file]: await readFile(join(cwd, file)) };
   } catch {
      throw new UserError(
         'No se pudo compilar el mod. Comprueba que javac del JDK 21 o posterior esté en el PATH y que Fabric Loader esté instalado.'
      );
   } finally {
      await rm(cwd, { recursive: true, force: true });
   }
}
