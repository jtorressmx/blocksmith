import { execFile } from 'node:child_process';
import { hash, randomBytes } from 'node:crypto';
import { existsSync, lstatSync, readdirSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { promisify } from 'node:util';

import { z } from 'zod';

import {
   bedrockWorldVersion,
   type Overworld,
   type TerrainSupport,
   width,
   terrainWidth,
   type WorldOptions,
   worldVersion,
} from '../../shared/overworld.ts';
import { UserError } from '../core/limits.ts';
import { gamePath } from '../game/path.ts';
import { packaged } from '../runtime.ts';
import { bedrockSaves, bedrockTerrain } from './bedrock.ts';
import { bedrockStatus, serverVersion } from './bedrock-server.ts';
import { generateBedrock } from './dedicated.ts';
import { matchingTerrain, packTerrain, worldInput } from './storage.ts';

declare const BLOCKSMITH_WORLD_SOURCE: string | undefined;
const launch = promisify(execFile);
const manifest = z.object({
   libraries: z.array(
      z.object({
         downloads: z.object({ artifact: z.object({ path: z.string(), sha1: z.string() }) }),
      })
   ),
});
const manifestDigest = '357e97fcea9159ae972397c8dcc6936b54725a203f9058f92cff145f87b4fcf2';
const clientDigest = '32a48281531d930e37901a7dda4bfa945f4ad92cbd3bd00308bfcc63a52809a1';
let active = false;

/** Locate Java independently of the user-editable game directory. No inputs.
 * @returns The launcher's Java 25 executable or an explicitly configured JDK.
 */
function javaPath() {
   const local = process.env.LOCALAPPDATA;
   const java = process.platform === 'win32' ? 'java.exe' : 'java';
   const launcher =
      local &&
      join(
         local,
         'Packages',
         'Microsoft.4297127D64EC6_8wekyb3d8bbwe',
         'LocalCache',
         'Local',
         'runtime',
         'java-runtime-epsilon',
         'windows-x64',
         'java-runtime-epsilon',
         'bin',
         java
      );
   if (launcher && existsSync(launcher)) return launcher;
   const jdk = process.env.JAVA_HOME && join(process.env.JAVA_HOME, 'bin', java);
   if (jdk && existsSync(jdk)) return jdk;
   throw new UserError(
      'Instala Java 25 desde Minecraft Launcher o configura JAVA_HOME con un JDK 25.'
   );
}

/** Verify the pinned client and launcher dependency list before starting a JVM. No inputs.
 * @returns A local class path containing only verified artifacts.
 */
async function classPath() {
   const root = gamePath();
   const base = join(root, 'versions', worldVersion, worldVersion);
   const json = await readFile(base + '.json');
   if (
      root.includes(delimiter) ||
      hash('sha256', json) !== manifestDigest ||
      hash('sha256', await readFile(base + '.jar')) !== clientDigest
   )
      throw new UserError(
         'La generación requiere la instalación original de Minecraft Java ' +
            worldVersion +
            ' del Launcher.'
      );
   const files = [base + '.jar'];
   for (const {
      downloads: { artifact },
   } of manifest.parse(JSON.parse(json.toString())).libraries) {
      const path = join(root, 'libraries', artifact.path);
      if (!existsSync(path)) continue;
      if (hash('sha1', await readFile(path)) !== artifact.sha1)
         throw new UserError(
            'Una biblioteca de Minecraft no coincide con el Launcher. Reinstala la versión original.'
         );
      files.push(path);
   }
   return files.join(delimiter);
}

/** Find a local save by its exact directory entry, ignoring links and other dimensions.
 * @param name Folder returned by the saves directory listing.
 * @returns An existing Overworld region directory, or undefined for unavailable saves.
 */
function regionDirectory(name: string) {
   let path = join(gamePath(), 'saves');
   for (const part of [name, 'dimensions', 'minecraft', 'overworld', 'region']) {
      path = join(path, part);
      if (!lstatSync(path, { throwIfNoEntry: false })?.isDirectory()) return;
   }
   return path;
}

/** Describe the available Overworld sources for both the editor and MCP.
 * @param version Qualified project version.
 * @returns Source options and bounds, or undefined for unsupported releases.
 */
export function terrainSupport(version: string): TerrainSupport | undefined {
   const bedrock = version === bedrockWorldVersion;
   if (!bedrock && version !== worldVersion) return;
   return {
      dimension: 'overworld',
      sources: bedrock && !bedrockStatus().installed ? ['save'] : ['seed', 'random', 'save'],
      width,
      minTarget: -32768 + width / 2,
      maxTarget: 32768 - width / 2,
      bedrockServer: bedrock ? serverVersion : undefined,
   };
}

/** List locally available saves for the selected release.
 * @param version Project installation key, defaulting to the supported Java release.
 * @returns Local labels without directory paths or player data.
 */
export function savedWorlds(version = worldVersion) {
   if (version === bedrockWorldVersion) return [...bedrockSaves().keys()];
   if (version !== worldVersion) return [];
   try {
      const root = join(gamePath(), 'saves');
      if (!lstatSync(root, { throwIfNoEntry: false })?.isDirectory()) return [];
      return readdirSync(root, { withFileTypes: true })
         .filter((entry) => entry.isDirectory() && regionDirectory(entry.name))
         .map((entry) => entry.name)
         .sort((a, b) => a.localeCompare(b));
   } catch {
      throw new UserError('No se pudo leer la carpeta saves de Minecraft Java.');
   }
}

/** Generate a standalone fragment or read a saved Overworld in isolated temporary storage.
 * @param version Selected installed release.
 * @param options Requested site and terrain source.
 * @param options.x Exact east coordinate within the central chunk.
 * @param options.z Exact south coordinate within the central chunk.
 * @param options.seed Optional signed seed, random when omitted.
 * @param options.save Local save name instead of a generated seed.
 * @param signal Cancellation from the creating client.
 * @returns Source, exact target, aligned origin and compressed full-height terrain.
 */
export async function generate(version: string, options: WorldOptions, signal?: AbortSignal) {
   if (version !== worldVersion && version !== bedrockWorldVersion)
      throw new UserError('Esta versión no admite terrenos de Overworld.');
   const input = worldInput.parse(options);
   const save = input.save;
   const bedrock = version === bedrockWorldVersion;
   const directory =
      save &&
      (bedrock
         ? bedrockSaves().get(save)
         : savedWorlds().includes(save)
           ? regionDirectory(save)
           : undefined);
   if (save && !directory)
      throw new UserError('El mundo guardado ya no está disponible en esta edición.');
   const width = terrainWidth(input);
   if ([input.x, input.z].some((value) => value < -32768 + width / 2 || value > 32768 - width / 2))
      throw new UserError('El radio supera el límite de coordenadas.');
   const world: Overworld = {
      radius: input.radius,
      ...(save
         ? { save }
         : {
              seed: (input.seed === undefined
                 ? randomBytes(8).readBigInt64LE()
                 : BigInt(input.seed)
              ).toString(),
           }),
      x: Math.floor(input.x / 16) * 16 - width / 2,
      z: Math.floor(input.z / 16) * 16 - width / 2,
      target: [input.x, input.z],
   };
   const cached = matchingTerrain(version, world);
   if (cached) return { world, data: cached };
   if (active) throw new UserError('Hay otro terreno en generación. Espera a que termine.');
   active = true;
   try {
      signal?.throwIfAborted();
      if (bedrock) {
         const data = directory
            ? await bedrockTerrain(join(directory, 'db'), world, signal)
            : await generateBedrock(world, signal);
         return { world, data };
      }
      const java = javaPath();
      const source = packaged
         ? join(dirname(process.execPath), 'resources', 'Overworld.java')
         : typeof BLOCKSMITH_WORLD_SOURCE === 'string'
           ? BLOCKSMITH_WORLD_SOURCE
           : join(import.meta.dirname, 'Overworld.java');
      const cp = await classPath();
      const cwd = await mkdtemp(join(tmpdir(), 'blocksmith-world-'));
      try {
         await launch(
            java,
            [
               '-Xmx1600m',
               '-XX:ActiveProcessorCount=2',
               '-XX:TieredStopAtLevel=1',
               '-Djava.awt.headless=true',
               '-cp',
               cp,
               source,
               world.seed ?? 'saved',
               String(world.x / 16),
               String(world.z / 16),
               String(width / 16),
               ...(directory ? [directory] : []),
            ],
            { cwd, windowsHide: true, timeout: 240000, signal }
         );
         signal?.throwIfAborted();
         const states = (await readFile(join(cwd, 'palette'), 'utf8'))
            .trim()
            .split(/\r?\n/)
            .filter(Boolean);
         if (!states.length) throw new UserError('La zona está vacía. Elige otras coordenadas.');
         const biomes = (await readFile(join(cwd, 'biomes'), 'utf8')).trim().split(/\r?\n/);
         if (
            biomes.length !== (width / 16) ** 2 * 24 ||
            biomes.some((section) => {
               const [names, ids] = section.split('|');
               return (
                  !names.split(',').every((name) => /^minecraft:[a-z0-9_]+$/.test(name)) ||
                  (names.includes(',')
                     ? !ids || Buffer.byteLength(ids, 'base64') !== 4096
                     : ids !== '')
               );
            })
         )
            throw new UserError('La zona contiene biomas incompatibles con Minecraft vanilla.');
         return {
            world,
            data: packTerrain(
               version,
               await readFile(join(cwd, 'cells')),
               states,
               undefined,
               biomes,
               directory && existsSync(join(cwd, 'seed'))
                  ? await readFile(join(cwd, 'seed'), 'utf8')
                  : undefined,
               directory
                  ? undefined
                  : (await readFile(join(cwd, 'border'), 'utf8')).trim().split(/\r?\n/)
            ),
         };
      } finally {
         await rm(cwd, { recursive: true, force: true, maxRetries: 3 });
      }
   } catch (error) {
      if (signal?.aborted) throw new UserError('Generación cancelada.');
      if (error instanceof UserError) throw error;
      if (bedrock && !save)
         throw new UserError(
            'No se pudo generar el terreno. Comprueba la instalación de Bedrock Dedicated Server y los permisos de la carpeta.'
         );
      if (bedrock)
         throw new UserError(
            'No se pudo leer el terreno de Bedrock. Guarda y cierra la partida y comprueba que use bloques vanilla compatibles.'
         );
      if (save)
         throw new UserError(
            'No se pudo leer la zona completa. Visita los chunks de la zona en Java ' +
               worldVersion +
               ', guarda y cierra el mundo. También puedes generar el terreno original con su semilla.'
         );
      throw new UserError(
         'No se pudo generar el Overworld. Comprueba Java 25, la instalación vanilla y la memoria disponible.'
      );
   } finally {
      active = false;
   }
}
