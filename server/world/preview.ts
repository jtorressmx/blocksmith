import { PNG } from 'pngjs';
import { z } from 'zod';

import {
   bedrockWorldVersion,
   worldVersion,
   terrainWidth,
   voidAir,
   type WorldPreview,
} from '../../shared/overworld.ts';
import { bounds, readArea } from './area.ts';
import { generate } from './generate.ts';
import { resolveSave } from './saves.ts';
import { chunkList, worldInput } from './storage.ts';
import { reuseGenerated } from './window.ts';

export const previewInput = z.strictObject({
   version: z.enum([worldVersion, bedrockWorldVersion]),
   save: z.string().min(1).max(255),
   x: worldInput.shape.x,
   z: worldInput.shape.z,
   radius: worldInput.shape.radius,
   margin: z.int().min(0).max(2).optional(),
});

export const prepareInput = previewInput.extend({ chunks: chunkList.optional() });

/** Generate the chosen missing chunks only after the user asks for an advance preview.
 * @param input Area, optional explicit selection and surrounding preview margin.
 * @param signal Cancellation when closing the picker.
 * @returns Updated coverage and map, without creating a project.
 */
export async function prepareArea(input: z.output<typeof prepareInput>, signal?: AbortSignal) {
   const { version, margin, chunks, ...options } = input;
   await generate(version, { ...options, chunks }, signal);
   return previewArea({ ...options, version, margin }, signal);
}

/** Approximate surface materials for the north-up area picker.
 * @param state Namespaced block identifier and optional properties.
 * @returns Packed RGB base color, shaded separately from elevation.
 */
function material(state: string) {
   const name = state.split('[')[0];
   if (/water|kelp|seagrass/.test(name)) return 0x437cbd;
   if (/lava|magma/.test(name)) return 0xed7439;
   if (/snow|quartz|white|calcite/.test(name)) return 0xe7ebee;
   if (/ice/.test(name)) return 0x91c9df;
   if (/leaves|vine|azalea/.test(name)) return 0x427844;
   if (/grass|fern|moss|flower|bamboo|cactus|crop/.test(name)) return 0x8fb65c;
   if (/sand|birch|end_stone/.test(name)) return 0xdec78e;
   if (/brick|terracotta|copper/.test(name)) return 0xb47658;
   if (/dirt|mud|soil|podzol/.test(name)) return 0x927254;
   if (/oak|planks|log|wood|spruce|chest/.test(name)) return 0xb9945f;
   if (/deepslate|coal|obsidian|black/.test(name)) return 0x555360;
   return 0x979896;
}

/** Sample the requested local columns without opening a generator or modifying the save.
 * @param input Edition, selection token, center and radius.
 * @param signal Optional cancellation when moving to a new center.
 * @returns Surface map with striped missing chunks and a compact availability report.
 */
export async function previewArea(
   input: z.output<typeof previewInput>,
   signal?: AbortSignal
): Promise<WorldPreview> {
   const source = resolveSave(input.version, input.save);
   const core = bounds(input);
   const margin = input.margin ?? 0;
   const world = {
      save: input.save,
      ...core,
      x: core.x - margin * 16,
      z: core.z - margin * 16,
      radius: core.radius + margin,
   };
   const disk = await readArea(source, world, signal, undefined, true);
   const { area, used } = reuseGenerated(source, world, disk);
   const width = terrainWidth(world),
      side = width / 16,
      plane = width * width;
   const missing = new Set(area.missing);
   const colors = area.states.map(material);
   const map = new PNG({ width, height: width });
   const heights = new Int16Array(plane).fill(-65);
   let lowest = 320,
      highest = -65;
   for (let i = 0; i < plane; i++) {
      const x = i % width,
         z = Math.floor(i / width);
      let color = 0x202328;
      if (missing.has((z >> 4) * side + (x >> 4))) color = (x + z) % 8 < 2 ? 0x565961 : 0x363940;
      else {
         for (let y = 383; y >= 0; y--) {
            const id = area.cells.readUInt16LE(2 * (i + y * plane));
            if (!id || id >= voidAir) continue;
            const height = y - 64;
            heights[i] = height;
            lowest = Math.min(lowest, height);
            highest = Math.max(highest, height);
            const north = z > 0 ? heights[i - width] : -65;
            const shade = north === -65 ? 0 : Math.max(-36, Math.min(32, (height - north) * 14));
            const rgb = colors[id - 1];
            color = 0;
            for (const shift of [16, 8, 0])
               color |= Math.min(255, Math.max(0, ((rgb >> shift) & 255) + shade)) << shift;
            break;
         }
      }
      map.data.writeUInt32BE(color * 256 + 255, i * 4);
   }
   const center = heights[(input.z - world.z) * width + input.x - world.x];
   return {
      x: world.x,
      z: world.z,
      width,
      saved: side * side - disk.missing.length,
      prepared: [...used.keys()].map((i) => [
         world.x / 16 + (i % side),
         world.z / 16 + Math.floor(i / side),
      ]),
      missing: area.missing.map((i) => [
         world.x / 16 + (i % side),
         world.z / 16 + Math.floor(i / side),
      ]),
      canGenerate: source.info.canGenerate,
      height: center === -65 ? undefined : center,
      range: lowest > highest ? undefined : [lowest, highest],
      image: PNG.sync.write(map).toString('base64'),
   };
}
