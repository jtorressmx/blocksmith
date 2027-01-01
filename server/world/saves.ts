import { randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';

import { z } from 'zod';
import {
   type FlatSource,
   bedrockWorldVersion,
   type WorldInfo,
   worldVersion,
} from '../../shared/overworld.ts';
import { UserError } from '../core/limits.ts';
import { readNbt } from '../core/schematics/reader.ts';
import { record } from '../game/resources/json.ts';
import { gamePath } from '../game/resources/path.ts';
import { bedrockHeader, bedrockSaves } from './bedrock.ts';
import { bedrockStatus } from './bedrock-server.ts';

export type Save = { root: string; directory: string; info: WorldInfo; flat?: FlatSource };
const block = z.string().regex(/^minecraft:[a-z0-9_]+$/);
const count = z.int().min(1).max(384);
const bedrockPreset = z.object({
   biome_id: z.int().min(0).max(65535),
   world_version: z.literal('version.post_1_18'),
   block_layers: z
      .array(z.object({ block_name: block, count }))
      .min(1)
      .max(384),
});
const javaPreset = z.object({
   biome: block,
   layers: z
      .array(z.object({ block, height: count }))
      .min(1)
      .max(384),
});
const manual = new Map<
   string,
   { root: string; temporary?: string; version: string; timer: NodeJS.Timeout }
>();

/** Locate a complete directory chain without following symlinks or junctions.
 * @param root World folder or saves parent.
 * @param parts Fixed path components below the root.
 * @returns Real directory when present.
 */
function directory(root: string, ...parts: string[]) {
   let path = root;
   for (const part of ['', ...parts]) {
      path = join(path, part);
      if (!lstatSync(path, { throwIfNoEntry: false })?.isDirectory()) return;
   }
   return path;
}

/** Find the Overworld in either Java save layout.
 * @param root World folder.
 * @returns The directory containing Anvil regions, when available.
 */
function regions(root: string) {
   return (
      directory(root, 'dimensions', 'minecraft', 'overworld', 'region') ?? directory(root, 'region')
   );
}

/** Discover all closed-save candidates without reading region data.
 * @param version Qualified Blocksmith target.
 * @returns Display labels and server-only paths.
 */
function inventory(version: string) {
   const worlds = new Map<string, string>();
   try {
      if (version === bedrockWorldVersion)
         for (const [label, path] of bedrockSaves()) worlds.set(label, path);
      if (version === worldVersion) {
         const saves = directory(join(gamePath(), 'saves'));
         if (saves)
            for (const entry of readdirSync(saves, { withFileTypes: true })) {
               if (!entry.isDirectory()) continue;
               const root = join(saves, entry.name);
               if (
                  regions(root) &&
                  lstatSync(join(root, 'level.dat'), { throwIfNoEntry: false })?.isFile()
               )
                  worlds.set(entry.name, root);
            }
      }
      for (const [label, item] of manual)
         if (item.version === version) {
            worlds.set(label, item.root);
         }
      return worlds;
   } catch {
      throw new UserError('No se pudo leer la carpeta de partidas de Minecraft.');
   }
}

/** Get save labels for older clients.
 * @param version Qualified installation id.
 * @returns Exact selection keys without file paths.
 */
export function savedWorlds(version = worldVersion) {
   return [...inventory(version).keys()].sort((a, b) => a.localeCompare(b));
}

/** Decode one bounded Java metadata document.
 * @param path Verified parent plus fixed metadata filename.
 * @returns Validated outer compound.
 */
function metadata(path: string) {
   const stat = lstatSync(path);
   if (!stat.isFile() || stat.size > 16 * 1024 * 1024) throw new RangeError();
   const root = readNbt(readFileSync(path));
   if (!record(root)) throw new RangeError();
   return root;
}

/** Resolve a user-selected folder into a source without exposing filesystem metadata.
 * @param root Verified local save root.
 * @param save Stable selection label.
 * @returns Public metadata and internal data directory.
 */
function inspect(root: string, save: string): Save {
   const db = directory(root, 'db');
   const region = regions(root);
   if (!db && !region) throw new RangeError();
   const stat = lstatSync(join(root, 'level.dat'));
   if (!stat.isFile()) throw new RangeError();
   const info: WorldInfo = {
      save,
      name: basename(root),
      edition: db ? 'bedrock' : 'java',
      spawn: [0, 0],
      modified: Math.trunc(stat.mtimeMs),
      canGenerate: false,
   };
   let flat: FlatSource | undefined;
   let level: Record<string, unknown>;
   if (db) {
      if (!lstatSync(join(db, 'CURRENT')).isFile()) throw new RangeError();
      const header = bedrockHeader(root);
      level = header;
      info.seed = header.RandomSeed.toString();
      info.canGenerate = level.Generator === 1 && bedrockStatus().installed;
      if (level.Generator === 2 && typeof level.FlatWorldLayers === 'string') {
         const result = bedrockPreset.safeParse(JSON.parse(level.FlatWorldLayers));
         if (result.success)
            flat = {
               biome: result.data.biome_id,
               layers: result.data.block_layers.map((layer) => ({
                  block: layer.block_name,
                  height: layer.count,
               })),
            };
      }
      const v = level.lastOpenedWithVersion;
      if (v instanceof Int32Array) info.release = v.slice(0, 3).join('.');
   } else {
      const data = metadata(join(root, 'level.dat')).Data;
      if (!record(data)) throw new RangeError();
      level = data;
      if (record(data.Version) && typeof data.Version.Name === 'string')
         info.release = data.Version.Name;
      const folder = directory(root, 'data', 'minecraft');
      const file = folder && join(folder, 'world_gen_settings.dat');
      const settings =
         file && lstatSync(file, { throwIfNoEntry: false })
            ? metadata(file).data
            : data.WorldGenSettings;
      if (record(settings) && typeof settings.seed === 'bigint') {
         info.seed = settings.seed.toString();
         const dim = record(settings.dimensions) && settings.dimensions['minecraft:overworld'];
         const generator = record(dim) && dim.generator;
         if (record(generator) && generator.type === 'minecraft:flat') {
            const preset = javaPreset.safeParse(generator.settings);
            if (preset.success) flat = preset.data;
         }
         info.canGenerate =
            record(generator) &&
            generator.type === 'minecraft:noise' &&
            generator.settings === 'minecraft:overworld' &&
            record(generator.biome_source) &&
            generator.biome_source.preset === 'minecraft:overworld';
      }
   }
   const pos = record(level.spawn) && level.spawn.pos;
   if (pos instanceof Int32Array && pos.length === 3) info.spawn = [pos[0], pos[2]];
   else if (typeof level.SpawnX === 'number' && typeof level.SpawnZ === 'number')
      info.spawn = [level.SpawnX, level.SpawnZ];
   if (typeof level.LevelName === 'string' && level.LevelName.trim())
      info.name = level.LevelName.replace(/§./gu, '').trim().slice(0, 100);
   if (typeof level.LastPlayed === 'bigint' && level.LastPlayed > 0n) {
      const time = Number(level.LastPlayed) * (db ? 1000 : 1);
      if (Number.isSafeInteger(time) && time < 8640000000000000) info.modified = time;
   }
   const registered = manual.get(save);
   if (registered) {
      info.imported = true;
      registered.timer.refresh();
   }
   const source = db ?? region;
   if (!source) throw new RangeError();
   if (flat && flat.layers.reduce((height, layer) => height + layer.height, 0) <= 384) {
      info.canGenerate = true;
      info.flat = true;
   } else flat = undefined;
   return { root, directory: source, info, flat };
}

/** Resolve an exact opaque selection on every read, never accepting an arbitrary path.
 * @param version Target game catalog.
 * @param save Display label or imported selection token.
 * @returns Validated source for a single read.
 */
export function resolveSave(version: string, save: string) {
   const root = inventory(version).get(save);
   if (!root) throw new UserError('La partida ya no está disponible. Vuelve a seleccionarla.');
   try {
      const source = inspect(root, save);
      if ((version === bedrockWorldVersion) !== (source.info.edition === 'bedrock'))
         throw new RangeError();
      return source;
   } catch {
      throw new UserError(
         'No se pudo leer level.dat. Guarda y cierra el mundo y comprueba su formato.'
      );
   }
}

/** Inspect metadata for a page of world names, isolating broken saves.
 * @param version Target installation.
 * @param names Labels in the current page.
 * @returns Safe labels, version, spawn and generator capabilities.
 */
export function descriptions(version: string, names = savedWorlds(version)): WorldInfo[] {
   const available = inventory(version);
   return names.map((save) => {
      const root = available.get(save);
      try {
         if (root) return inspect(root, save).info;
      } catch {
         /* Display a per-save warning below. */
      }
      return {
         save,
         name: save,
         edition: version === worldVersion ? 'java' : 'bedrock',
         spawn: [0, 0],
         modified: 0,
         canGenerate: false,
         issue: 'No se pudo leer la información del mundo.',
      };
   });
}

/** Release only a private extraction owned by this process.
 * @param save Session-specific selection token.
 * @returns Nothing. Local player folders are never removed.
 */
export function releaseWorld(save: string) {
   const source = manual.get(save);
   if (!source) return;
   clearTimeout(source.timer);
   manual.delete(save);
   if (source.temporary) rmSync(source.temporary, { recursive: true, force: true, maxRetries: 3 });
}

/** Register a trusted picker result or private archive extraction for one session.
 * @param root Selected directory with level.dat.
 * @param temporary Isolated extraction parent created by the archive reader only.
 * @returns Selection metadata with no absolute path.
 */
export function registerWorld(root: string, temporary?: string) {
   if (manual.size >= 8)
      throw new UserError('Cierra una de las partidas abiertas antes de añadir otra.');
   try {
      const { info } = inspect(root, '');
      info.save = info.name + ' · ' + randomUUID();
      info.imported = true;
      const version = info.edition === 'bedrock' ? bedrockWorldVersion : worldVersion;
      const timer = setTimeout(() => releaseWorld(info.save), 3600000).unref();
      manual.set(info.save, { root, temporary, version, timer });
      return info;
   } catch {
      throw new UserError('Selecciona una partida con level.dat y su carpeta region o db.');
   }
}

process.once('exit', () => {
   for (const key of manual.keys()) releaseWorld(key);
});
