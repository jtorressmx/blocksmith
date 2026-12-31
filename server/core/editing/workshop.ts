import { z } from 'zod';

import { blockProblem } from '../../../shared/block-mod.ts';
import { sides } from '../../../shared/faces.ts';
import type { Build, Entity } from '../../../shared/types.ts';
import { minecraftVersion, versionLabel } from '../../../shared/versions.ts';
import {
   figureKey,
   type ModelReference,
   type WorkshopPalette,
   workshopKey,
} from '../../../shared/workshop-placement.ts';
import { UserError } from '../limits.ts';
import { modelTexture } from '../workshop/model-export.ts';
import {
   checkDesign,
   modelSize,
   modelTarget,
   pixelsPerBlock,
   selection,
   selectModel,
} from '../workshop/model-schema.ts';
import { readModelSnapshot } from '../workshop/models.ts';

export const modelReference = modelTarget.extend({ selection: selection.optional() });
const number = z.int().min(0).max(1024);
const rect = z.object({
   u: number,
   v: number,
   width: number.positive(),
   height: number.positive(),
});
const part = z.object({
   at: z.tuple([number, number, number]),
   size: modelSize,
   regions: z.partialRecord(z.enum(sides), rect),
});
const asset = z.strictObject({
   model: modelReference,
   name: z.string().max(256),
   size: modelSize,
   scale: pixelsPerBlock,
   emission: z.int().min(0).max(15),
   side: number.min(16),
   png: z.base64().max(2 * 1024 * 1024),
   parts: z.array(part).min(1).max(2048),
});
export const workshopPalette = z
   .record(z.string().max(192), asset)
   .refine((entries) =>
      Object.entries(entries).every(
         ([key, value]) => key === workshopKey(value.model, key.startsWith('entity:'))
      )
   );

/** Freeze only the chosen appearance, without retaining workshop drafts, media or mutable links.
 * @param palette Private copy of the snapshot's appearances for this batch.
 * @param version Exact installation key of the receiving construction.
 * @param model Published model identifier, expected revision and optional appearance.
 * @param entity Use a decorative figure instead of a collidable unit block.
 * @returns Reusable key for this pinned appearance, including after its publication changes.
 */
export function pinModel(
   palette: WorkshopPalette,
   version: string,
   model: ModelReference,
   entity: boolean
) {
   const key = workshopKey(model, entity);
   if (palette[key]) return key;
   const { info, family } = readModelSnapshot(model.id, model.revision);
   const { edition, release } = minecraftVersion(version);
   const { purpose, mod } = family;
   const target = purpose?.target;
   if (
      (target?.edition && target.edition !== edition) ||
      (target?.version && target.version !== release) ||
      (mod && mod.target !== (edition === 'java' ? 'fabric:' : 'bedrock:') + release)
   )
      throw new UserError('El modelo no corresponde a Minecraft ' + versionLabel(version) + '.');
   const { design, variant, state } = selectModel(family, model.selection);
   if (!entity) {
      const problem = blockProblem(family, design);
      if (problem) throw new UserError(problem + ' Para una figura decorativa usa set_entities.');
   }
   const frame = checkDesign(design);
   const scale = family.pixelsPerBlock ?? 16;
   if (Math.max(...frame.size) / scale > 16)
      throw new UserError('La figura supera los 16 bloques. Ajusta la escala del modelo.');
   const { elements, size: side, png } = modelTexture(frame);
   const parts = [];
   for (const element of elements) {
      if (parts.length >= 2048)
         throw new UserError('Simplifica la figura a un máximo de 2048 prismas.');
      parts.push(element);
   }
   const result = asset.safeParse({
      model,
      name: [info.name, variant?.name, state?.name].filter(Boolean).join(' · '),
      size: frame.size,
      scale,
      emission: !entity && mod?.kind === 'block' ? (mod.spec.light ?? 0) : 0,
      side,
      png: png.toString('base64'),
      parts,
   });
   if (!result.success)
      throw new UserError(
         'La apariencia es demasiado compleja para el plano. Reduce su textura o geometría.'
      );
   palette[key] = result.data;
   return key;
}

/** Keep only referenced textures and geometry, checking every key before saving or loading.
 * @param palette Effective or authored states of the selected build.
 * @param entities Current decorative population.
 * @param assets Available appearances, including any staged in this batch.
 * @returns The minimal snapshot table, absent for native-only projects.
 */
export function usedWorkshop(
   palette: string[],
   entities: Build['entities'],
   assets?: WorkshopPalette
) {
   const used: WorkshopPalette = {};
   const keys = new Set(
      palette.filter((state) => state.startsWith('workshop:')).map((state) => state.split('[')[0])
   );
   for (const entity of entities ?? []) if ('model' in entity) keys.add(figureKey(entity));
   if (!keys.size) return;
   for (const key of keys) {
      const entry = assets?.[key];
      if (!entry) throw new UserError('Falta una apariencia del taller en la construcción.');
      used[key] = entry;
   }
   return used;
}

/** Prevent native formats from silently dropping or misidentifying unregistered materials.
 * @param build Effective export selection, after cropping any requested zone.
 * @returns Native species after validating both the block and entity palettes.
 */
export function requireNative(build: Build): Entity[] {
   const figures = build.entities ?? [];
   if (
      build.palette.some((state) => state.startsWith('workshop:')) ||
      !figures.every((figure) => 'id' in figure)
   )
      throw new UserError(
         'Minecraft no reconoce los modelos locales del taller. Exporta una zona sin ellos o reemplázalos antes de exportar.'
      );
   return figures;
}
