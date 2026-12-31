import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type {
   ModelFamily,
   PublishedModel,
   StaticDesign,
   WorkshopModel,
} from '../../../shared/model-family.ts';
import type { ModelPart } from '../../../shared/model-parts.ts';
import type { ModelSummary, VoxelDesign } from '../../../shared/voxels.ts';
import { modStatus } from '../../game/mods/rules.ts';
import { type AnimationEdit, editAnimation } from './animation-edit.ts';
import { database, transaction } from '../projects/database.ts';
import { UserError } from '../limits.ts';
import { activityCover } from './activity.ts';
import { checkPlannedResources, discardPlan, readPlan, requireNoPlan } from './model-plans.ts';
import { modelPreview } from './model-preview.ts';
import { checkDesign, modelSize, modelStage, modelStyle, selectModel } from './model-schema.ts';
import { checkGeometry, validateFamily } from './model-validation.ts';
import { type SoundBank, soundSources, storeAssets } from './sound-assets.ts';
import { sprites, type TextureBank } from './visual-assets.ts';

const columns =
   "id,revision,updated,name,stage,count,size,coalesce(json_extract(design, '$.style'), 'free') AS style";
const metadata = z.object({
   id: z.uuid(),
   revision: z.int().positive(),
   updated: z.int(),
   name: z.string(),
   stage: modelStage,
   style: modelStyle,
   count: z.int().positive(),
   size: z.string(),
   animationCount: z.int().nonnegative().optional(),
   soundCount: z.int().nonnegative().optional(),
   effectCount: z.int().nonnegative().optional(),
});

type Target = Pick<ModelSummary, 'id' | 'revision'>;
type Draft = ModelFamily & { name: string; replace?: Target; planId?: string };
type Publication = {
   draft: Draft;
   document: string;
   count: number;
   cover: ReturnType<typeof modelPreview>;
};
type Changes = Partial<
   Omit<Draft, 'plan' | 'mod' | 'purpose' | 'replace' | 'structure' | 'pixelsPerBlock'>
> & {
   mod?: ModelFamily['mod'] | null;
   purpose?: ModelFamily['purpose'] | null;
   structure?: ModelFamily['structure'] | null;
   editParts?: ModelPart[];
   editAnimation?: AnimationEdit;
   pixelsPerBlock?: number | null;
};

/** Decode the summary columns returned by a gallery read or publication.
 * @param row SQLite result with the model metadata columns.
 * @returns Model identity, design stage, dimensions and any requested media counts.
 */
function summary(row: unknown): ModelSummary {
   const model = metadata.parse(row);
   return { ...model, size: modelSize.parse(JSON.parse(model.size)) };
}

/** Read only the four latest cover references without parsing family documents. No inputs.
 * @returns IDs and revisions for the selected project's miniature grid.
 */
export function modelPreviews(): Pick<ModelSummary, 'id' | 'revision'>[] {
   const reference = metadata.pick({ id: true, revision: true });
   return database
      .prepare('SELECT id,revision FROM voxel_models ORDER BY updated DESC,rowid DESC LIMIT 4')
      .all()
      .map((row) => reference.parse(row));
}

/** List only families explicitly published by the agent. No inputs.
 * @returns Gallery summaries with media counts, including zero for legacy designs.
 */
export function listModels(): ModelSummary[] {
   return database
      .prepare(
         `SELECT ${columns},
            coalesce(json_array_length(design, '$.animations'), 0) AS animationCount,
            coalesce(json_array_length(design, '$.sounds'), 0) AS soundCount,
            coalesce(json_array_length(design, '$.visuals.effects'), 0) AS effectCount
          FROM voxel_models ORDER BY updated DESC,rowid DESC`
      )
      .all()
      .map(summary);
}

/** Derive dependencies from this revision instead of pinning an entire sketch to a release.
 * @param family Validated model including all appearances and media definitions.
 * @param bank Optional session imports for private previews.
 * @returns Origins by asset ID, with release requirements only for game resources.
 */
export function resourceInfo(family: ModelFamily, bank?: SoundBank) {
   const { resources, independentSounds } = soundSources(family, bank);
   for (const { assetId, local } of family.visuals?.textures ?? []) {
      if (assetId && local)
         resources[assetId] = {
            kind: 'texture',
            ...local,
            file: 'minecraft/textures/' + local.key + '.png',
         };
   }
   return {
      minecraftResources: Object.keys(resources).length ? resources : undefined,
      independentSounds,
   };
}

/** Join the exact revision's sheet without changing the geometry format read by earlier clients.
 * @param id Family UUID, unchanged for a legacy model.
 * @param revision Expected revision when starting a replacement or exporting.
 * @returns Publication metadata, editable definitions and the versioned document.
 */
export function readModelSnapshot(id: string, revision?: number) {
   const row = database
      .prepare(
         `SELECT ${columns},design,
      (SELECT plan FROM model_sheets WHERE model=voxel_models.id AND revision=voxel_models.revision) AS sheet
      FROM voxel_models WHERE id=?`
      )
      .get(id);
   if (!row) throw new UserError('El modelo no está disponible.');
   const info = summary(row);
   if (revision !== undefined && info.revision !== revision)
      throw new UserError('El elemento ha cambiado. Consulta su revisión actual.');
   const data: unknown = JSON.parse(z.string().parse(row.design));
   const { family, document } = validateFamily(
      data && typeof data === 'object' && 'format' in data
         ? row.sheet === null
            ? data
            : { ...data, plan: JSON.parse(z.string().parse(row.sheet)) }
         : { format: 3, design: data, variants: [], states: [] },
      'read'
   );
   return { info, family, document };
}

/** Read a consistent editable model with its resource origins.
 * @param id Published model UUID.
 * @param revision Optional revision to check against the publication.
 * @returns Metadata and the editable family, including game dependencies.
 */
export function readModel(id: string, revision?: number): PublishedModel {
   const { info, family } = readModelSnapshot(id, revision);
   return { ...info, ...family, ...resourceInfo(family) };
}

/** Flatten occupancy for HTTP, retaining independent face colors on textured cuboids.
 * @param design Validated base or alternative geometry.
 * @returns One symbol per final cell in X, Z, Y order, with dots for air.
 */
function staticDesign(design: VoxelDesign): StaticDesign {
   const { at, size, palette, cuboids } = checkDesign(design);
   const [w, h, d] = size;
   const cells = Buffer.alloc(w * h * d, '.');
   let index = 0;
   for (let y = 0; y < h; y++)
      for (let z = 0; z < d; z++)
         for (let x = 0; x < w; x++) {
            const key = at(x, y, z);
            if (key) cells[index] = key.charCodeAt(0);
            index++;
         }
   return { size, palette, cells: cells.toString('ascii'), cuboids };
}

/** Present a single published family with each independent grid encoded once.
 * @param id Family UUID from the gallery.
 * @returns Read-only workshop data with shared references and static geometry.
 */
export function workshopModel(id: string): WorkshopModel {
   const model = readModel(id);
   return {
      ...model,
      design: staticDesign(model.design),
      variants: model.variants.map((variant) => {
         if ('colors' in variant) return variant;
         const { id, name, description, structure, partOverrides } = variant;
         return {
            id,
            name,
            description,
            structure,
            partOverrides,
            design: staticDesign(selectModel(model, { variantId: id }).design),
         };
      }),
   };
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
   const cover = row?.cover ?? activityCover(id, revision);
   if (!cover) throw new UserError('La vista previa ya no está disponible.');
   return z.instanceof(Uint8Array).parse(cover);
}

/** Resolve a complete, revision-bound publication candidate outside the database.
 * @param changes New model fields or replacements for the corresponding fields of a source.
 * @param changes.planId Public plan revision required for new or previously unplanned models.
 * @param changes.name New or updated family name.
 * @param changes.style Explicit modeling style. Existing models keep their style by default.
 * @param changes.design Base geometry, required for a new family.
 * @param changes.purpose Complete intent, null to remove it.
 * @param changes.mod Partial settings for the same contract, a new contract or null to unpin.
 * @param changes.variants Full replacement list, including retained IDs.
 * @param changes.states Full replacement list of conditions and references.
 * @param changes.structure Full base hierarchy or null to remove.
 * @param changes.editParts Complete individual part definitions to insert or replace.
 * @param changes.events Complete declarative event list.
 * @param changes.animations Optional full animation library for an atomic family change.
 * @param changes.sounds Optional replacement sound library.
 * @param changes.soundLinks Optional replacement trigger list.
 * @param changes.visuals Optional replacement visual library.
 * @param changes.editAnimation Incremental changes to one named animation.
 * @param changes.pixelsPerBlock Intended physical scale or null to clear.
 * @param source Inspected publication target or previous private draft, omitted on creation.
 * @returns Validated editable draft, count and base PNG for explicit publication.
 */
export function prepareModel(changes: Changes, source?: Target | Draft) {
   const refining = source && 'design' in source;
   const planId = changes.planId ?? (refining ? source.planId : undefined);
   const pending = planId ? readPlan(planId) : undefined;
   const target = refining ? source.replace : source;
   if (
      pending &&
      source &&
      (target?.id !== pending.replace?.id || target?.revision !== pending.replace?.revision)
   )
      throw new UserError('La ficha no corresponde al modelo o la revisión de origen.');
   const replace = pending?.replace ?? target;
   if (!pending && replace) requireNoPlan(replace.id);
   const published = replace && readModel(replace.id, replace.revision);
   const previous = refining ? source : published;
   const plan = pending?.plan ?? previous?.plan;
   if (!plan)
      throw new UserError('Usa plan_model y pasa su planId antes de crear o editar este modelo.');
   if (pending && changes.name && changes.name !== pending.name)
      throw new UserError('Actualiza el nombre en plan_model.');
   const name = pending?.name ?? changes.name ?? previous?.name;
   const design = changes.design ?? previous?.design;
   if (!name || !design)
      throw new UserError('Indica el nombre y el diseño base del nuevo elemento.');
   if (changes.editParts && changes.structure !== undefined)
      throw new UserError('Elige structure o editParts para esta edición.');
   const updates = changes.editParts;
   if (updates && new Set(updates.map((p) => p.id)).size !== updates.length)
      throw new UserError('Una parte se ha definido dos veces en la misma edición.');
   const existing = previous?.structure?.parts ?? [];
   const structure = updates
      ? {
           parts: [
              ...existing.map((part) => updates.find((p) => p.id === part.id) ?? part),
              ...updates.filter((p) => !existing.some((part) => part.id === p.id)),
           ],
        }
      : changes.structure === null
        ? undefined
        : (changes.structure ?? previous?.structure);
   const style = changes.style ?? previous?.style ?? ('cuboids' in design ? 'minecraft' : 'free');
   const old = previous?.mod;
   const edit = changes.mod;
   const mod =
      edit === null
         ? undefined
         : edit &&
             old &&
             edit.target === old.target &&
             edit.rulesVersion === old.rulesVersion &&
             edit.kind === old.kind
           ? { ...edit, spec: { ...old.spec, ...edit.spec } }
           : (edit ?? old);
   const purpose = changes.purpose === null ? undefined : (changes.purpose ?? previous?.purpose);
   const { family, document, warnings, cost } = validateFamily({
      plan,
      mod,
      format: mod
         ? 8
         : style === 'minecraft' ||
             'cuboids' in design ||
             (changes.variants ?? previous?.variants)?.some(
                (v) => 'design' in v && 'cuboids' in v.design
             )
           ? 7
           : 6,
      style: style === 'minecraft' ? style : undefined,
      visuals: changes.visuals ?? previous?.visuals,
      sounds: changes.sounds ?? previous?.sounds,
      soundLinks: changes.soundLinks ?? previous?.soundLinks,
      animations: changes.editAnimation
         ? editAnimation(previous?.animations ?? [], changes.editAnimation)
         : (changes.animations ?? previous?.animations),
      structure,
      pixelsPerBlock:
         changes.pixelsPerBlock === null
            ? undefined
            : (changes.pixelsPerBlock ??
              (style === previous?.style ? previous.pixelsPerBlock : undefined) ??
              (style === 'minecraft' ? 16 : undefined)),
      events: changes.events ?? previous?.events,
      design,
      purpose:
         mod && !purpose?.category
            ? { ...purpose, category: mod.kind === 'entity' ? 'creature' : mod.kind }
            : purpose,
      variants: changes.variants ?? previous?.variants ?? [],
      states: changes.states ?? previous?.states ?? [],
   });
   for (const reference of [published, refining ? source : undefined]) {
      if (!reference) continue;
      const variants = new Set(reference.variants.map(({ id }) => id));
      const states = new Set(reference.states.map(({ id }) => id));
      if (
         family.variants.some(({ id }) => states.has(id)) ||
         family.states.some(({ id }) => variants.has(id))
      )
         throw new UserError('Un identificador no puede cambiar entre variante y estado.');
   }
   const frame = checkGeometry(family);
   const draft: Draft = { ...family, style, name, replace, planId };
   return {
      draft,
      document,
      warnings,
      cost,
      count: frame.count,
      cover: modelPreview(frame, family.structure),
   };
}

/** Publish the reviewed family, name, visual stage and thumbnail in one conditional write.
 * @param candidate Private result of a successful family preview.
 * @param stage Visual maturity selected for this publication.
 * @param textures Private textures to commit with this revision.
 * @param bank Private imports for the reviewed revision.
 * @param retire Remove the activity card in the same transaction, without arguments.
 * @returns Saved metadata with the next revision. A concurrent write leaves the row untouched.
 */
export function publishModel(
   candidate: Publication,
   stage: ModelSummary['stage'],
   bank: SoundBank = new Map(),
   textures: TextureBank = new Map(),
   retire?: () => void
): ModelSummary {
   return transaction(() => {
      const { draft: family } = candidate;
      checkPlannedResources(family, stage === 'final');
      if (family.planId) discardPlan(family.planId);
      else if (family.replace) requireNoPlan(family.replace.id);
      if (family.mod?.rulesVersion === 4) {
         const status = modStatus(family);
         if (status && !status.ready)
            throw new UserError(
               status.conflict ??
                  status.geometry ??
                  'Completa el perfil antes de publicar. Faltan ' + status.missing.join(', ') + '.'
            );
      }
      storeAssets(family, bank);
      sprites(family, textures, true);
      const saved = writeModel(candidate, stage);
      retire?.();
      return saved;
   });
}

/** Restore an imported document as a new publication with its own identity.
 * @param name Saved display name.
 * @param stage Saved visual maturity.
 * @param input Untrusted editable family document with its own format.
 * @param restoreResources Validate and store the resources referenced by the received family.
 * @returns The new model at revision one, after all resources have been committed.
 */
export function restoreModel(
   name: string,
   stage: ModelSummary['stage'],
   input: unknown,
   restoreResources: (family: ModelFamily) => void
): ModelSummary {
   const { family, document } = validateFamily(input, 'import');
   if (family.plan) checkPlannedResources(family, stage === 'final');
   const frame = checkGeometry(family);
   const candidate = {
      draft: { ...family, name },
      document,
      count: frame.count,
      cover: modelPreview(frame, family.structure),
   };
   return transaction(() => {
      restoreResources(family);
      return writeModel(candidate, stage);
   });
}

/** Insert or update a validated publication inside an active write transaction.
 * @param candidate Approved family document and regenerated cover.
 * @param stage Selected visual maturity.
 * @returns New metadata. The sheet is bound to this revision in the same transaction.
 */
function writeModel(candidate: Publication, stage: ModelSummary['stage']): ModelSummary {
   const {
      draft: { name, replace, design, plan },
      document,
      count,
      cover,
   } = candidate;
   const values = [
      Date.now(),
      name,
      stage,
      count,
      'steps' in design ? design.steps.length : design.cuboids.length,
      JSON.stringify(design.size),
      document,
      cover.image,
   ];
   const row = replace
      ? database
           .prepare(
              `UPDATE voxel_models SET revision=revision+1,updated=?,name=?,stage=?,count=?,stepCount=?,size=?,design=json_remove(?, '$.plan'),cover=?
            WHERE id=? AND revision=? RETURNING ${columns}`
           )
           .get(...values, replace.id, replace.revision)
      : database
           .prepare(
              `INSERT INTO voxel_models (id,revision,updated,name,stage,count,stepCount,size,design,cover)
            VALUES (?,1,?,?,?,?,?,?,json_remove(?, '$.plan'),?) RETURNING ${columns}`
           )
           .get(randomUUID(), ...values);
   if (!row)
      throw new UserError('El elemento ha cambiado o ya no existe. Consulta su revisión actual.');
   const saved = summary(row);
   if (plan)
      database
         .prepare('INSERT OR REPLACE INTO model_sheets(model,revision,plan) VALUES(?,?,?)')
         .run(saved.id, saved.revision, JSON.stringify(plan));
   return saved;
}
