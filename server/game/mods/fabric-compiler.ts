import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { UserError } from '../../core/limits.ts';

const compile = promisify(execFile);
type Sources = Record<string, string>;
const registries = {
   class_2960:
      'class class_2960 { public static native class_2960 method_60655(String namespace, String path); }',
   class_2378: `interface class_2378 {
      Object method_10223(class_2960 id);
      static Object method_10230(class_2378 registry, class_2960 id, Object entry) { throw new AssertionError(); }
   }`,
   class_7922: 'interface class_7922 extends class_2378 {}',
   class_7923:
      'class class_7923 { public static class_7922 field_41175, field_41177, field_41178;public static class_2378 field_41181; }',
   class_2520: 'interface class_2520 {}',
   class_2487: `class class_2487 implements class_2520 {
      public native void method_10569(String key,int ticks);
      public native int method_10550(String key);
      public native boolean method_10545(String key);
      public native class_2520 method_10566(String key,class_2520 data);
      public native class_2487 method_10562(String key);
   }`,
};

/** Compile trusted templates against the selected Fabric and Minecraft declarations.
 * @param sources Generated Java sources keyed by their simple class name.
 * @param minecraft Additional intermediary declarations keyed by binary name.
 * @param api Fabric API packages and their public type signatures.
 * @returns Generated entrypoints and nested classes only, keyed by relative JAR path.
 */
export async function compileFabric(
   sources: Sources,
   minecraft: Sources,
   api: Record<string, Sources>
): Promise<Record<string, Uint8Array>> {
   const signatures = {
      'net.minecraft': { ...registries, ...minecraft },
      'net.fabricmc.api': {
         ModInitializer: 'interface ModInitializer { void onInitialize(); }',
         ClientModInitializer: 'interface ClientModInitializer { void onInitializeClient(); }',
      },
      ...api,
   };
   const cwd = await mkdtemp(join(tmpdir(), 'blocksmith-fabric-'));
   try {
      for (const [owner, types] of Object.entries(signatures)) {
         const stubs = join(cwd, ...owner.split('.'));
         await mkdir(stubs, { recursive: true });
         for (const [type, declaration] of Object.entries(types))
            await writeFile(join(stubs, type + '.java'), `package ${owner}; public ${declaration}`);
      }
      const files: string[] = [];
      for (const [name, source] of Object.entries(sources)) {
         if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) throw new Error();
         const file = name + '.java';
         await writeFile(join(cwd, file), source);
         files.push(file);
      }
      await compile(
         'javac',
         [
            '--release',
            '21',
            '-g:none',
            '-proc:none',
            '-implicit:none',
            '-classpath',
            '.',
            '-sourcepath',
            '.',
            '-d',
            '.',
            ...files,
         ],
         { cwd, timeout: 30_000, windowsHide: true }
      );
      const folder = 'blocksmith/generated/';
      const classes: Record<string, Uint8Array> = {};
      for (const file of await readdir(join(cwd, folder))) {
         if (file.endsWith('.class'))
            classes[folder + file] = await readFile(join(cwd, folder, file));
      }
      return classes;
   } catch {
      throw new UserError(
         'No se pudo compilar el mod. Comprueba que javac del JDK 21 o posterior esté en el PATH.'
      );
   } finally {
      await rm(cwd, { recursive: true, force: true });
   }
}
