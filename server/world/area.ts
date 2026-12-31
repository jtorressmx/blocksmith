import {
   bedrockWorldVersion,
   type ChunkPosition,
   type FlatSource,
   type Overworld,
   selectedTarget,
   terrainWidth,
   voidAir,
} from '../../shared/overworld.ts';
import { UserError } from '../core/limits.ts';
import { bedrock, fromBedrock } from '../game/resources/bedrock.ts';
import { formatState } from '../game/states/state-key.ts';
import { bedrockArea } from './bedrock.ts';
import { javaArea } from './regions.ts';
import type { Save } from './saves.ts';
import { reuseWindow } from './window.ts';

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

/** Resolve an explicit selection and reject repeats or coordinates outside the radius.
 * @param world Aligned bounds of the project or preview.
 * @param chunks Absolute chunk coordinates. Omit to include the entire window.
 * @returns Unique row-major column indices for the edition readers.
 */
export function chunkIndices(world: Overworld, chunks?: ChunkPosition[]) {
   const side = terrainWidth(world) / 16;
   if (!chunks) return new Set(Array.from({ length: side * side }, (_, i) => i));
   const requested = new Set<number>();
   for (const [cx, cz] of chunks) {
      const x = cx - world.x / 16,
         z = cz - world.z / 16;
      if (x < 0 || x >= side || z < 0 || z >= side || requested.has(z * side + x))
         throw new UserError('Elige chunks distintos dentro del radio de carga.');
      requested.add(z * side + x);
   }
   return requested;
}

/** Store only selected chunks and keep the build target inside a loaded chunk.
 * @param world Mutable settings before persistence.
 * @param indices Selected row-major offsets after filtering out unavailable chunks.
 * @returns Nothing. Full squares preserve their existing storage format.
 */
export function setSelection(world: Overworld, indices: Set<number>) {
   const side = terrainWidth(world) / 16;
   if (!indices.size) throw new UserError('No hay chunks seleccionados en esta zona.');
   if (indices.size === side * side) {
      delete world.chunks;
      return;
   }
   const [tx, tz] = world.target ?? [world.x, world.z];
   world.chunks = [...indices]
      .sort((a, b) => a - b)
      .map((i) => [world.x / 16 + (i % side), world.z / 16 + Math.floor(i / side)]);
   world.target = selectedTarget(tx, tz, world.chunks);
}

/** Read native columns with missing indices, never reclassifying damaged records as empty.
 * @param source Metadata and read-only directory.
 * @param world Aligned selection.
 * @param signal Cancellation propagated to the file readers.
 * @param indices Selected chunks, or the complete square by default.
 * @param preview Whether this full window should be kept briefly for panning and loading.
 * @returns Captured cells and chunk availability.
 */
export async function readArea(
   source: Save,
   world: Overworld,
   signal?: AbortSignal,
   indices = chunkIndices(world),
   preview = false
): Promise<Area> {
   try {
      const load = source.info.edition === 'bedrock' ? bedrockArea : javaArea;
      const requested = new Set(indices);
      const merge = await reuseWindow(source, world, requested, preview);
      signal?.throwIfAborted();
      const data = await load(source.directory, world, signal, requested);
      signal?.throwIfAborted();
      return await merge(data);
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
 * @returns A sparse volume with native states and uniform biome records for the full selection.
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
   return {
      cells,
      states,
      placements: catalog ? placements : undefined,
      missing: [],
      biomes: uniformBiomes(flat.biome, side * side),
   };
}

/** Encode one native climate throughout all 24 sections of each Overworld chunk.
 * @param id Namespaced Java biome key or numeric Bedrock storage ID.
 * @param chunks Number of chunk columns in the terrain buffer.
 * @returns Java section records or Bedrock Data3D payloads in row order.
 */
export function uniformBiomes(id: string | number, chunks: number) {
   if (typeof id === 'string') return Array<string>(chunks * 24).fill(id + '|');
   const biome = Buffer.alloc(28, 255);
   biome[0] = 1;
   biome.writeUInt32LE(id, 1);
   return Array<string>(chunks).fill(biome.toString('base64'));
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
