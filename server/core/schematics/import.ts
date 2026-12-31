import { z } from 'zod';

import { overworld, SEA_LEVEL } from '../../../shared/layers.ts';
import type { Point } from '../../../shared/types.ts';
import { record } from '../../game/resources/json.ts';
import { entities } from '../editing/entity-schema.ts';
import type { Blueprint } from '../geometry.ts';
import { MAX_VOLUME, UserError, volume } from '../limits.ts';
import { readNbt } from './reader.ts';
import { unpack } from './unpack.ts';

const root = z.object({
   Version: z.int().min(4).max(7),
   MinecraftDataVersion: z.int().positive(),
   Metadata: z.unknown().optional(),
   Regions: z.record(z.string(), z.unknown()),
});

const vector = z.object({ x: z.int(), y: z.int(), z: z.int() });
const word = z.string().regex(/^[a-z0-9_]+$/);
const state = z.object({
   Name: z.string().regex(/^minecraft:[a-z0-9_]+$/),
   Properties: z.record(word, word).optional(),
});
const figure = z.object({
   id: z.string().regex(/^minecraft:[a-z0-9_]+$/),
   Pos: z.tuple([z.number(), z.number(), z.number()]),
   Rotation: z.tuple([z.number(), z.number()]).optional(),
});
const region = z.object({
   Position: vector,
   Size: vector,
   BlockStatePalette: z.array(state).nonempty(),
   BlockStates: z.instanceof(Buffer),
   Entities: z.array(figure).max(128).optional(),
   TileEntities: z.array(z.unknown()).optional(),
   PendingBlockTicks: z.array(z.unknown()).optional(),
   PendingFluidTicks: z.array(z.unknown()).optional(),
});

/**
 * Reassemble a Java state for validation against the installed catalog.
 * @param entry Namespaced block and optional string properties.
 * @returns A Minecraft block command argument.
 */
function commandState(entry: z.infer<typeof state>): string {
   const pairs = Object.entries(entry.Properties ?? {}).map(([key, value]) => key + '=' + value);
   return pairs.length ? entry.Name + '[' + pairs.join(',') + ']' : entry.Name;
}

/**
 * Recover blocks and decorative poses, restoring absolute heights only for world-aware exports.
 * @param bytes Gzipped Litematica document.
 * @param dataVersion World version required by the destination installation.
 * @returns Block placements and their as-yet unvalidated palette.
 */
export function parseSchematic(bytes: Buffer, dataVersion: number): Blueprint {
   const parsed = root.safeParse(readNbt(bytes));
   if (!parsed.success) throw new UserError('Se requiere un archivo Litematica de formato 4 a 7.');
   if (parsed.data.MinecraftDataVersion !== dataVersion) {
      throw new UserError(
         'El archivo usa DataVersion ' +
            parsed.data.MinecraftDataVersion +
            '. Elige la instalación de Java correspondiente.'
      );
   }
   const build: Blueprint = { palette: [], blocks: [] };
   const { Metadata } = parsed.data;
   if (record(Metadata) && Metadata.BlocksmithOriginY === SEA_LEVEL)
      build.layers = overworld(dataVersion);
   const placements: unknown[] = [];
   let total = 0;
   for (const item of Object.values(parsed.data.Regions)) {
      const result = region.safeParse(item);
      if (!result.success)
         throw new UserError('La región contiene datos inválidos o bloques de mods.');
      const {
         Position,
         Size,
         BlockStatePalette,
         BlockStates,
         Entities,
         TileEntities,
         PendingBlockTicks,
         PendingFluidTicks,
      } = result.data;
      if (TileEntities?.length || PendingBlockTicks?.length || PendingFluidTicks?.length) {
         throw new UserError(
            'El archivo contiene datos adicionales de bloques o actualizaciones pendientes.'
         );
      }
      const y = Position.y + (build.layers?.seaLevel ?? 0);
      for (const { id, Pos, Rotation } of Entities ?? []) {
         if (placements.length >= 128)
            throw new UserError('Cada proyecto admite hasta 128 entidades.');
         placements.push({
            id: id.slice('minecraft:'.length),
            position: [Position.x + Pos[0], y + Pos[1], Position.z + Pos[2]],
            yaw: (Rotation?.[0] ?? 0) % 360,
         });
      }
      const size: Point = [Size.x, Size.y, Size.z];
      total += volume([Math.abs(Size.x), Math.abs(Size.y), Math.abs(Size.z)]);
      if (total > MAX_VOLUME) throw new UserError('Las regiones superan 16 777 216 posiciones.');
      unpack(
         build,
         [Position.x, y, Position.z],
         size,
         BlockStatePalette.map(commandState),
         BlockStates
      );
   }
   if (!build.blocks.length) throw new UserError('El archivo no contiene bloques.');
   if (placements.length) {
      const population = entities.safeParse(placements);
      if (!population.success)
         throw new UserError(
            'El archivo contiene especies no compatibles o entidades fuera de los límites.'
         );
      build.entities = population.data;
   }
   return build;
}
