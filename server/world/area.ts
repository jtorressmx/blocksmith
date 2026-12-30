import {
   bedrockWorldVersion,
   type FlatSource,
   type Overworld,
   terrainWidth,
   voidAir,
} from '../../shared/overworld.ts';
import { UserError } from '../core/limits.ts';
import { bedrock, fromBedrock } from '../game/bedrock.ts';
import { formatState } from '../game/state-key.ts';
import { bedrockArea } from './bedrock.ts';
import { javaArea } from './regions.ts';
import type { Save } from './saves.ts';

export type Area = {
   cells: Buffer;
   states: string[];
   placements?: string[];
   biomes: string[];
   missing: number[];
   border?: string[];
};

/** Resolve the same bounds for map previews and actual projects.
 * @param target Requested site in absolute block coordinates.
 * @param target.x East coordinate.
 * @param target.z South coordinate.
 * @param target.radius Half the load width in chunks.
 * @returns Chunk-aligned northwest corner and exact project target.
 */
export function bounds({ x, z, radius }: { x: number; z: number; radius: number }) {
   const half = radius * 16;
   if ([x, z].some((v) => v < -32768 + half || v > 32768 - half))
      throw new UserError('El radio supera el límite de coordenadas.');
   return {
      x: Math.floor(x / 16) * 16 - half,
      z: Math.floor(z / 16) * 16 - half,
      radius,
      target: [x, z] as [number, number],
   };
}

/** Read native columns with missing indices, never reclassifying damaged records as empty.
 * @param source Metadata and read-only directory.
 * @param world Aligned selection.
 * @param signal Cancellation propagated to the file readers.
 * @returns Captured cells and chunk availability.
 */
export async function readArea(
   source: Save,
   world: Overworld,
   signal?: AbortSignal
): Promise<Area> {
   try {
      const load = source.info.edition === 'bedrock' ? bedrockArea : javaArea;
      return await load(source.directory, world, signal);
   } catch (e) {
      if (e instanceof UserError) throw e;
      throw new UserError(
         signal?.aborted
            ? 'Lectura cancelada.'
            : 'No se pudo leer la zona. Guarda y cierra la partida y comprueba que el formato y los bloques sean compatibles. No se reemplazaron los datos.'
      );
   }
}

/** Add the source world's declared flat layers exclusively in absent columns.
 * @param flat Validated world preset.
 * @param world Selected region.
 * @param missing Row-major chunk indices awaiting terrain.
 * @returns A sparse layer volume with native states and the correct biome.
 */
export function flatArea(flat: FlatSource, world: Overworld, missing: number[]): Area {
   const width = terrainWidth(world),
      plane = width * width,
      side = width / 16;
   const cells = Buffer.alloc(plane * 768),
      states: string[] = [],
      placements: string[] = [];
   const catalog = typeof flat.biome === 'number' ? bedrock(bedrockWorldVersion) : undefined;
   let y = 0;
   for (const layer of flat.layers) {
      if (layer.block === 'minecraft:air') {
         y += layer.height;
         continue;
      }
      const name = layer.block.slice(10);
      if (catalog) {
         const native = catalog.native.get(name);
         if (!native)
            throw new UserError('La capa ' + layer.block + ' no está disponible en Bedrock.');
         states.push(formatState(layer.block, native.defaults));
         placements.push(fromBedrock(catalog, name, native.defaults));
      } else states.push(layer.block);
      const line = Buffer.alloc(32);
      for (let i = 0; i < 16; i++) line.writeUInt16LE(states.length, 2 * i);
      for (const index of missing) {
         const start = ((index % side) + Math.floor(index / side) * width) * 16;
         for (let h = y; h < y + layer.height; h++)
            for (let z = 0; z < 16; z++) line.copy(cells, 2 * (start + z * width + h * plane));
      }
      y += layer.height;
   }
   if (typeof flat.biome === 'string')
      return {
         cells,
         states,
         missing: [],
         biomes: Array<string>(side * side * 24).fill(flat.biome + '|'),
      };
   const biome = Buffer.alloc(28, 255);
   biome[0] = 1;
   biome.writeUInt32LE(flat.biome, 1);
   return {
      cells,
      states,
      placements,
      missing: [],
      biomes: Array<string>(side * side).fill(biome.toString('base64')),
   };
}

/** Merge native palettes and copy only missing columns, including all air and biome samples.
 * @param original Saved area to complete in memory.
 * @param generated Matching world coordinates in the isolated generation job.
 * @param world Aligned bounds.
 * @returns Completed snapshot preserving all previously saved indices.
 */
export function completeArea(original: Area, generated: Area, world: Overworld): Area {
   const width = terrainWidth(world),
      side = width / 16;
   const ids = new Map(original.states.map((state, i) => [state, i + 1]));
   const palette = generated.states.map((state, i) => {
      const known = ids.get(state);
      if (known) return known;
      const id = original.states.push(state);
      if (id >= voidAir) throw new UserError('Demasiados estados distintos en el terreno.');
      ids.set(state, id);
      original.placements?.push(generated.placements?.[i] ?? state);
      return id;
   });
   const samples = original.placements ? 1 : 24;
   for (const index of original.missing) {
      const offset = ((index % side) + Math.floor(index / side) * width) * 16;
      for (let y = 0; y < 384; y++)
         for (let z = 0; z < 16; z++) {
            const row = offset + (y * width + z) * width;
            for (let x = 0; x < 16; x++) {
               const pos = 2 * (row + x),
                  id = generated.cells.readUInt16LE(pos);
               original.cells.writeUInt16LE(id === 0 || id >= voidAir ? id : palette[id - 1], pos);
            }
         }
      for (let i = index * samples; i < (index + 1) * samples; i++)
         original.biomes[i] = generated.biomes[i];
   }
   return { ...original, missing: [], border: generated.border };
}
