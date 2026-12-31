import { gzipSync } from 'node:zlib';

import { JAVA_118 } from '../../../shared/layers.ts';
import type { Build, Point } from '../../../shared/types.ts';
import { UserError, volume } from '../limits.ts';
import { requireNative } from '../editing/workshop.ts';
import { nbt } from './nbt.ts';
import { pack } from './packing.ts';

/**
 * Convert a vector to Litematica's named integer components.
 * @param point Coordinates or dimensions.
 * @returns An NBT compound.
 */
function xyz([x, y, z]: Point) {
   return { x, y, z };
}

/**
 * Split a normalized block state into an identifier and string properties.
 * @param state Fully qualified state, optionally including sorted properties.
 * @returns One palette compound.
 */
export function paletteEntry(state: string) {
   const [Name, suffix] = state.split('[');
   const Properties: Record<string, string> = {};
   if (suffix) {
      for (const pair of suffix.slice(0, -1).split(',')) {
         const [key, value] = pair.split('=');
         Properties[key] = value;
      }
   }
   return { Name, Properties };
}

/**
 * Write a Litematica region relative to sea level for world projects or the original local origin.
 * @param build Validated sparse construction, excluding air.
 * @param dataVersion Numeric Minecraft world version from the local client.
 * @returns A gzip-compressed Java schematic.
 */
export function schematic(build: Build, dataVersion: number): Buffer {
   const figures = requireNative(build);
   if (!build.count) throw new UserError('Añade bloques antes de exportar.');
   const { min, size, words } = pack(build);
   const originY = build.layers?.seaLevel ?? 0;
   const java1205 = 3837;
   return gzipSync(
      nbt({
         Version: dataVersion >= java1205 ? 7 : dataVersion >= JAVA_118 ? 6 : 5,
         SubVersion: 1,
         MinecraftDataVersion: dataVersion,
         Metadata: {
            Name: build.name,
            Author: 'Blocksmith',
            Description: '',
            RegionCount: 1,
            TimeCreated: BigInt(build.created),
            TimeModified: BigInt(build.updated),
            TotalBlocks: build.count,
            TotalVolume: volume(size),
            EnclosingSize: xyz(size),
            ...(build.layers && { BlocksmithOriginY: originY }),
         },
         Regions: {
            Build: {
               Position: xyz([min[0], min[1] - originY, min[2]]),
               Size: xyz(size),
               BlockStatePalette: ['minecraft:air', ...build.palette].map(paletteEntry),
               BlockStates: words,
               TileEntities: [],
               Entities: figures.map(({ id, position, yaw }) => ({
                  id: 'minecraft:' + id,
                  Pos: new Float64Array(position.map((value, axis) => value - min[axis])),
                  Rotation: new Float32Array([yaw, 0]),
               })),
               PendingBlockTicks: [],
               PendingFluidTicks: [],
            },
         },
      })
   );
}
