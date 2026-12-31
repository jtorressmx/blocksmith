import { randomUUID } from 'node:crypto';

import type { ModelFamily } from '../../../shared/model-family.ts';
import {
   type ModelPlan,
   modelPlan,
   type PlanCard,
   planSections,
   type SavedPlan,
   type Sketch,
} from '../../../shared/model-plan.ts';
import { UserError } from '../limits.ts';
import { database, transaction } from '../projects/database.ts';

/** Validate a single sketch before displaying it or including it in an archive.
 * @param art Bounded pixel rows and their palette.
 * @returns Nothing. Rejects incomplete and invisible drawings.
 */
function checkSketch(art: Sketch) {
   const pixels = art.rows.join('').replaceAll('.', '');
   if (
      !pixels ||
      art.rows.some((row) => row.length !== art.rows.length) ||
      [...pixels].some((key) => !Object.hasOwn(art.palette, key))
   )
      throw new UserError(
         'Cada boceto debe ser cuadrado, visible y usar solo colores de su paleta.'
      );
}

/** Reject duplicates within each local namespace.
 * @param keys IDs of definitions or references.
 * @returns Nothing on success.
 */
function distinct(keys: string[]) {
   if (new Set(keys).size !== keys.length)
      throw new UserError('Hay identificadores duplicados en la ficha.');
}

/** Validate the public design independently of any private geometry.
 * @param plan Proposed appearances, behavior and artwork.
 * @returns Nothing for a consistent plan.
 */
export function checkPlan(plan: ModelPlan) {
   if (Buffer.byteLength(JSON.stringify(plan)) > 262144)
      throw new UserError('La ficha supera 256 KiB.');
   checkSketch(plan.base);
   checkSketch(plan.inventory.icon);
   for (const group of [...planSections, 'functions', 'dependencies'] as const)
      distinct(plan[group].map((item) => item.id));
   distinct(['base', ...plan.variants.map((v) => v.id), ...plan.states.map((s) => s.id)]);
   for (const member of [...plan.variants, ...plan.dependencies]) checkSketch(member.sketch);
   const used = new Set<string>();
   for (const fn of plan.functions) {
      if (fn.scene) checkSketch(fn.scene);
      if (
         (fn.animationId && !plan.animations.some((a) => a.id === fn.animationId)) ||
         (fn.eventId && !plan.events.some((e) => e.id === fn.eventId))
      )
         throw new UserError('Revisa el evento o la animación de «' + fn.name + '».');
      distinct(fn.inputs);
      distinct(fn.outputs);
      for (const key of [...fn.inputs, ...fn.outputs]) {
         if (!plan.dependencies.some((d) => d.id === key))
            throw new UserError('Falta el boceto de «' + key + '».');
         used.add(key);
      }
   }
   const unused = plan.dependencies.find((d) => !used.has(d.id));
   if (unused)
      throw new UserError('Vincula «' + unused.name + '» a una función como entrada o salida.');
}

/** Compare the plan with the complete resource library, including scoped media.
 * @param family Candidate or restored family.
 * @param complete Require all planned resources on a final publication.
 * @returns Missing IDs allowed in a draft.
 */
export function checkPlannedResources(family: ModelFamily, complete = false) {
   const plan = family.plan;
   if (!plan) throw new UserError('Define la ficha con plan_model antes de construir el modelo.');
   const missing: string[] = [];
   for (const section of planSections) {
      const actual = section === 'effects' ? family.visuals?.effects : family[section];
      const known = new Set(plan[section].map((entry) => entry.id));
      for (const item of actual ?? []) {
         if (!known.delete(item.id))
            throw new UserError(
               'Declara ' + section + '.' + item.id + ' en plan_model antes de construirlo.'
            );
      }
      for (const id of known) missing.push(section + '.' + id);
   }
   for (const fn of plan.functions) {
      if (!fn.animationId || !fn.eventId) continue;
      const clip = family.animations?.find((item) => item.id === fn.animationId);
      if (clip?.eventIds?.length && !clip.eventIds.includes(fn.eventId))
         throw new UserError('El evento de «' + fn.name + '» no coincide con la animación.');
   }
   if (complete && missing.length)
      throw new UserError(
         'Faltan elementos de la ficha para terminar el modelo. ' + missing.join(', ')
      );
   return missing;
}

/** List compact public plans in the current workspace. No inputs.
 * @returns Newest first, without unpublished model data.
 */
export function planCards(): PlanCard[] {
   return database
      .prepare('SELECT id,name,model,revision FROM model_plans ORDER BY rowid DESC')
      .all()
      .map((row) => ({
         planId: String(row.id),
         name: String(row.name),
         replace:
            row.model === null
               ? undefined
               : { id: String(row.model), revision: Number(row.revision) },
      }));
}

/** Resolve an immutable plan revision inside the selected workspace.
 * @param id Public plan UUID, replaced on every update.
 * @returns Validated design and any publication binding.
 */
export function readPlan(id: string): SavedPlan {
   const row = database.prepare('SELECT * FROM model_plans WHERE id=?').get(id);
   if (!row) throw new UserError('La ficha cambió o ya no existe. Consulta list_models.');
   return {
      planId: id,
      name: String(row.name),
      replace:
         row.model === null ? undefined : { id: String(row.model), revision: Number(row.revision) },
      plan: modelPlan.parse(JSON.parse(String(row.plan))),
   };
}

/** Retire one expected plan revision, optionally inside a publication transaction.
 * @param id Public plan revision to consume.
 * @returns Nothing. Rejects stale revisions.
 */
export function discardPlan(id: string) {
   if (!database.prepare('DELETE FROM model_plans WHERE id=?').run(id).changes)
      throw new UserError('La ficha cambió o ya no existe. Consulta list_models.');
}

/** Save the design before construction without publishing geometry.
 * @param input Complete design and binding.
 * @param input.name Public model title.
 * @param input.plan Artwork and behavior contract.
 * @param input.planId Expected revision to supersede.
 * @param input.replace Existing family and revision, fixed for the life of the plan.
 * @returns New immutable plan ID and bound target.
 */
export function savePlan({
   name,
   plan,
   planId,
   replace,
}: Omit<SavedPlan, 'planId'> & { planId?: string }): PlanCard {
   checkPlan(plan);
   return transaction(() => {
      if (planId) {
         const prior = readPlan(planId);
         if (
            replace &&
            (prior.replace?.id !== replace.id || prior.replace.revision !== replace.revision)
         )
            throw new UserError('La ficha pertenece a otra revisión.');
         replace = prior.replace;
         discardPlan(planId);
      }
      if (replace) {
         if (
            !database
               .prepare('SELECT 1 FROM voxel_models WHERE id=? AND revision=?')
               .get(replace.id, replace.revision)
         )
            throw new UserError('Consulta la revisión actual con inspect_model.');
         requireNoPlan(replace.id);
      }
      const id = randomUUID();
      database
         .prepare('INSERT INTO model_plans (id,name,model,revision,plan) VALUES (?,?,?,?,?)')
         .run(id, name, replace?.id ?? null, replace?.revision ?? null, JSON.stringify(plan));
      return { planId: id, name, replace };
   });
}

/** Prevent an edit from bypassing a proposed change to an existing publication.
 * @param id Published family identifier.
 * @returns Nothing if no pending plan occupies the revision.
 */
export function requireNoPlan(id: string) {
   if (database.prepare('SELECT 1 FROM model_plans WHERE model=?').get(id))
      throw new UserError('Hay una ficha pendiente. Usa su planId de list_models.');
}
