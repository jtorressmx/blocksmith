import { z } from 'zod';

import { SEA_LEVEL, worldLayers } from '../../shared/layers.ts';
import type { Point } from '../../shared/types.ts';
import { type BedrockCatalog, bedrockInput, fromBedrock, nativeState } from '../game/bedrock.ts';
import { resources } from '../game/resources.ts';
import { formatState, parse } from '../game/state.ts';
import { entities } from './entity-schema.ts';
import type { Blueprint } from './geometry.ts';
import { MAX_BLOCKS, UserError, volume } from './limits.ts';
import { readStructure } from './reader.ts';
import { dyes, structureCatalog } from './structure.ts';

const vector = z.instanceof(Int32Array).refine((v) => v.length === 3);
const block = z.object({
   name: z.string().regex(/^minecraft:[a-z0-9_]+$/),
   states: z.record(
      z.string().regex(/^(?:minecraft:)?[a-z0-9_]+$/),
      z.union([z.int(), z.string().regex(/^[a-z0-9_]+$/)])
   ),
   version: z.int().positive(),
   BlocksmithState: z.string().max(512).optional(),
});
const data = z.strictObject({
   id: z.enum(['Bed', 'Banner', 'FlowerPot', 'PotentSulfurBlock', 'Chest', 'Barrel', 'EnderChest']),
   x: z.int().optional(),
   y: z.int().optional(),
   z: z.int().optional(),
   isMovable: z.int().optional(),
   Base: z.int().min(0).max(15).optional(),
   color: z.int().min(0).max(15).optional(),
   PlantBlock: block.optional(),
   Items: z.array(z.unknown()).max(0).optional(),
   Patterns: z.array(z.unknown()).max(0).optional(),
   pairx: z.int().optional(),
   pairz: z.int().optional(),
   pairlead: z.int().optional(),
});
const positionData = z.strictObject({
   block_entity_data: data.optional(),
   tick_queue_data: z.array(z.object({ tick_delay: z.int() })).optional(),
});
const file = z.object({
   format_version: z.literal([1, 2]),
   compression: z.literal([0, 1]).optional(),
   size: vector,
   structure_world_origin: vector,
   BlocksmithOriginY: z.literal([0, SEA_LEVEL]).optional(),
   structure: z.object({
      block_indices: z.array(z.instanceof(Int32Array)).min(1).max(2),
      entities: z
         .array(
            z.object({
               identifier: z.string().regex(/^minecraft:[a-z0-9_]+$/),
               Pos: z.tuple([z.number(), z.number(), z.number()]),
               Rotation: z.tuple([z.number(), z.number()]).optional(),
            })
         )
         .max(128),
      palette: z.object({
         default: z.object({
            block_palette: z.array(block).nonempty(),
            block_position_data: z.record(z.string().regex(/^(?:0|[1-9]\d*)$/), positionData),
         }),
      }),
   }),
});

/** Translate typed Bedrock properties, preserving hints only for the same native permutation.
 * @param catalog Target release registry.
 * @param entry Validated palette compound.
 * @returns Effective state and original placement constraints, or undefined for air.
 */
function placement(catalog: BedrockCatalog, entry: z.infer<typeof block>) {
   const name = entry.name.slice(10);
   if (name === 'air' && !Object.keys(entry.states).length) return;
   const native = catalog.native.get(name);
   const fields: Record<string, string> = {};
   for (const [key, value] of Object.entries(entry.states)) {
      const domain =
         native && Object.hasOwn(native.properties, key) ? native.properties[key] : undefined;
      fields[key] = String(
         domain?.includes('true') && (value === 0 || value === 1) ? Boolean(value) : value
      );
   }
   const state = fromBedrock(catalog, name, fields);
   const hint = entry.BlocksmithState;
   if (hint && catalog.forward.get(hint) === nativeState(catalog, state))
      return { state: hint, input: hint };
   return { state, input: bedrockInput(catalog, name, fields) };
}

/** Apply native block entity colors and plants while excluding inventories and commands.
 * @param catalog Registry for the target release.
 * @param state Normalized primary material.
 * @param tag Validated per-position block entity fields.
 * @returns Placement including its decorative variant.
 */
function decorate(catalog: BedrockCatalog, state: string, tag: z.infer<typeof data>): string {
   const id = nativeState(catalog, state).name;
   if (tag.id === 'Bed' && id === 'bed' && tag.color !== undefined)
      return state.replace(/^minecraft:\w+_bed/, 'minecraft:' + dyes[tag.color] + '_bed');
   if (
      tag.id === 'Banner' &&
      (id === 'standing_banner' || id === 'wall_banner') &&
      tag.Base !== undefined
   )
      return state.replace(
         /^minecraft:\w+?(?=_(?:wall_)?banner)/,
         'minecraft:' + dyes[15 - tag.Base]
      );
   if (tag.id === 'FlowerPot' && id === 'flower_pot') {
      if (!tag.PlantBlock) return state;
      const plant = placement(catalog, tag.PlantBlock)?.state.slice(10).split('[')[0];
      if (!plant) return state;
      return 'minecraft:potted_' + plant.replace(/azalea$/, 'azalea_bush');
   }
   if (
      (tag.id === 'PotentSulfurBlock' && id === 'potent_sulfur') ||
      (tag.id === 'Chest' && (id === 'chest' || id === 'trapped_chest')) ||
      (tag.id === 'Barrel' && id === 'barrel') ||
      (tag.id === 'EnderChest' && id === 'ender_chest')
   )
      return state;
   throw new UserError('Los datos adicionales no corresponden al bloque de Bedrock.');
}

/** Decode static blocks, source water and supported decorative figures.
 * @param version Selected Bedrock registry key.
 * @param bytes Bounded Bedrock file, in format 1 or 2.
 * @returns Sparse placement instructions with local coordinates unless a Blocksmith origin was saved.
 */
export function parseStructure(version: string, bytes: Buffer): Blueprint {
   const catalog = structureCatalog(version);
   const parsed = file.safeParse(readStructure(bytes));
   if (!parsed.success)
      throw new UserError(
         'Se requiere un .mcstructure de formato 1 o 2 sin inventarios, patrones ni datos de bloque incompatibles.'
      );
   const {
      size,
      structure,
      structure_world_origin: origin,
      BlocksmithOriginY: reference,
   } = parsed.data;
   const [primary, secondary] = structure.block_indices;
   const total = volume([size[0], size[1], size[2]]);
   if (
      primary.length !== total ||
      (secondary && secondary.length !== total) ||
      (!secondary && parsed.data.format_version === 1)
   )
      throw new UserError('Las capas no coinciden con las dimensiones de la estructura.');
   const base: Point = reference === undefined ? [0, 0, 0] : [origin[0], origin[1], origin[2]];
   const { block_palette, block_position_data: positions } = structure.palette.default;
   if (Object.keys(positions).some((key) => Number(key) >= total))
      throw new UserError('La estructura contiene datos fuera de sus límites.');
   const states = block_palette.map((entry) => placement(catalog, entry));
   const result: Blueprint = { palette: [], blocks: [] };
   if (reference === SEA_LEVEL) result.layers = worldLayers(catalog.installation);
   const ids = new Map<string, number>();
   const submerged = new Map<string, string>();
   for (let cell = 0; cell < total; cell++) {
      const a = primary[cell],
         b = secondary?.[cell] ?? -1;
      if (a < -1 || a >= states.length || b < -1 || b >= states.length)
         throw new UserError('El índice del bloque no existe en la paleta de Bedrock.');
      const source = states[a];
      let state = source?.state;
      const liquid = states[b]?.state;
      const tag = positions[cell]?.block_entity_data;
      if (tag) {
         if (!state) throw new UserError('La estructura contiene datos en una celda vacía.');
         state = decorate(catalog, state, tag);
      }
      if (liquid && liquid !== 'minecraft:water[level=0]')
         throw new UserError('La segunda capa solo admite agua de origen.');
      if (!state) state = liquid;
      else if (!/^minecraft:(?:kelp|kelp_plant|seagrass|tall_seagrass)(?:\[|$)/.test(state)) {
         if (liquid && state.includes('type=double'))
            throw new UserError('Una losa doble ocupa toda la celda y no admite agua.');
         if (liquid && !state.includes('waterlogged=true')) {
            let wet = submerged.get(state);
            if (!wet) {
               const host = parse(resources(version), state);
               if (!host.fields.waterlogged || host.fields.type === 'double')
                  throw new UserError('La estructura contiene agua en un bloque incompatible.');
               wet = formatState(host.entry.info.id, { ...host.fields, waterlogged: 'true' });
               submerged.set(state, wet);
            }
            state = wet;
         } else if (!liquid) state = state.replace('waterlogged=true', 'waterlogged=false');
      }
      if (!state) continue;
      if (result.blocks.length >= MAX_BLOCKS)
         throw new UserError('Cada proyecto admite hasta 250 000 bloques.');
      const input = source?.state === state ? source.input : state;
      let index = ids.get(input);
      if (index === undefined) {
         index = result.palette.push(input) - 1;
         ids.set(input, index);
      }
      const column = Math.floor(cell / size[2]);
      result.blocks.push([
         base[0] + Math.floor(column / size[1]),
         base[1] + (column % size[1]),
         base[2] + (cell % size[2]),
         index,
      ]);
   }
   if (!result.blocks.length) throw new UserError('El archivo no contiene bloques.');
   if (structure.entities.length) {
      const figures = entities.safeParse(
         structure.entities.map(({ identifier, Pos, Rotation }) => ({
            id: identifier.slice(10).replace(/^villager_v2$/, 'villager'),
            position: Pos.map((value, axis) => value - origin[axis] + base[axis]),
            yaw: (Rotation?.[0] ?? 0) % 360,
         }))
      );
      if (!figures.success)
         throw new UserError('La estructura contiene entidades o posiciones no compatibles.');
      result.entities = figures.data;
   }
   return result;
}
