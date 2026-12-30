import { SEA_LEVEL, terrain } from '../../shared/layers.ts';
import type { WorldType } from '../../shared/overworld.ts';
import type { Build, Entity, Point } from '../../shared/types.ts';
import { bounds } from '../core/geometry.ts';
import { UserError } from '../core/limits.ts';
import { sturdy } from '../game/neighbors.ts';
import { resources } from '../game/resources.ts';
import { normalize, parse } from '../game/state.ts';

const flatSurface = -64 + 4;

export type Column = {
   x: number;
   z: number;
   blocks: Build['blocks'];
   entities: Entity[];
};

export type WorldPlan = ReturnType<typeof plan>;

/** Prepare a complete, immutable export, materializing at most one column of terrain at once.
 * @param build Reviewed full project, including its saved entities.
 * @param type Terrain source for this export, defaulting to flat ground.
 * @returns Palette, absolute chunk groups, spawn and a bounded full-height cell generator.
 */
export function plan(build: Build, type: WorldType = 'flat') {
   const { blocks } = build;
   if (!blocks.length) throw new UserError('Añade bloques antes de exportar el mundo.');
   const { min, size } = bounds(blocks);
   const ground = terrain(blocks, min[1], build.layers);
   let shift = build.layers ? 0 : Math.min(SEA_LEVEL, 320 - size[1]) - min[1];
   let surface = SEA_LEVEL;
   if (type === 'flat') {
      // Lower the whole project together, keeping four layers under its deepest occupied level.
      let bottom = Math.min(ground.surface, min[1]);
      for (const entity of build.entities ?? [])
         bottom = Math.min(bottom, Math.floor(entity.position[1]));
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
   if (type !== 'void')
      for (const { block } of layers) palette.push(normalize(build.version, block));
   const modelStart = palette.length;
   for (const state of build.palette) palette.push(state);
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
   for (const cell of blocks) column(cell[0], cell[2]).blocks.push(cell);
   for (const {
      id,
      position: [x, y, z],
      yaw,
   } of build.entities ?? []) {
      if (y + shift < -64 || y + shift > 320)
         throw new UserError('Una entidad queda fuera de la altura del mundo.');
      column(x, z).entities.push({ id, position: [x, y + shift, z], yaw });
   }

   /** Compose the selected ground and model in YZX order.
    * @param chunk Destination column, including any model above or below grade.
    * @returns One dense column indexed from the bottom at Y −64.
    */
   function cells(chunk: Column) {
      const output = new Uint32Array(384 * 256);
      const west = chunk.x * 16,
         north = chunk.z * 16;
      if (type !== 'void') {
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
   const tx = min[0] + Math.floor(size[0] / 2),
      tz = min[2] + size[2] + 2;
   const arrival: { spawn?: Point } = {};
   let best = Infinity;
   const points = build.map?.points ?? [];
   const solid = new Map<number, boolean>();
   const assets = resources(build.version);
   /** Require a full supporting face and reject hazardous or unstable landings.
    * @param index Topmost occupied palette entry.
    * @returns Whether this block can support a player.
    */
   function safe(index: number) {
      const known = solid.get(index);
      if (known !== undefined) return known;
      const state = parse(assets, palette[index]);
      const valid =
         !/(?:^|_)(?:leaves|cactus|magma_block|powder_snow|fire|campfire|lava|water|tnt|sand|gravel|concrete_powder)$/.test(
            state.id
         ) &&
         state.fields.waterlogged !== 'true' &&
         sturdy(state, 'up');
      solid.set(index, valid);
      return valid;
   }
   /** Evaluate the highest clear landing near the entrance with no overhead obstructions.
    * @param chunk Current column, using the same composition as the file.
    * @returns Nothing. Retains the nearest safe surface or the first suitable waypoint.
    */
   function consider(chunk: Column) {
      const data = cells(chunk);
      for (let i = 0; i < 256; i++) {
         let y = 319;
         while (y >= -64 && !data[(y + 64) * 256 + i]) y--;
         if (y < -64 || y > 317 || !safe(data[(y + 64) * 256 + i])) continue;
         const x = chunk.x * 16 + (i & 15),
            z = chunk.z * 16 + (i >> 4);
         const rank = points.findIndex(
            ({ at }) => at[0] === x && at[1] + shift === y + 1 && at[2] === z
         );
         const score = rank < 0 ? (tx - x) ** 2 + (tz - z) ** 2 : rank - points.length;
         if (score < best) {
            arrival.spawn = [x, y + 1, z];
            best = score;
         }
      }
   }
   const target = type === 'void' ? undefined : column(tx, tz);
   if (target) consider(target);
   for (const chunk of columns.values()) {
      if (best === -points.length) break;
      if (chunk !== target) consider(chunk);
   }
   if (!arrival.spawn)
      throw new UserError(
         'Añade un punto de llegada con suelo sólido a cielo abierto y dos bloques libres por encima.'
      );
   return {
      build,
      type,
      layers,
      columns,
      palette,
      spawn: arrival.spawn,
      shift,
      cells,
   };
}
