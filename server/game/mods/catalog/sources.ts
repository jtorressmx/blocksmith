import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { globSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

import { strFromU8, unzipSync } from 'fflate';
import { z } from 'zod';

import { fabric1211 } from '../../../../shared/mod-rules.ts';
import { artifact, declaration, type Artifact } from './schema.ts';

const { version, fabricApi, loader } = fabric1211;
export const yarn = version + '+build.3';
const caches = join(process.env.GRADLE_USER_HOME ?? join(homedir(), '.gradle'), 'caches');
const loom = join(caches, 'fabric-loom');
const mappings = 'net.fabricmc.yarn.1_21_1.' + yarn + '-v2';
const modules = join(caches, 'modules-2', 'files-2.1');
const asm = '9.10.1';
const asmModules = ['asm', 'asm-tree', 'asm-commons', 'asm-analysis', 'asm-util'];
const envelope = z.object({
   id: z.string(),
   version: z.string(),
   jars: z.array(z.object({ file: z.string() })).default([]),
   accessWidener: z.string().optional(),
   custom: z
      .object({
         'loom:injected_interfaces': z.record(z.string(), z.array(z.string())).optional(),
         'fabric-api:module-lifecycle': z.string().optional(),
      })
      .optional(),
});
type Archive = { id: string; file: string; nested?: string; source?: string };
export const inputs: Record<string, string> = {};

/** Record the bytes used to produce the release and reject mismatched pinned inputs.
 * @param id Stable artifact key independent of the cache location.
 * @param path Local artifact in the Loom or Gradle cache.
 * @param expected Required SHA-256 for upstream executable or release inputs.
 * @returns The verified file path.
 */
function identify(id: string, path: string, expected?: string) {
   const digest = createHash('sha256').update(readFileSync(path)).digest('hex');
   if (expected && digest !== expected) throw new Error('Unexpected artifact: ' + id);
   inputs[id] = digest;
   return path;
}

export const serverJar = identify(
   'minecraft-server',
   join(loom, version, 'minecraft-server.jar'),
   'e3bc55693e93cda0188f2e60aea28113fc647c5e85a15fa3d1b347349231b4bb'
);
export const tiny = identify(
   'yarn',
   join(loom, version, mappings, 'mappings.tiny'),
   'abf653bbc2cf9b6424f7f474e72cd78f210871990f47d76a07380393971aa8cc'
);

/** Locate exactly one cached Maven artifact and record its checksum.
 * @param group Maven group ID.
 * @param id Artifact ID.
 * @param release Exact artifact version.
 * @param suffix Optional sources classifier.
 * @param expected Required digest for pinned Fabric artifacts.
 * @returns The local JAR path.
 */
function dependency(group: string, id: string, release: string, suffix = '', expected?: string) {
   const file = id + '-' + release + suffix + '.jar';
   const matches = globSync([group, id, release, '*', file].join('/'), { cwd: modules });
   if (matches.length !== 1) throw new Error('Expected a single Gradle cache entry for ' + file);
   return identify(file, join(modules, matches[0]), expected);
}

/** Resolve both namespaces of the same merged client and server.
 * @param id Loom's named or intermediary module.
 * @returns The corresponding merged game JAR.
 */
function game(id: string) {
   const release = version + '-' + mappings;
   return identify(
      id,
      join(loom, 'minecraftMaven', 'net', 'minecraft', id, release, id + '-' + release + '.jar')
   );
}

export const minecraft = game('minecraft-merged');
export const archives: Archive[] = [
   { id: 'intermediary', file: game('minecraft-merged-intermediary') },
   { id: 'minecraft', file: minecraft },
];
export const artifacts: Artifact[] = [{ id: 'minecraft', version, origin: 'minecraft' }];
export const injections = new Map<string, string[]>();
export const wideners = new Map<string, Set<string>>();
export const fabricTags = new Map<string, Uint8Array>();

/** Load declared extension points and transitive access changes from a Fabric module.
 * @param files In-memory archive members.
 * @param origin Loader, API or Mixin module family.
 * @returns The parsed descriptor for locating nested modules and sources.
 */
function register(files: Record<string, Uint8Array>, origin: Artifact['origin']) {
   const data: unknown = JSON.parse(strFromU8(files['fabric.mod.json']));
   const info = envelope.parse(data);
   const meta = artifact.omit({ origin: true }).parse(data);
   artifacts.push({ ...meta, origin, lifecycle: info.custom?.['fabric-api:module-lifecycle'] });
   for (const [owner, types] of Object.entries(info.custom?.['loom:injected_interfaces'] ?? {}))
      injections.set(owner, [...(injections.get(owner) ?? []), ...types]);
   if (info.accessWidener) {
      const lines = strFromU8(files[info.accessWidener]).trim().split(/\r?\n/);
      if (!/^accessWidener\s+v[12]\s+intermediary$/.test(lines.shift() ?? ''))
         throw new Error(info.id);
      for (const line of lines) {
         const [action, , ...parts] = line.split('#')[0].trim().split(/\s+/);
         if (!action.startsWith('transitive-')) continue;
         const key = parts.join(' ');
         const changes = wideners.get(key) ?? new Set<string>();
         changes.add(action.slice('transitive-'.length));
         wideners.set(key, changes);
      }
   }
   for (const [name, bytes] of Object.entries(files))
      if (/^data\/[^/]+\/tags\/.*\.json$/.test(name)) fabricTags.set(info.id + '/' + name, bytes);
   return info;
}

for (const [id, group, release, origin] of [
   ['fabric-api', 'net.fabricmc.fabric-api', fabricApi + '+' + version, 'fabric-api'],
   ['fabric-loader', 'net.fabricmc', loader, 'loader'],
] as const) {
   const file = dependency(
      group,
      id,
      release,
      '',
      origin === 'loader'
         ? '73eed8c34bbad0320a2a3cba5346351e822f74f82b3f3c060574068474132958'
         : 'adaa7d67d7b5a9dd2d19f3e2139bf3e63480e09c005c77ada014067443741863'
   );
   const contents = unzipSync(readFileSync(file));
   const root = register(contents, origin);
   if (root.version !== release) throw new Error(id);
   archives.push({
      id: root.id,
      file,
      source: origin === 'loader' ? dependency(group, id, release, '-sources') : undefined,
   });
   for (const { file: nested } of root.jars) {
      const mod = register(unzipSync(contents[nested]), origin === 'loader' ? 'mixin' : origin);
      if (mod.jars.length) throw new Error('Unprocessed nested modules in ' + mod.id);
      archives.push({
         id: mod.id,
         file,
         nested,
         source:
            origin === 'fabric-api'
               ? dependency(group, mod.id, mod.version, '-sources')
               : undefined,
      });
   }
}
const testing = 'fabric-gametest-api-v1';
const testingVersion = '2.0.5+6fc22b9919';
const testingFile = dependency('net.fabricmc.fabric-api', testing, testingVersion);
const testingModule = register(unzipSync(readFileSync(testingFile)), 'fabric-api');
if (testingModule.id !== testing || testingModule.version !== testingVersion)
   throw new Error(testing);
archives.push({
   id: testing,
   file: testingFile,
   source: dependency('net.fabricmc.fabric-api', testing, testingVersion, '-sources'),
});
for (const [group, id, release, origin] of [
   ['net.fabricmc', 'sponge-mixin', '0.17.3+mixin.0.8.7', 'mixin'],
   ['com.mojang', 'authlib', '6.0.54', 'mojang'],
   ['com.mojang', 'blocklist', '1.0.10', 'mojang'],
   ['com.mojang', 'brigadier', '1.3.10', 'mojang'],
   ['com.mojang', 'datafixerupper', '8.0.16', 'mojang'],
   ['com.mojang', 'logging', '1.2.7', 'mojang'],
   ['com.mojang', 'patchy', '2.2.10', 'mojang'],
   ['com.mojang', 'text2speech', '1.17.9', 'mojang'],
   ...asmModules.map((id) => ['org.ow2.asm', id, asm, 'asm'] as const),
] as const) {
   archives.push({ id, file: dependency(group, id, release) });
   artifacts.push({ id, version: release, origin });
}

/** Extract effective class files with ASM without executing them. Takes no arguments.
 * @returns Parsed class declarations including raw access flags in both namespaces.
 */
export function* scan() {
   const classpath = [
      dependency('com.google.code.gson', 'gson', '2.11.0'),
      ...['asm', 'asm-tree'].map((id) => dependency('org.ow2.asm', id, asm)),
   ].join(delimiter);
   const data = execFileSync(
      'java',
      ['-Dstdout.encoding=UTF-8', '-cp', classpath, join(import.meta.dirname, 'FabricIndex.java')],
      {
         input: JSON.stringify(archives),
         encoding: 'utf8',
         windowsHide: true,
         maxBuffer: 256 * 1024 * 1024,
      }
   );
   for (const line of data.trim().split(/\r?\n/)) yield declaration.parse(JSON.parse(line));
}
