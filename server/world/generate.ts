import { execFile } from 'node:child_process';
import { hash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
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
import { gamePath } from '../game/resources/path.ts';
import { packaged } from '../runtime.ts';
import {
   type Area,
   bounds,
   chunkIndices,
   completeArea,
   flatArea,
   readArea,
   setSelection,
} from './area.ts';
import { bedrockStatus, serverVersion } from './bedrock-server.ts';
import { generateBedrock } from './dedicated.ts';
import { resolveSave } from './saves.ts';
import { matchingTerrain, packTerrain, worldInput } from './storage.ts';

import { retainGenerated, reuseGenerated } from './window.ts';

export { savedWorlds } from './saves.ts';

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

/** Ask the pinned vanilla runtime for the missing Java columns and its protective rim.
 * @param seed Decimal signed seed.
 * @param world Absolute selection.
 * @param requested Row-major chunk indices to read from the engine.
 * @param signal Cancellation for the JVM process.
 * @returns Isolated native states, section biomes and encoded border records.
 */
async function generateJava(
   seed: string,
   world: Overworld,
   requested: Set<number>,
   signal?: AbortSignal
): Promise<Area> {
   const width = terrainWidth(world);
   const java = javaPath();
   const pinned = join(import.meta.dirname, 'Overworld.java');
   const source = packaged
      ? join(dirname(process.execPath), 'resources', 'Overworld.java')
      : existsSync(pinned)
        ? pinned
        : typeof BLOCKSMITH_WORLD_SOURCE === 'string'
          ? BLOCKSMITH_WORLD_SOURCE
          : pinned;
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
            seed,
            String(world.x / 16),
            String(world.z / 16),
            String(width / 16),
            Array.from({ length: (width / 16) ** 2 }, (_, i) =>
               requested.has(i) ? '1' : '0'
            ).join(''),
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

      const border = (await readFile(join(cwd, 'border'), 'utf8')).trim().split(/\r?\n/);
      return { cells: await readFile(join(cwd, 'cells')), states, biomes, missing: [], border };
   } finally {
      await rm(cwd, { recursive: true, force: true, maxRetries: 3 });
   }
}

/** Load a saved snapshot and complete only missing terrain, or create a fresh seed selection.
 * @param version Target installation.
 * @param options Source and position in the Overworld.
 * @param options.seed Optional decimal seed, random when absent.
 * @param options.save Local or temporary world identifier.
 * @param options.chunks Optional absolute chunk pairs within a saved area.
 * @param options.savedOnly Skip every missing chunk without launching an engine.
 * @param options.radius Half the side in chunks, default two.
 * @param options.x Absolute east coordinate.
 * @param options.z Absolute south coordinate.
 * @param signal Optional cancellation.
 * @returns A compressed project payload independent of the source folder.
 */
export async function generate(version: string, options: WorldOptions, signal?: AbortSignal) {
   if (!terrainSupport(version))
      throw new UserError('Esta versión no admite terrenos de Overworld.');
   const input = worldInput.parse(options);
   const source = input.save ? resolveSave(version, input.save) : undefined;
   const world: Overworld = {
      ...bounds(input),
      ...(source
         ? { save: source.info.name }
         : {
              seed:
                 input.seed === undefined
                    ? randomBytes(8).readBigInt64LE().toString()
                    : BigInt(input.seed).toString(),
           }),
   };
   signal?.throwIfAborted();
   const cached = matchingTerrain(version, world);
   if (cached) return { world, data: cached };
   if (active) throw new UserError('Hay otro terreno en generación. Espera a que termine.');
   active = true;
   try {
      const included = chunkIndices(world, input.chunks);
      const disk = source ? await readArea(source, world, signal, included) : undefined;
      const generatedIndices = new Set(disk?.missing);
      const original =
         source && disk && !input.savedOnly ? reuseGenerated(source, world, disk).area : disk;
      if (original && input.savedOnly) {
         for (const i of original.missing) included.delete(i);
         original.missing = [];
      }
      setSelection(world, included);
      const requested = new Set(original?.missing ?? included);
      const seed = world.seed ?? source?.info.seed;
      let area = original;
      if (requested.size) {
         if (source?.flat && original)
            area = completeArea(original, flatArea(source.flat, world, original.missing), world);
         else {
            if (!seed || (source && !source.info.canGenerate)) {
               if (version === bedrockWorldVersion && !bedrockStatus().installed)
                  throw new UserError(
                     'Faltan ' +
                        requested.size +
                        ' chunks. Instala el servidor opcional en Ajustes → Librería → Minecraft Bedrock o elige una zona completa.'
                  );
               throw new UserError(
                  'La partida no contiene una semilla y un generador compatibles. Elige una zona ya explorada.'
               );
            }
            const generated =
               version === bedrockWorldVersion
                  ? await generateBedrock({ ...bounds(input), seed }, requested, signal)
                  : await generateJava(seed, world, requested, signal);
            area = original ? completeArea(original, generated, world) : generated;
         }
      }
      signal?.throwIfAborted();
      if (!area || !area.states.length)
         throw new UserError('La zona está vacía. Elige otras coordenadas.');
      if (original) world.generated = input.savedOnly ? 0 : generatedIndices.size;
      const data = packTerrain(
         version,
         area.cells,
         area.states,
         area.placements,
         area.biomes,
         source?.info.seed,
         area.border,
         source?.flat
      );
      if (source && requested.size) retainGenerated(source, world, area, generatedIndices);
      return { world, data };
   } catch (error) {
      if (signal?.aborted) throw new UserError('Generación cancelada.');
      if (error instanceof UserError) throw error;
      throw new UserError(
         version === bedrockWorldVersion
            ? 'No se pudo completar la zona con Bedrock Dedicated Server.'
            : 'No se pudo generar el Overworld. Comprueba Java 25, la instalación vanilla y la memoria disponible.'
      );
   } finally {
      active = false;
   }
}
