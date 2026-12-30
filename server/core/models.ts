import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type { ModelSummary, PublishedModel, VoxelDesign } from '../../shared/voxels.ts';
import { database } from './database.ts';
import { UserError } from './limits.ts';
import { modelPreview } from './model-preview.ts';
import { checkDesign, modelDesign, modelSize, modelStage } from './model-schema.ts';

const columns = 'id,revision,updated,name,stage,count,stepCount,size';
const metadata = z.object({
   id: z.uuid(),
   revision: z.int().positive(),
   updated: z.int(),
   name: z.string(),
   stage: modelStage,
   count: z.int().positive(),
   stepCount: z.int().positive(),
   size: z.string(),
});

/** Decode a public row without loading the design or thumbnail.
 * @param row SQLite result with the model metadata columns.
 * @returns Gallery entry with the original canvas dimensions.
 */
function summary(row: unknown): ModelSummary {
   const model = metadata.parse(row);
   return { ...model, size: modelSize.parse(JSON.parse(model.size)) };
}

/** List only models explicitly published by the agent. No inputs.
 * @returns Gallery summaries ordered by most recent publication.
 */
export function listModels(): ModelSummary[] {
   return database
      .prepare(`SELECT ${columns} FROM voxel_models ORDER BY updated DESC,rowid DESC`)
      .all()
      .map(summary);
}

/** Read a consistent snapshot of one public model.
 * @param id Published model identifier.
 * @returns Metadata, palette and all published steps of the same revision.
 */
export function readModel(id: string): PublishedModel {
   const row = database.prepare(`SELECT ${columns},design FROM voxel_models WHERE id=?`).get(id);
   if (!row) throw new UserError('El modelo no está disponible.');
   const design = modelDesign.parse(JSON.parse(z.string().parse(row.design)));
   return { ...summary(row), design };
}

/** Look up an image without transferring the design or returning an older cover.
 * @param id Published model identifier.
 * @param revision Revision shown on the card.
 * @returns Transparent PNG bytes for the matching publication.
 */
export function modelCover(id: string, revision: number) {
   const row = database
      .prepare('SELECT cover FROM voxel_models WHERE id=? AND revision=?')
      .get(id, revision);
   if (!row) throw new UserError('La vista previa ya no está disponible.');
   return z.instanceof(Uint8Array).parse(row.cover);
}

/** Prepare an immutable publication candidate outside the shared database.
 * @param name Validated model title.
 * @param design Parsed palette and steps selected for the workshop.
 * @returns A private candidate with a rendered thumbnail and verified voxel count.
 */
export function prepareModel(name: string, design: VoxelDesign) {
   const frame = checkDesign(design);
   return { name, design, count: frame.count, cover: modelPreview(frame) };
}

/** Publish a complete candidate atomically, rejecting stale replacements.
 * @param candidate Private result of a successful model preview.
 * @param stage Public sketch or finished model.
 * @param replace Target to update, omitted when creating a new gallery entry.
 * @param replace.id Published model identifier.
 * @param replace.revision Revision previously inspected by the agent.
 * @returns Saved metadata with the next revision.
 */
export function publishModel(
   candidate: ReturnType<typeof prepareModel>,
   stage: ModelSummary['stage'],
   replace?: Pick<ModelSummary, 'id' | 'revision'>
): ModelSummary {
   const { name, design, count, cover } = candidate;
   const values = [
      Date.now(),
      name,
      stage,
      count,
      design.steps.length,
      JSON.stringify(design.size),
      JSON.stringify(design),
      cover,
   ];
   const row = replace
      ? database
           .prepare(
              `UPDATE voxel_models SET revision=revision+1,updated=?,name=?,stage=?,count=?,stepCount=?,size=?,design=?,cover=?
            WHERE id=? AND revision=? RETURNING ${columns}`
           )
           .get(...values, replace.id, replace.revision)
      : database
           .prepare(
              `INSERT INTO voxel_models (${columns},design,cover)
            VALUES (?,1,?,?,?,?,?,?,?,?) RETURNING ${columns}`
           )
           .get(randomUUID(), ...values);
   if (!row)
      throw new UserError('El modelo ha cambiado o ya no existe. Consulta su revisión actual.');
   return summary(row);
}
