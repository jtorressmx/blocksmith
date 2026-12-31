import type { Entity, Mob } from '../../shared/types.ts';
import { UserError } from '../core/limits.ts';
import { type Compound, nbt } from '../core/schematics/nbt.ts';
import { paletteEntry } from '../core/schematics/schematic.ts';
import { bedrockMaterial, paletteTag, structureCatalog } from '../core/schematics/structure.ts';
import { nativeState } from '../game/resources/bedrock.ts';
import { formatState } from '../game/states/state-key.ts';
import { databaseFiles } from './journal.ts';
import type { WorldPlan } from './plan.ts';

const tiles = new Map(
   Object.entries({
      barrel: 'Barrel',
      chest: 'Chest',
      trapped_chest: 'Chest',
      ender_chest: 'EnderChest',
      hopper: 'Hopper',
      furnace: 'Furnace',
      lit_furnace: 'Furnace',
      smoker: 'Smoker',
      lit_smoker: 'Smoker',
      blast_furnace: 'BlastFurnace',
      lit_blast_furnace: 'BlastFurnace',
      brewing_stand: 'BrewingStand',
      dispenser: 'Dispenser',
      dropper: 'Dropper',
      campfire: 'Campfire',
      soul_campfire: 'Campfire',
      beehive: 'Beehive',
      bee_nest: 'Beehive',
      enchanting_table: 'EnchantTable',
      lectern: 'Lectern',
      jukebox: 'Jukebox',
      noteblock: 'Music',
      beacon: 'Beacon',
      bell: 'Bell',
      flower_pot: 'FlowerPot',
      decorated_pot: 'DecoratedPot',
      chiseled_bookshelf: 'ChiseledBookshelf',
      crafter: 'Crafter',
      mob_spawner: 'MobSpawner',
      conduit: 'Conduit',
      potent_sulfur: 'PotentSulfurBlock',
   })
);

/** Resolve native block entity data, including the partner across chunk boundaries.
 * @param state Effective project state.
 * @param name Native block identifier without namespace.
 * @returns Shared tag fields and optional chest partner offset.
 */
function tile(state: string, name: string) {
   const id =
      tiles.get(name) ??
      (name.endsWith('hanging_sign')
         ? 'HangingSign'
         : name.endsWith('_sign')
           ? 'Sign'
           : name.endsWith('shulker_box')
             ? 'ShulkerBox'
             : name.endsWith('copper_chest')
               ? 'Chest'
               : undefined);
   if (!id) return;
   if (id === 'Chest') {
      const { type, facing } = paletteEntry(state).Properties;
      if (type === 'left' || type === 'right') {
         const turn = type === 'left' ? 1 : -1;
         const dx = facing === 'north' ? turn : facing === 'south' ? -turn : 0;
         const dz = facing === 'east' ? turn : facing === 'west' ? -turn : 0;
         return { id, dx, dz, pairlead: type === 'left' };
      }
   }
   return { id };
}

/** Encode XZY storage words with an independent palette for each layer.
 * @param cells Local palette indices in Bedrock order.
 * @param tags Little-endian block tags in index order.
 * @returns Storage header, padded words, count and native NBT palette.
 */
function storage(cells: Uint16Array, tags: Buffer[]) {
   const bits = [0, 1, 2, 3, 4, 5, 6, 8, 16].find((b) => 2 ** b >= tags.length);
   if (bits === undefined) throw new RangeError();
   if (!bits) return Buffer.concat([Buffer.from([0]), tags[0]]);
   const per = Math.floor(32 / bits);
   const words = new Uint32Array(Math.ceil(4096 / per));
   for (let i = 0; i < 4096; i++) words[Math.floor(i / per)] |= cells[i] << ((i % per) * bits);
   const result = Buffer.alloc(5 + words.byteLength);
   result[0] = bits * 2;
   for (const [i, word] of words.entries()) result.writeUInt32LE(word, 1 + i * 4);
   result.writeUInt32LE(tags.length, 1 + words.byteLength);
   return Buffer.concat([result, ...tags]);
}

/** Build an independent storage layer, deduplicating identical encoded permutations.
 * @param values Encoded block tags at each XZY offset.
 * @returns A packed Bedrock palette.
 */
function layer(values: Buffer[]) {
   const indices = new Map<Buffer, number>();
   const cells = new Uint16Array(4096);
   for (const [i, tag] of values.entries()) {
      let index = indices.get(tag);
      if (index === undefined) {
         index = indices.size;
         indices.set(tag, index);
      }
      cells[i] = index;
   }
   return storage(cells, [...indices.keys()]);
}

/** Encode the local header, playable mode and generator beyond the saved columns.
 * @param plan Reviewed project, absolute spawn and original seed when available.
 * @returns Versioned level.dat with a little-endian NBT payload.
 */
function level({ build, spawn, layers, seed, type, site, mode }: WorldPlan) {
   const normal = type === 'terrain' && !site?.flat;
   const version = new Int32Array([...build.release.split('.').map(Number), 0, 0]);
   const tags = nbt(
      {
         LevelName: build.name,
         StorageVersion: 10,
         WorldVersion: 1,
         GameType: mode === 'adventure' ? 2 : mode === 'survival' ? 0 : 1,
         Difficulty: 2,
         RandomSeed: BigInt(seed ?? 0),
         Generator: normal ? 1 : 2,
         FlatWorldLayers: normal
            ? ''
            : JSON.stringify({
                 biome_id: site?.flat?.biome ?? 1,
                 block_layers: (site?.flat?.layers ?? layers).map(({ block, height }) => ({
                    block_name: block,
                    count: height,
                 })),
                 encoding_version: 6,
                 world_version: 'version.post_1_18',
              }),
         LastPlayed: BigInt(Math.floor(Date.now() / 1000)),
         Time: 1000n,
         currentTick: 0n,
         SpawnX: spawn[0],
         SpawnY: spawn[1],
         SpawnZ: spawn[2],
         spawnradius: 0,
         worldStartCount: 4294967295n,
         NetherScale: 8,
         baseGameVersion: '*',
         MinimumCompatibleClientVersion: version,
         lastOpenedWithVersion: version,
         commandsEnabled: mode === 'creative',
         cheatsEnabled: mode === 'creative',
         hasBeenLoadedInCreative: mode === 'creative',
         dofiretick: false,
         MultiplayerGame: false,
         LANBroadcast: false,
      },
      true
   );
   const header = Buffer.alloc(8);
   header.writeUInt32LE(10);
   header.writeUInt32LE(tags.length, 4);
   return Buffer.concat([header, tags]);
}

const behaviors: Record<Mob['id'], string[]> = {
   cow: ['minecraft:cow_adult'],
   pig: ['minecraft:pig_adult', 'minecraft:pig_unsaddled'],
   sheep: [
      'minecraft:sheep_adult',
      'minecraft:sheep_dyeable',
      'minecraft:rideable_wooly',
      'minecraft:loot_wooly',
      'minecraft:sheep_white',
   ],
   chicken: ['minecraft:chicken_adult'],
   cat: ['minecraft:cat_adult', 'minecraft:cat_wild', 'minecraft:cat_tabby'],
   villager: [
      'villager_skin_0',
      'adult',
      'unskilled',
      'basic_schedule',
      'wander_schedule_villager',
   ],
   armor_stand: [],
   minecart: [],
   bee: ['bee_adult', 'track_attacker', 'shelter_detection', 'look_for_food'],
   wolf: ['minecraft:wolf_adult', 'minecraft:wolf_wild', 'minecraft:wolf_leashable'],
   iron_golem: [],
   snow_golem: [],
   horse: [
      'minecraft:horse_adult',
      'minecraft:horse_wild',
      'minecraft:base_brown',
      'minecraft:markings_none',
   ],
   goat: ['goat_adult', 'goat_default', 'ram_default', 'interact_default'],
   rabbit: ['adult', 'coat_brown'],
   fox: [
      'minecraft:fox_adult',
      'minecraft:docile_fox',
      'minecraft:fox_red',
      'minecraft:fox_day',
      'minecraft:fox_ambient_normal',
   ],
};

/** Encode a persistent actor with its own stable storage key and signed unique ID.
 * @param entity Absolute feet position, yaw and project species.
 * @param index Unique zero-based actor number within this new world.
 * @returns Digest bytes and a little-endian actor document.
 */
function actor(entity: Entity, index: number) {
   if ('facing' in entity) throw new UserError('Los marcos de entidad solo se exportan a Java.');
   const { id, position, yaw } = entity;
   const number = 1 + (index % 100) + Math.floor(index / 100) * 256;
   const key = Buffer.alloc(8);
   key.writeUInt32BE(1);
   key.writeUInt32BE(number, 4);
   const species = id === 'villager' ? 'villager_v2' : id;
   const identifier = 'minecraft:' + species;
   const definitions = [identifier, ...behaviors[id]].map((name) => '+' + name);
   const body = nbt(
      {
         identifier,
         UniqueID: BigInt(number) - 4294967296n,
         internalComponents: { EntityStorageKeyComponent: { StorageKey: key.toString('ascii') } },
         Pos: new Float32Array(position),
         Rotation: new Float32Array([yaw, 0]),
         Motion: new Float32Array(3),
         Persistent: true,
         Variant: id === 'horse' ? 3 : 0,
         definitions,
      },
      true
   );
   return { key, body };
}

/** Write a standalone Bedrock world without opening a writable game database.
 * @param plan All absolute chunk columns and reviewed population.
 * @returns Archive entries, yielding once per column.
 */
export function* mcworld(plan: WorldPlan) {
   const { build, palette } = plan;
   const catalog = structureCatalog(build.version);
   const db = databaseFiles();
   const air = nbt(
      { name: 'minecraft:air', states: {}, version: catalog.installation.blockVersion },
      true
   );
   const water = nbt(paletteTag(nativeState(catalog, 'minecraft:water[level=0]')), true);
   /** Resolve the exact Bedrock permutation without translating through the preview.
    * @param state Namespaced primary or secondary native state.
    * @returns Original typed palette entry for this installation.
    */
   function native(state: string) {
      const key = state.slice('minecraft:'.length);
      const exact = catalog.variants.get(key);
      if (exact) return exact;
      const [name, props] = key.replace(/\]$/, '').split('[');
      const fields = Object.fromEntries((props?.split(',') ?? []).map((pair) => pair.split('=')));
      const entry = catalog.variants.get(
         formatState(name, { ...catalog.native.get(name)?.defaults, ...fields })
      );
      if (!entry)
         throw new UserError('El terreno contiene un bloque de Bedrock incompatible: ' + state);
      return entry;
   }
   const materials = palette.map((state, i) => {
      if (!i) return { main: air, extra: air };
      if (plan.site && i >= plan.base) {
         const [primary, secondary] = state.split('+');
         const entry = native(primary);
         return {
            main: nbt(paletteTag(entry), true),
            extra: secondary ? nbt(paletteTag(native(secondary)), true) : air,
            block: tile(primary, entry.name),
         };
      }
      const { entry, wet, data } = bedrockMaterial(catalog, state);
      return {
         main: nbt(paletteTag(entry), true),
         extra: wet ? water : air,
         data,
         block: tile(state, entry.name),
      };
   });
   let next = 0;
   for (const chunk of plan.columns.values()) {
      yield;
      const key = Buffer.alloc(8);
      key.writeInt32LE(chunk.x);
      key.writeInt32LE(chunk.z, 4);
      /** Store one Overworld record with no dimension suffix.
       * @param suffix Chunk record type and optional signed subchunk height.
       * @param data Complete raw value.
       * @returns Nothing.
       */
      function put(suffix: number[], data: Buffer) {
         db.put(Buffer.concat([key, Buffer.from(suffix)]), data);
      }
      const cells = plan.cells(chunk);
      const heights = Buffer.alloc(512);
      const blockEntities: Buffer[] = [];
      for (let section = 0; section < 24; section++) {
         const offset = section * 4096;
         if (!cells.subarray(offset, offset + 4096).some(Boolean)) continue;
         const main: Buffer[] = [],
            extra: Buffer[] = [];
         let wet = false;
         for (let i = 0; i < 4096; i++) {
            const x = i >> 8,
               z = (i >> 4) & 15,
               y = i & 15;
            const material = materials[cells[offset + y * 256 + z * 16 + x]];
            main.push(material.main);
            extra.push(material.extra);
            if (material.extra !== air) wet = true;
            if (material.main === air) continue;
            heights.writeUInt16LE(section * 16 + y + 1, 2 * (z * 16 + x));
            const { block, data } = material;
            if (block || data) {
               const east = chunk.x * 16 + x,
                  south = chunk.z * 16 + z;
               const fields: Compound = { ...data };
               if (block) fields.id = block.id;
               const pair: Compound =
                  block?.dx === undefined
                     ? {}
                     : {
                          pairx: east + block.dx,
                          pairz: south + block.dz,
                          pairlead: block.pairlead,
                       };
               blockEntities.push(
                  nbt(
                     {
                        ...fields,
                        ...pair,
                        x: east,
                        y: section * 16 + y - 64,
                        z: south,
                        isMovable: true,
                     },
                     true
                  )
               );
            }
         }
         const layers = [layer(main)];
         if (wet) layers.push(layer(extra));
         put(
            [47, section - 4],
            Buffer.concat([Buffer.from([9, layers.length, section - 4]), ...layers])
         );
      }
      put([44], Buffer.from([42]));
      put([54], Buffer.from([2, 0, 0, 0]));
      const biomes = chunk.site === undefined ? undefined : plan.site?.biomes?.[chunk.site];
      put(
         [43],
         Buffer.concat([
            heights,
            ...(biomes
               ? [Buffer.from(biomes, 'base64')]
               : [Buffer.from([1, 1, 0, 0, 0]), Buffer.alloc(23, 255)]),
         ])
      );
      if (blockEntities.length) put([49], Buffer.concat(blockEntities));
      const tickList: Compound[] = [];
      for (const [x, y, z, index] of chunk.blocks) {
         const state = build.palette[index];
         if (!/^minecraft:(water|lava)\[/.test(state)) continue;
         const blockState = paletteTag(nativeState(catalog, state));
         tickList.push({
            x,
            y: y + plan.shift,
            z,
            blockState,
            time: state.startsWith('minecraft:water') ? 5n : 30n,
         });
      }
      if (tickList.length) put([51], nbt({ currentTick: 0, tickList }, true));
      const keys = chunk.entities.map((entity) => {
         const { key, body } = actor(entity, next++);
         db.put(Buffer.concat([Buffer.from('actorprefix'), key]), body);
         return key;
      });
      if (keys.length) db.put(Buffer.concat([Buffer.from('digp'), key]), Buffer.concat(keys));
   }
   return { 'level.dat': level(plan), 'levelname.txt': Buffer.from(build.name), ...db.finish() };
}
