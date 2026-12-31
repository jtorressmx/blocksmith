import { randomFillSync } from 'node:crypto';
import { deflateSync, gzipSync } from 'node:zlib';

import { terrainWidth, worldVersion } from '../../shared/overworld.ts';
import { UserError } from '../core/limits.ts';
import { type Compound, nbt } from '../core/schematics/nbt.ts';
import { paletteEntry } from '../core/schematics/schematic.ts';
import { type Column, type WorldPlan } from './plan.ts';

const tiles = new Set([
   'barrel',
   'beacon',
   'beehive',
   'bell',
   'blast_furnace',
   'brewing_stand',
   'campfire',
   'chest',
   'chiseled_bookshelf',
   'command_block',
   'comparator',
   'conduit',
   'crafter',
   'creaking_heart',
   'daylight_detector',
   'decorated_pot',
   'dispenser',
   'dropper',
   'enchanting_table',
   'end_gateway',
   'end_portal',
   'ender_chest',
   'furnace',
   'hopper',
   'jigsaw',
   'jukebox',
   'lectern',
   'sculk_catalyst',
   'sculk_sensor',
   'sculk_shrieker',
   'smoker',
   'structure_block',
   'test_block',
   'test_instance_block',
   'potent_sulfur',
   'trapped_chest',
   'trial_spawner',
   'vault',
   'calibrated_sculk_sensor',
]);

/** Map each vanilla block family to its persistent block entity type.
 * @param block Fully qualified palette name.
 * @returns Bare tile ID or undefined for a regular block.
 */
function tile(block: string) {
   const name = block.slice(10);
   if (name === 'suspicious_gravel' || name === 'suspicious_sand') return 'brushable_block';
   if (tiles.has(name)) return name;
   if (name === 'spawner') return 'mob_spawner';
   if (name === 'bee_nest') return 'beehive';
   if (name === 'soul_campfire') return 'campfire';
   if (name.endsWith('_command_block')) return 'command_block';
   if (name.endsWith('_hanging_sign')) return 'hanging_sign';
   if (name.endsWith('_sign')) return 'sign';
   if (name.endsWith('_banner')) return 'banner';
   if (name.endsWith('_bed')) return 'bed';
   if (name.endsWith('_skull') || (name.endsWith('_head') && name !== 'piston_head'))
      return 'skull';
   if (name.endsWith('shulker_box')) return 'shulker_box';
   if (name.endsWith('copper_chest')) return 'chest';
   if (name.endsWith('_shelf')) return 'shelf';
   if (name.endsWith('copper_golem_statue')) return 'copper_golem_statue';
}

/** Restore the final per-block biomes used by full Java 26.4 sections.
 * @param sample Original vanilla biome palette followed by optional YZX byte indices.
 * @returns Packed biome data for a single 16³ section.
 */
function biomeSection(sample: string) {
   const [names, ids] = sample.split('|');
   const palette = names.split(',');
   if (palette.length === 1) return { palette };
   return states(Uint32Array.from(Buffer.from(ids, 'base64')), palette);
}

/** Pack an Anvil section with no entry straddling a 64-bit boundary.
 * @param cells 4096 block or biome indices in YZX order.
 * @param tags A homogeneous list of native block compounds or biome names.
 * @returns Compact local palette and non-spanning longs, omitted for a uniform section.
 */
function states(cells: Uint32Array, tags: Compound[] | string[]): Compound {
   const ids = new Map<number, number>();
   for (const id of cells) if (!ids.has(id)) ids.set(id, ids.size);
   const palette = Array.from(ids.keys(), (i) => tags[i]);
   if (
      !palette.every((tag) => typeof tag === 'string') &&
      !palette.every((tag) => typeof tag === 'object')
   )
      throw new UserError('La paleta de Java contiene estados incompatibles.');
   if (palette.length === 1) return { palette };
   const bits = Math.max(
      typeof palette[0] === 'string' ? 1 : 4,
      Math.ceil(Math.log2(palette.length))
   );
   const per = Math.floor(64 / bits);
   const data = new BigUint64Array(Math.ceil(cells.length / per));
   for (let i = 0; i < cells.length; i++) {
      const value = ids.get(cells[i]);
      if (value) data[Math.floor(i / per)] |= BigInt(value) << BigInt((i % per) * bits);
   }
   return { palette, data };
}

/** Describe the generator for each dimension, including new chunks outside the project.
 * @param plan Layer settings for the exported Overworld.
 * @returns Vanilla generation settings for the release's level or saved-data file.
 */
function generation({ layers, type: mode, seed, site }: WorldPlan): Compound {
   const dimensions: Compound = {};
   for (const id of ['overworld', 'the_nether', 'the_end']) {
      const type = 'minecraft:' + id;
      const settings = 'minecraft:' + id.replace('the_', '');
      const source: Compound =
         id === 'the_end' ? { type } : { type: 'minecraft:multi_noise', preset: settings };
      const generator: Compound =
         id === 'overworld' && (mode !== 'terrain' || site?.flat)
            ? {
                 type: 'minecraft:flat',
                 settings: {
                    biome: site?.flat?.biome ?? 'minecraft:plains',
                    layers: site?.flat?.layers ?? layers,
                    lakes: false,
                    features: false,
                    structure_overrides: [],
                 },
              }
            : { type: 'minecraft:noise', settings, biome_source: source };
      dimensions[type] = { type, generator };
   }
   return {
      dimensions,
      seed: BigInt(seed ?? 0),
      generate_structures: mode === 'terrain' && !site?.flat,
      bonus_chest: false,
   };
}

/** Serialize a standalone level in Adventure for bounded maps or Creative otherwise.
 * @param plan World name, spawn and saved generation information.
 * @param version Installed Java world data version.
 * @param modern Whether to use separate generation and game-rule documents.
 * @returns Root-relative save files.
 */
function level(plan: WorldPlan, version: number, modern: boolean) {
   const { build, spawn } = plan;
   const files: Record<string, Buffer> = {};
   const data: Compound = {
      DataVersion: version,
      version: 19133,
      Version: { Id: version, Name: build.release, Series: 'main', Snapshot: false },
      LevelName: build.name,
      GameType: build.world?.biomeMap ? 2 : 1,
      allowCommands: !build.world?.biomeMap,
      initialized: true,
      Time: 1000n,
      LastPlayed: BigInt(Date.now()),
      DataPacks: { Enabled: ['vanilla'], Disabled: [] },
   };
   if (modern) {
      data.spawn = {
         dimension: 'minecraft:overworld',
         pos: new Uint32Array(spawn),
         yaw: 180,
         pitch: 0,
      };
      data.difficulty_settings = { difficulty: 'normal', hardcore: false, locked: false };
      files['data/minecraft/world_gen_settings.dat'] = gzipSync(
         nbt({ DataVersion: version, data: generation(plan) })
      );
      files['data/minecraft/game_rules.dat'] = gzipSync(
         nbt({
            DataVersion: version,
            data: {
               'minecraft:respawn_radius': 0,
               'minecraft:fire_spread_radius_around_player': -1,
            },
         })
      );
   } else {
      data.SpawnX = spawn[0];
      data.SpawnY = spawn[1];
      data.SpawnZ = spawn[2];
      data.SpawnAngle = 180;
      data.DayTime = 1000n;
      data.Difficulty = new Int8Array([2]);
      data.GameRules = { spawnRadius: '0', doFireTick: 'false' };
      data.DragonFight = {};
      data.WorldGenSettings = generation(plan);
   }
   files['level.dat'] = gzipSync(nbt({ Data: data }));
   return files;
}

/** Add an independently compressed chunk to one Anvil sector stream.
 * @param regions Region files grouped by dimension path and floor-divided coordinates.
 * @param folder Region or entity directory.
 * @param column Absolute chunk coordinates.
 * @param tags Uncompressed chunk data or a verified vanilla zlib record.
 * @returns Nothing. Rejects records requiring external chunk storage.
 */
function append(
   regions: Map<string, Buffer[]>,
   folder: string,
   { x, z }: Pick<Column, 'x' | 'z'>,
   tags: Compound | Buffer
) {
   const path = folder + '/r.' + (x >> 5) + '.' + (z >> 5) + '.mca';
   const parts = regions.get(path) ?? [Buffer.alloc(8192)];
   const data = Buffer.isBuffer(tags) ? tags : deflateSync(nbt(tags));
   const sectors = Math.ceil((data.length + 5) / 4096);
   if (sectors > 255)
      throw new UserError(
         'Un chunk de Java supera el tamaño permitido. Reduce las entidades de bloque en esa zona.'
      );
   const offset = parts.reduce((size, b) => size + b.length, 0) / 4096;
   const index = ((z & 31) * 32 + (x & 31)) * 4;
   parts[0].writeUIntBE(offset, index, 3);
   parts[0][index + 3] = sectors;
   parts[0].writeUInt32BE(Math.floor(Date.now() / 1000), 4096 + index);
   const record = Buffer.alloc(sectors * 4096);
   record.writeUInt32BE(data.length + 1);
   record[4] = 2;
   data.copy(record, 5);
   parts.push(record);
   regions.set(path, parts);
}

/** Save complete overworld chunks and persistent entities in separate Anvil regions.
 * @param plan Full project and resolved absolute coordinates.
 * @param version Installed Java data version for every document.
 * @returns Save files relative to the world directory, yielding per column.
 */
export function* anvil(plan: WorldPlan, version: number) {
   const modern = plan.build.version === worldVersion;
   const root = modern ? 'dimensions/minecraft/overworld/' : '';
   const files = level(plan, version, modern);
   const regions = new Map<string, Buffer[]>();
   const entries = plan.palette.map(paletteEntry);
   const tags = entries.map(({ Name, Properties }): Compound =>
      modern ? { id: Name, properties: Properties } : { Name, Properties }
   );
   const tiles = entries.map(({ Name }) =>
      modern && Name.endsWith('_bed') ? undefined : tile(Name)
   );
   for (const chunk of plan.columns.values()) {
      yield;
      const { x, z, entities } = chunk;
      const cells = plan.cells(chunk);
      const sections: Compound[] = [],
         blockEntities: Compound[] = [];
      for (let s = 0; s < 24; s++) {
         const section = cells.subarray(s * 4096, (s + 1) * 4096);
         sections.push({
            Y: new Int8Array([s - 4]),
            biomes:
               plan.site?.biomes && chunk.site !== undefined
                  ? biomeSection(plan.site.biomes[chunk.site * 24 + s])
                  : { palette: ['minecraft:plains'] },
            block_states: states(section, tags),
         });
         for (let i = 0; i < 4096; i++) {
            const id = tiles[section[i]];
            if (id)
               blockEntities.push({
                  id: 'minecraft:' + id,
                  x: x * 16 + (i & 15),
                  y: s * 16 - 64 + (i >> 8),
                  z: z * 16 + ((i >> 4) & 15),
               });
         }
      }
      const fluidTicks: Compound[] = [];
      for (const [east, y, south, index] of chunk.blocks) {
         const state = plan.build.palette[index];
         const liquid = state.startsWith('minecraft:lava[')
            ? 'lava'
            : state.startsWith('minecraft:water[') || state.includes('waterlogged=true')
              ? 'water'
              : undefined;
         if (liquid)
            fluidTicks.push({
               i:
                  'minecraft:' +
                  (state.includes('[level=') && !state.includes('[level=0]') ? 'flowing_' : '') +
                  liquid,
               x: east,
               y: y + plan.shift,
               z: south,
               t: liquid === 'lava' ? 30 : 5,
               p: 0,
            });
      }
      append(regions, root + 'region', chunk, {
         DataVersion: version,
         xPos: x,
         zPos: z,
         yPos: -4,
         [modern ? 'status' : 'Status']: 'minecraft:full',
         LastUpdate: 0n,
         InhabitedTime: 0n,
         isLightOn: false,
         sections,
         block_entities: blockEntities,
         block_ticks: [],
         fluid_ticks: fluidTicks,
         structures: { starts: {}, References: {} },
      });
      if (entities.length)
         append(regions, root + 'entities', chunk, {
            DataVersion: version,
            Position: new Uint32Array([x, z]),
            Entities: entities.map(({ id, position, yaw }) => ({
               id: 'minecraft:' + id,
               UUID: randomFillSync(new Uint32Array(4)),
               Pos: new Float64Array(position),
               Rotation: new Float32Array([yaw, 0]),
               Motion: new Float64Array(3),
               PersistenceRequired: true,
            })),
         });
   }
   const border = plan.site?.border;
   const world = plan.build.world;
   if (world && border) {
      const side = terrainWidth(world) / 16;
      let index = 0;
      for (let dz = -1; dz <= side; dz++)
         for (let dx = -1; dx <= side; dx++) {
            if (dx >= 0 && dz >= 0 && dx < side && dz < side) continue;
            const x = world.x / 16 + dx,
               z = world.z / 16 + dz;
            append(regions, root + 'region', { x, z }, Buffer.from(border[index++], 'base64'));
         }
   }
   for (const [path, parts] of regions) files[path] = Buffer.concat(parts);
   return files;
}
