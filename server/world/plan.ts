import { biomeMask, perimeter } from '../../shared/biome.ts';
import { SEA_LEVEL, terrain } from '../../shared/layers.ts';
import {
   buildTarget,
   includesChunk,
   caveAir,
   voidAir,
   terrainWidth,
   type WorldType,
} from '../../shared/overworld.ts';
import type { Build, Entity, Point } from '../../shared/types.ts';
import { bounds } from '../core/geometry.ts';
import { checkMapCell, UserError } from '../core/limits.ts';
import { requireNative } from '../core/editing/workshop.ts';
import { sturdy } from '../game/states/neighbors.ts';
import { resources } from '../game/resources/resources.ts';
import { normalize, parse } from '../game/states/state.ts';
import { decodeLandscape, type Landscape } from './landscape.ts';
import { terrainData } from './storage.ts';

const flatSurface = -64 + 4;

export type Column = {
   x: number;
   z: number;
   blocks: Build['blocks'];
   entities: Entity[];
   site?: number;
};

export type WorldPlan = ReturnType<typeof plan>;

/** Prepare a complete, immutable export, materializing at most one column of terrain at once.
 * @param build Reviewed full project, including its saved entities.
 * @param type Terrain source for this export, defaulting to the saved site or flat ground.
 * @param landscape Optional export-only Bedrock background under the reviewed model.
 * @returns Palette, absolute chunk groups, spawn and a bounded full-height cell generator.
 */
export function plan(
   build: Build,
   type: WorldType = build.world ? 'terrain' : 'flat',
   landscape?: Landscape
) {
   const figures = requireNative(build);
   if (
      landscape &&
      (type !== 'void' || build.edition !== 'bedrock' || !build.layers || build.world)
   )
      throw new UserError(
         'El paisaje requiere un plano Bedrock con alturas absolutas, sin terreno y exportación al vacío.'
      );
   const background = landscape && decodeLandscape(landscape, build.version);
   const { blocks } = build;
   const world = type === 'terrain' ? build.world : undefined;
   if (build.world?.biomeMap && !world)
      throw new UserError('Usa terrain para conservar el bioma y las barreras del mapa.');
   if (type === 'terrain' && !world)
      throw new UserError('Este proyecto no tiene una zona de terreno.');
   const width = terrainWidth(world ?? {});
   const map = world?.biomeMap;
   const mask = map && biomeMask(map.outline, width);
   const plane = width * width;
   const site = world && terrainData(build);
   if (!blocks.length && !world) throw new UserError('Añade bloques antes de exportar el mundo.');
   const { min, size } = bounds(blocks);
   const ground = terrain(blocks, min[1], build.layers);
   let shift = build.layers ? 0 : Math.min(SEA_LEVEL, 320 - size[1]) - min[1];
   let surface = SEA_LEVEL;
   if (type === 'flat') {
      let bottom = Math.min(ground.surface, min[1]);
      for (const entity of figures) bottom = Math.min(bottom, Math.floor(entity.position[1]));
      shift = Math.min(shift, flatSurface - bottom);
      surface = Math.max(flatSurface, ground.surface + shift);
   }
   const layers =
      type === 'void'
         ? [{ block: 'minecraft:air', height: 1 }]
         : [
              { block: 'minecraft:bedrock', height: 1 },
              { block: 'minecraft:stone', height: surface - flatSurface },
              { block: 'minecraft:dirt', height: 2 },
              { block: 'minecraft:grass_block', height: 1 },
           ].filter((layer) => layer.height > 0);
   if (blocks.length && (min[1] + shift < -64 || min[1] + shift + size[1] > 320))
      throw new UserError('La construcción no cabe entre Y −64 y Y 319. Reduce su altura.');
   const palette = ['minecraft:air'];
   const barrier = map ? palette.push(normalize(build.version, 'barrier')) - 1 : 0;
   if (type !== 'void' && !map)
      for (const { block } of layers) palette.push(normalize(build.version, block));
   const modelStart = palette.length;
   for (const state of build.palette) palette.push(state);
   const backgroundOffset = palette.length - 1;
   if (background) palette.push(...background.palette);
   const base = palette.length;
   if (site) for (const state of site.states) palette.push(state);
   const air = palette.length;
   if (site && build.edition === 'java') palette.push('minecraft:cave_air', 'minecraft:void_air');
   const cuts = new Set(build.excavated);
   const columns = new Map<number, Column>();

   /** Group a block or figure by floor division, including negative coordinates.
    * @param x East position in blocks.
    * @param z South position in blocks.
    * @returns Mutable destination for this snapshot only.
    */
   function column(x: number, z: number) {
      const cx = Math.floor(x / 16),
         cz = Math.floor(z / 16);
      const key = cx + cz * 8192;
      let entry = columns.get(key);
      if (!entry) {
         entry = { x: cx, z: cz, blocks: [], entities: [] };
         columns.set(key, entry);
         if (columns.size > 1024)
            throw new UserError(
               'El proyecto ocupa más de 1024 chunks. Acerca las zonas de la construcción.'
            );
      }
      return entry;
   }
   if (background) {
      for (let z = background.z & ~15; z <= background.south; z += 16)
         for (let x = background.x & ~15; x <= background.east; x += 16) column(x, z);
   }
   if (world) {
      for (let z = 0; z < width; z += 16)
         for (let x = 0; x < width; x += 16) {
            const index = (z * width + x * 16) / 256;
            if (includesChunk(world, index)) column(world.x + x, world.z + z).site = index;
         }
   }
   for (const cell of blocks) {
      checkMapCell(world, cell[0], cell[1], cell[2]);
      column(cell[0], cell[2]).blocks.push(cell);
   }
   for (const {
      id,
      position: [x, y, z],
      yaw,
   } of figures) {
      checkMapCell(world, x, y, z);
      if (y + shift < -64 || y + shift > 320)
         throw new UserError('Una entidad queda fuera de la altura del mundo.');
      column(x, z).entities.push({ id, position: [x, y + shift, z], yaw });
   }

   if (world && [...columns.values()].some((chunk) => chunk.site === undefined))
      throw new UserError(
         'La construcción o sus entidades salen de la zona elegida. Ajusta el proyecto o elige un mundo plano.'
      );

   /** Compose the selected ground, protected exterior walls and model in YZX order.
    * @param chunk Destination column, including any model above or below grade.
    * @returns One dense column indexed from the bottom at Y −64.
    */
   function cells(chunk: Column) {
      const output = new Uint32Array(384 * 256);
      const west = chunk.x * 16,
         north = chunk.z * 16;
      if (background) background.fill(output, west, north, backgroundOffset);
      else if (world && site) {
         for (let y = 0; y < 384; y++)
            for (let z = 0; z < 16; z++) {
               const offset = (north - world.z + z) * width + west - world.x;
               const row = y * plane + offset;
               for (let x = 0; x < 16; x++) {
                  if (mask?.[offset + x] === perimeter) {
                     output[y * 256 + z * 16 + x] = barrier;
                     continue;
                  }
                  const id = site.cells[row + x];
                  if (!id || (cuts.size && cuts.has(row + x))) continue;
                  output[y * 256 + z * 16 + x] =
                     id === caveAir ? air : id === voidAir ? air + 1 : base + id - 1;
               }
            }
      } else if (type !== 'void') {
         let start = 0;
         for (const [i, layer] of layers.entries()) {
            const end = start + layer.height * 256;
            output.fill(i + 1, start, end);
            start = end;
         }
         for (let z = 0; z < 16; z++)
            for (let x = 0; x < 16; x++) {
               const floor = ground.floor(west + x, north + z) + shift;
               for (let y = floor; y < surface; y++) output[(y + 64) * 256 + z * 16 + x] = 0;
            }
      }
      for (const [x, y, z, i] of chunk.blocks)
         output[(y + shift + 64) * 256 + (z & 15) * 16 + (x & 15)] = modelStart + i;
      return output;
   }
   const [tx, tz] = world
      ? buildTarget(world)
      : [min[0] + Math.floor(size[0] / 2), min[2] + size[2] + 2];
   const arrival: { spawn?: Point } = {};
   let best = Infinity;
   let fallback: Point | undefined;
   let fallbackDistance = Infinity;
   const points = build.map?.points ?? [];
   const solid = new Map<number, boolean>();
   const assets = resources(build.version);
   /** Require a full supporting face and reject hazards and unstable landings.
    * @param index Topmost occupied palette entry.
    * @returns Whether this block can support a player.
    */
   function safe(index: number) {
      const known = solid.get(index);
      if (known !== undefined) return known;
      const state = parse(
         assets,
         site && index >= base ? site.palette[index - base] : palette[index]
      );
      const valid =
         !/(?:^|_)(?:leaves|cactus|magma_block|powder_snow|fire|campfire|lava|water|tnt|concrete_powder)$/.test(
            state.id
         ) &&
         ((!!map && index >= base) || !/(?:^|_)(sand|gravel)$/.test(state.id)) &&
         state.fields.waterlogged !== 'true' &&
         sturdy(state, 'up');
      solid.set(index, valid);
      return valid;
   }
   /** Evaluate the fixed map spawn or the highest clear landing near a regular entrance.
    * @param chunk Current column, using the same composition as the file.
    * @returns Nothing. Prefer safe waypoints and solid ground. Retain a natural fallback for islands and oceans.
    */
   function consider(chunk: Column) {
      const data = cells(chunk);
      for (let i = 0; i < 256; i++) {
         if (map && (chunk.x * 16 + (i & 15) !== tx || chunk.z * 16 + (i >> 4) !== tz)) continue;
         let y = 319;
         while (y >= -64) {
            const block = data[(y + 64) * 256 + i];
            if (block && block < air) break;
            y--;
         }
         if (y < -64 || y > 317) continue;
         const x = chunk.x * 16 + (i & 15),
            z = chunk.z * 16 + (i >> 4);
         const index = data[(y + 64) * 256 + i];
         if (map) {
            if (y + 1 === map.spawnY && safe(index)) arrival.spawn = [x, y + 1, z];
            return;
         }
         const distance = (tx - x) ** 2 + (tz - z) ** 2;
         if (!safe(index)) {
            if (
               site &&
               index >= base &&
               distance < fallbackDistance &&
               /^minecraft:(?:water|sand|red_sand|gravel|[a-z_]+_leaves)(?:\[|$)/.test(
                  site.states[index - base]
               )
            ) {
               fallback = [x, y + 1, z];
               fallbackDistance = distance;
            }
            continue;
         }
         const rank = points.findIndex(
            ({ at }) => at[0] === x && at[1] + shift === y + 1 && at[2] === z
         );
         const score = rank < 0 ? distance : rank - points.length;
         if (score < best) {
            arrival.spawn = [x, y + 1, z];
            best = score;
         }
      }
   }
   const target = type === 'void' ? undefined : column(tx, tz);
   if (target) consider(target);
   if (map && !arrival.spawn)
      throw new UserError(
         'Restaura el suelo firme y deja a cielo abierto la aparición en [' +
            [tx, map.spawnY, tz].join(', ') +
            '].'
      );
   for (const chunk of columns.values()) {
      if (map || best === -points.length) break;
      if (chunk !== target) consider(chunk);
   }
   arrival.spawn ??= fallback;
   if (!arrival.spawn)
      throw new UserError(
         'Añade un punto de llegada con suelo sólido a cielo abierto y dos bloques libres por encima.'
      );
   return {
      build,
      type,
      layers,
      base,
      site,
      seed: world?.seed ?? site?.sourceSeed,
      columns,
      palette,
      spawn: arrival.spawn,
      mode: map ? 'adventure' : (landscape?.mode ?? 'creative'),
      shift,
      cells,
   };
}
