import type { Build } from './types.ts';

export const worldVersion = '26.4.1';
export const bedrockWorldVersion = 'bedrock:1.26.70';
export const width = 64;
export const plane = width * width;
export const volume = plane * 384;
export const caveAir = 65535;
export const voidAir = 65534;

export type TerrainSupport = {
   dimension: 'overworld';
   sources: ('seed' | 'random' | 'save')[];
   width: number;
   minTarget: number;
   maxTarget: number;
   bedrockServer?: string;
};

export type Buried = { world: Overworld; cells: Uint16Array; start: number };
export type WorldOptions = { seed?: string; save?: string; x: number; z: number };
export type Overworld = { x: number; z: number; target?: [number, number] } & (
   { seed: string; save?: never } | { save: string; seed?: never }
);
export type TerrainData = {
   palette: string[];
   states: string[];
   biomes?: string[];
   border?: string[];
   sourceSeed?: string;
   cells: Uint16Array;
};

/** Recover the requested build location, including older projects stored only by chunk.
 * @param world Saved fragment origin and optional exact location.
 * @returns East and south coordinates for the proposed build.
 */
export function buildTarget(world: Overworld): [number, number] {
   return world.target ?? [world.x + width / 2, world.z + width / 2];
}

/** Accept only exact signed 64-bit seeds, including zero.
 * @param seed Decimal text from the form or MCP request.
 * @returns True when Java can represent the complete integer.
 */
export function validSeed(seed: string) {
   return /^-?\d{1,19}$/.test(seed) && BigInt.asIntN(64, BigInt(seed)) === BigInt(seed);
}

/** Locate a cell in the full-height fragment.
 * @param world Absolute coordinates of the northwestern corner and original seed.
 * @param x East coordinate.
 * @param y Block elevation.
 * @param z South coordinate.
 * @returns X-fastest index, or -1 outside the generated region.
 */
export function cellIndex(world: Overworld, x: number, y: number, z: number) {
   x -= world.x;
   z -= world.z;
   if (x < 0 || x >= width || z < 0 || z >= width || y < -64 || y > 319) return -1;
   return (y + 64) * plane + z * width + x;
}

/** Read the bounded palette and little-endian indices shared by storage and the viewer.
 * @param bytes Inflated binary payload.
 * @returns Validated palette and zero-copy occupancy on little-endian hosts.
 */
export function unpackTerrain(bytes: Uint8Array): TerrainData {
   const end = volume * 2;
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
   const cells = new Uint16Array(bytes.buffer, bytes.byteOffset, volume);
   for (let i = 0; i < volume; i++)
      if (cells[i] < voidAir && cells[i] > keys.palette.length)
         throw new Error('El terreno está incompleto.');
   const sourceSeed = 'sourceSeed' in keys ? keys.sourceSeed : undefined;
   const border = 'border' in keys ? keys.border : undefined;
   if (sourceSeed !== undefined && (typeof sourceSeed !== 'string' || !validSeed(sourceSeed)))
      throw new Error('La semilla de origen no es válida.');
   if (
      border !== undefined &&
      (!Array.isArray(border) ||
         border.length !== 4 * (width / 16 + 1) ||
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
      sourceSeed,
      border: border as string[] | undefined,
      biomes: biomes as string[] | undefined,
   };
}

/** Overlay construction and explicit excavation without modifying the shared base.
 * @param build Editable blocks, persistent cuts and world coordinates.
 * @param data Cached terrain cells with one-based state indices.
 * @param opaque One-based mask of full opaque cubes. Keep a column per section for cut indexing.
 * @returns A render-only snapshot with construction palette indices and the model prefix length preserved.
 */
export function composeTerrain(
   build: Build,
   data: TerrainData,
   opaque?: Uint8Array
): Build & { buried?: Buried; modelCount?: number } {
   const world = build.world;
   if (!world) return build;
   const palette = build.palette.concat(data.palette);
   const blocks = build.blocks.slice();
   const cells = data.cells.slice();
   for (const index of build.excavated ?? []) cells[index] = 0;
   for (const [x, y, z] of blocks) {
      const index = cellIndex(world, x, y, z);
      if (index >= 0) cells[index] = 0;
   }
   const start = build.palette.length - 1;
   const buried = opaque ? { world, start, cells: new Uint16Array(volume) } : undefined;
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
