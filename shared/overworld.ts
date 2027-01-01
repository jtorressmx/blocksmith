import { type BiomeMap, biomeMask, mapRadius, playable } from './biome.ts';
import type { box } from './map.ts';
import type { Build } from './types.ts';

export const worldVersion = '26.4.1';
export const bedrockWorldVersion = 'bedrock:1.26.70';
export const defaultRadius = 2;
export const maxRadius = 4;
export const width = defaultRadius * 32;
export const maxVolume = (mapRadius * 32) ** 2 * 384;
export const terrainMarker = 0x42535732;

/** Resolve the side in blocks, preserving old four-by-four chunk snapshots.
 * @param world Source settings with optional radius in chunks.
 * @param world.radius Number of chunks on each side of the aligned center.
 * @returns Even number of full chunks expressed in blocks.
 */
export function terrainWidth(world: { radius?: number }) {
   return (world.radius ?? defaultRadius) * 32;
}

/** Count loaded columns, including full squares stored without an explicit selection.
 * @param world Project site, absent for a standalone model.
 * @returns Coverage that increases whenever saved chunks are added.
 */
export function terrainChunks(world?: Overworld) {
   return world ? (world.chunks?.length ?? (terrainWidth(world) / 16) ** 2) : 0;
}

export const caveAir = 65535;
export const voidAir = 65534;

export type FlatSource = { layers: { block: string; height: number }[]; biome: string | number };
export type ChunkPosition = [number, number];
export type WorldSelection = {
   margin?: number;
   version: string;
   save: string;
   x: number;
   z: number;
   radius: number;
};
export type WorldPreview = {
   x: number;
   z: number;
   width: number;
   saved: number;
   prepared: ChunkPosition[];
   missing: [number, number][];
   canGenerate: boolean;
   height?: number;
   range?: [number, number];
   image: string;
};
export type WorldInfo = {
   save: string;
   name: string;
   edition: 'java' | 'bedrock';
   release?: string;
   seed?: string;
   spawn: [number, number];
   modified: number;
   imported?: boolean;
   canGenerate: boolean;
   flat?: boolean;
   issue?: string;
};
export type TerrainSupport = {
   dimension: 'overworld';
   sources: ('seed' | 'random' | 'save')[];
   width: number;
   minTarget: number;
   maxTarget: number;
   bedrockServer?: string;
};

export type Buried = { world: Overworld; cells: Uint16Array; start: number };
export type WorldOptions = {
   chunks?: ChunkPosition[];
   savedOnly?: boolean;
   radius?: number;
   seed?: string;
   save?: string;
   x: number;
   z: number;
};
export type Overworld = {
   chunks?: ChunkPosition[];
   generated?: number;
   radius?: number;
   x: number;
   z: number;
   target?: [number, number];
} & (
   | { seed: string; save?: never; biomeMap?: never }
   | { save: string; seed?: never; biomeMap?: never }
   | { biomeMap: BiomeMap; seed?: never; save?: never; target: [number, number]; radius: number }
);
export type TerrainData = {
   palette: string[];
   states: string[];
   biomes?: string[];
   border?: string[];
   sourceSeed?: string;
   flat?: FlatSource;
   cells: Uint16Array;
};

/** Snap the marker to the nearest selected block when the center chunk is excluded.
 * @param east Requested block X coordinate.
 * @param south Requested block Z coordinate.
 * @param chunks Included absolute chunk columns in row order.
 * @returns A valid target or undefined for an empty selection.
 */
export function selectedTarget(east: number, south: number, chunks: ChunkPosition[]) {
   let target: [number, number] | undefined,
      nearest = Infinity;
   for (const [cx, cz] of chunks) {
      const x = Math.max(cx * 16, Math.min(cx * 16 + 15, east)),
         z = Math.max(cz * 16, Math.min(cz * 16 + 15, south));
      const distance = (x - east) ** 2 + (z - south) ** 2;
      if (distance < nearest) {
         nearest = distance;
         target = [x, z];
      }
   }
   return target;
}

/** Recover the requested build location, including older projects stored only by chunk.
 * @param world Saved fragment origin and optional exact location.
 * @returns East and south coordinates for the proposed build.
 */
export function buildTarget(world: Overworld): [number, number] {
   const width = terrainWidth(world);
   return world.target ?? [world.x + width / 2, world.z + width / 2];
}

/** Accept only exact signed 64-bit seeds, including zero.
 * @param seed Decimal text from the form or MCP request.
 * @returns True when Java can represent the complete integer.
 */
export function validSeed(seed: string) {
   return /^-?\d{1,19}$/.test(seed) && BigInt.asIntN(64, BigInt(seed)) === BigInt(seed);
}

const selections = new WeakMap<Overworld, Uint8Array>();

/** Check whether a chunk belongs to the loaded site, including nonrectangular selections.
 * @param world Immutable site settings.
 * @param index Row-major chunk offset in the bounding square.
 * @returns True for selected chunks and for legacy full-square projects.
 */
export function includesChunk(world: Overworld, index: number) {
   if (!world.chunks) return true;
   let mask = selections.get(world);
   if (!mask) {
      const side = terrainWidth(world) / 16;
      mask = new Uint8Array(side * side);
      for (const [x, z] of world.chunks) mask[(z - world.z / 16) * side + x - world.x / 16] = 1;
      selections.set(world, mask);
   }
   return mask[index] === 1;
}

/** Locate a cell in the full-height fragment.
 * @param world Absolute coordinates of the northwestern corner and original seed.
 * @param x East coordinate.
 * @param y Block elevation.
 * @param z South coordinate.
 * @returns X-fastest index, or -1 outside the generated region.
 */
export function cellIndex(world: Overworld, x: number, y: number, z: number) {
   const width = terrainWidth(world);
   x -= world.x;
   z -= world.z;
   if (x < 0 || x >= width || z < 0 || z >= width || y < -64 || y > 319) return -1;
   if (world.chunks && !includesChunk(world, (z >> 4) * (width / 16) + (x >> 4))) return -1;
   if (world.biomeMap && biomeMask(world.biomeMap.outline, width)[z * width + x] !== playable)
      return -1;
   return (y + 64) * width * width + z * width + x;
}

/** Read the bounded palette and little-endian indices shared by storage and the viewer.
 * @param bytes Inflated binary payload.
 * @returns Validated palette and zero-copy occupancy on little-endian hosts.
 */
export function unpackTerrain(bytes: Uint8Array): TerrainData {
   const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
   const start = header.getUint32(0, true) === terrainMarker ? 8 : 0;
   const size = start ? header.getUint32(4, true) : width;
   if (!size || size % 32 || size > mapRadius * 32) throw new Error('Radio de terreno no válido.');
   const volume = size * size * 384;
   const end = start + volume * 2;
   const keys: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(end)));
   /** Validate namespaced state arrays from the binary payload.
    * @param value Decoded property.
    * @returns Whether all entries are Minecraft state keys.
    */
   function valid(value: unknown): value is string[] {
      return (
         Array.isArray(value) &&
         value.length > 0 &&
         value.length < voidAir &&
         value.every((key: unknown) => typeof key === 'string' && key.startsWith('minecraft:'))
      );
   }
   if (
      !keys ||
      typeof keys !== 'object' ||
      !('palette' in keys) ||
      !('states' in keys) ||
      !valid(keys.palette) ||
      !valid(keys.states) ||
      keys.palette.length !== keys.states.length
   )
      throw new Error('La paleta del terreno está dañada.');
   const cells = new Uint16Array(bytes.buffer, bytes.byteOffset + start, volume);
   for (let i = 0; i < volume; i++)
      if (cells[i] < voidAir && cells[i] > keys.palette.length)
         throw new Error('El terreno está incompleto.');
   const flat = 'flat' in keys ? keys.flat : undefined;
   if (
      flat !== undefined &&
      (!flat ||
         typeof flat !== 'object' ||
         !('biome' in flat) ||
         !('layers' in flat) ||
         !(typeof flat.biome === 'string' || typeof flat.biome === 'number') ||
         !Array.isArray(flat.layers) ||
         flat.layers.length > 384 ||
         !flat.layers.every(
            (v: unknown) =>
               !!v &&
               typeof v === 'object' &&
               'block' in v &&
               typeof v.block === 'string' &&
               'height' in v &&
               typeof v.height === 'number' &&
               v.height > 0 &&
               v.height <= 384
         ))
   )
      throw new Error('Capas de terreno dañadas.');
   const sourceSeed = 'sourceSeed' in keys ? keys.sourceSeed : undefined;
   const border = 'border' in keys ? keys.border : undefined;
   if (sourceSeed !== undefined && (typeof sourceSeed !== 'string' || !validSeed(sourceSeed)))
      throw new Error('La semilla de origen no es válida.');
   if (
      border !== undefined &&
      (!Array.isArray(border) ||
         border.length !== 4 * (size / 16 + 1) ||
         !border.every((v: unknown) => typeof v === 'string' && v.length > 0 && v.length < 1400000))
   )
      throw new Error('El borde del terreno está dañado.');
   const biomes = 'biomes' in keys ? keys.biomes : undefined;
   if (
      biomes !== undefined &&
      (!Array.isArray(biomes) || !biomes.every((v: unknown) => typeof v === 'string'))
   )
      throw new Error('Los biomas del terreno están dañados.');
   return {
      palette: keys.palette,
      states: keys.states,
      cells,
      flat: flat as FlatSource | undefined,
      sourceSeed,
      border: border as string[] | undefined,
      biomes: biomes as string[] | undefined,
   };
}

/** Identify solid non-emissive models that can safely hide an enclosed voxel.
 * @param models Terrain palette in cell order, using raw or baked faces.
 * @returns One-based occupancy mask with zero reserved for air.
 */
export function terrainMask(
   models: { opaque: boolean; emission: number; faces: { cull?: unknown }[] }[]
) {
   const mask = new Uint8Array(models.length + 1);
   for (const [i, model] of models.entries()) {
      if (model.opaque && !model.emission && model.faces.every((face) => face.cull))
         mask[i + 1] = 1;
   }
   return mask;
}

/** Overlay construction and explicit excavation without modifying the shared base.
 * @param build Editable blocks, persistent cuts and world coordinates.
 * @param data Cached terrain cells with one-based state indices.
 * @param opaque One-based mask of full opaque cubes. Keep a column per section for cut indexing.
 * @param clip Inclusive bounds of a terrain cut, applied before culling hidden voxels.
 * @returns A render-only snapshot with construction palette indices and the model prefix length preserved.
 */
export function composeTerrain(
   build: Build,
   data: TerrainData,
   opaque?: Uint8Array,
   clip?: ReturnType<typeof box>
): Build & { buried?: Buried; modelCount?: number } {
   const world = build.world;
   if (!world) return build;
   const width = terrainWidth(world);
   const plane = width * width;
   if (data.cells.length !== plane * 384) throw new Error('El terreno no coincide con su radio.');
   const palette = build.palette.concat(data.palette);
   const blocks = build.blocks.slice();
   const cells = data.cells.slice();
   if (clip) {
      const left = Math.max(0, Math.min(width, clip.x0 - world.x));
      const end = Math.max(0, Math.min(width, clip.x1 - world.x + 1));
      for (let y = -64; y <= 319; y++) {
         const offset = (y + 64) * plane;
         if (y < clip.y0 || y > clip.y1) {
            cells.fill(0, offset, offset + plane);
            continue;
         }
         for (let z = 0; z < width; z++) {
            const row = offset + z * width;
            if (world.z + z < clip.z0 || world.z + z > clip.z1) cells.fill(0, row, row + width);
            else {
               cells.fill(0, row, row + left);
               cells.fill(0, row + end, row + width);
            }
         }
      }
   }
   for (const index of build.excavated ?? []) cells[index] = 0;
   for (const [x, y, z] of blocks) {
      const index = cellIndex(world, x, y, z);
      if (index >= 0) cells[index] = 0;
   }
   const start = build.palette.length - 1;
   const buried = opaque ? { world, start, cells: new Uint16Array(cells.length) } : undefined;
   for (let i = 0; i < cells.length; i++) {
      const state = cells[i];
      if (!state || state >= voidAir) continue;
      const x = i % width,
         z = Math.floor((i % plane) / width);
      if (
         opaque &&
         buried &&
         opaque[state] &&
         x > 0 &&
         x < width - 1 &&
         z > 0 &&
         z < width - 1 &&
         (x % 16 || z % 16) &&
         opaque[cells[i - 1]] &&
         opaque[cells[i + 1]] &&
         opaque[cells[i - width]] &&
         opaque[cells[i + width]] &&
         opaque[cells[i - plane]] &&
         opaque[cells[i + plane]]
      ) {
         buried.cells[i] = state;
         continue;
      }
      blocks.push([world.x + x, Math.floor(i / plane) - 64, world.z + z, start + state]);
   }
   return {
      ...build,
      blocks,
      palette,
      count: blocks.length,
      buried,
      modelCount: build.blocks.length,
   };
}

export const worldTypes = ['terrain', 'flat', 'void'] as const;
export type WorldType = (typeof worldTypes)[number];

/** Select the compatible save layout for an installed project release.
 * @param version Qualified installation key from the project library.
 * @returns Native world extension, or undefined for unsupported Java formats.
 */
export function worldFormat(version: string): 'mcworld' | 'zip' | undefined {
   if (version.startsWith('bedrock:')) return 'mcworld';
   if (version === worldVersion || /^1\.(?:18|19|20|21)(?:\.[1-8])?$/.test(version)) return 'zip';
}
