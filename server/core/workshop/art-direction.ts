import { z } from 'zod';

import type { ModelFamily } from '../../../shared/model-family.ts';
import type { ModelPlan } from '../../../shared/model-plan.ts';
import { UserError } from '../limits.ts';
import { currentSpace, database, transaction } from '../projects/database.ts';
import { materialFeedback } from './material-review.ts';
import { listModels, readModelSnapshot } from './models.ts';

const label = z.string().trim().min(1).max(80);
const intent = z.string().trim().min(8).max(240);
export const materialRole = z.enum([
   'terrain',
   'building',
   'paving',
   'structural',
   'trim',
   'ornament',
   'interactive',
   'light',
   'vegetation',
   'effect',
   'item',
   'creature',
]);
const family = z.strictObject({
   name: label,
   role: materialRole,
   models: z
      .array(label)
      .min(1)
      .max(32)
      .describe('Exact planned display names, one family per name.'),
   palette: z
      .array(z.string().regex(/^#[a-fA-F0-9]{6}$/))
      .min(2)
      .max(16),
   use: intent.describe(
      'Where this family belongs, adjacent materials and repetition or placement rules.'
   ),
   reference: label.describe('Comparable base-game material, item or mob for this release.'),
   exception: intent.optional().describe('Why this family deviates from the shared style.'),
});
export const direction = z.strictObject({
   style: z.enum(['minecraft', 'free']),
   brief: intent,
   families: z.array(family).min(1).max(48),
});
const saved = z.strictObject({ revision: z.int().positive(), direction: direction.nullable() });
const key = 'workshop-art-v1';

/** Normalize human labels for comparisons without changing saved strings.
 * @param value Project or model text.
 * @returns Case-folded words separated by single spaces.
 */
function words(value: string) {
   return value
      .normalize('NFC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
}

/** Read only the current workspace's creative brief. No inputs.
 * @returns Revision zero before first use, or the last saved revision including resets.
 */
export function projectStyle(): z.infer<typeof saved> {
   const row = database.prepare('SELECT value FROM preferences WHERE key=?').get(key);
   return row ? saved.parse(JSON.parse(String(row.value))) : { revision: 0, direction: null };
}

/** Replace the selected project's entire brief under an optimistic lock.
 * @param revision Revision seen by the caller.
 * @param next New families and palette rules or null to clear the brief.
 * @returns New revision and selected target.
 */
export function planStyle(revision: number, next: z.infer<typeof direction> | null) {
   const space = currentSpace();
   if (!space) throw new UserError('Selecciona un proyecto con versión para guardar su estilo.');
   const names = new Set<string>(),
      groups = new Set<string>();
   for (const group of next?.families ?? []) {
      const id = words(group.name);
      if (!id || groups.has(id)) throw new UserError('Cada familia necesita un nombre único.');
      groups.add(id);
      if (new Set(group.palette.map((c) => c.toLowerCase())).size < 2)
         throw new UserError('Incluye al menos dos tonos distintos por familia.');
      for (const model of group.models) {
         const name = words(model);
         if (!name || names.has(name))
            throw new UserError('Asigna cada modelo a una sola familia. Revisa «' + model + '».');
         names.add(name);
      }
   }
   return transaction(() => {
      if (projectStyle().revision !== revision)
         throw new UserError('El estilo cambió. Consulta review_project_style antes de editar.');
      const data = { revision: revision + 1, direction: next };
      database
         .prepare(
            'INSERT INTO preferences(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value'
         )
         .run(key, JSON.stringify(data));
      return { revision: data.revision, target: space.target, planned: names.size };
   });
}

/** Find missing decisions that a schema alone cannot detect.
 * @param name Proposed display name.
 * @param plan Pending or published illustrations and behavior.
 * @param model Optional geometry and placement intent.
 * @param style Project direction read once per batch.
 * @returns Advisory feedback, never a publication veto.
 */
export function artFeedback(
   name: string,
   plan?: ModelPlan,
   model?: ModelFamily,
   style = projectStyle()
) {
   const group = style.direction?.families.find((f) =>
      f.models.some((n) => words(n) === words(name))
   );
   const issues: string[] = [];
   if (style.direction && !group)
      issues.push('Sin familia asignada. Comprueba el nombre y la función en el proyecto.');
   if (group && model?.style && style.direction?.style !== model.style && !group.exception)
      issues.push('El estilo difiere del proyecto. Explica la excepción o corrige la familia.');
   const use = model?.purpose?.use;
   const title = words(name);
   if (
      plan?.functions.every((f) => {
         const result = words(f.result);
         return (
            result === title ||
            (title &&
               result.endsWith(' ' + title) &&
               (result === words(use ?? '') ||
                  result.split(' ').length - title.split(' ').length <= 4))
         );
      })
   )
      issues.push(
         'La función repite el nombre. Describe ubicación, interacción o cambio visible y materiales vecinos.'
      );
   if (model?.style === 'minecraft') {
      const category = model.purpose?.category;
      if (category === 'block') {
         issues.push(...materialFeedback(model.design, group?.role));
         if (model.mod?.kind === 'block') {
            const light = model.mod.spec.light;
            if (group?.role === 'light' && !light)
               issues.push('La fuente de luz carece de emisión configurada.');
            if (
               light &&
               group &&
               ['terrain', 'paving', 'interactive'].includes(group.role) &&
               !group.exception
            )
               issues.push('Comprueba si el material debe emitir luz por sí mismo.');
            if (group && ['interactive', 'effect', 'ornament'].includes(group.role))
               issues.push(
                  'El perfil de cubo tiene colisión completa. Comprueba si necesitas otra geometría, interacción o efecto.'
               );
         }
      }
      if (category === 'block' && !group?.exception && title.split(' ').length >= 4)
         issues.push('Comprueba si basta un nombre cotidiano de material y acabado.');
      if (category === 'creature' && 'cuboids' in model.design && model.design.cuboids.length > 24)
         issues.push(
            'Revisa la silueta a distancia. Pinta los detalles que no cambien el contorno ni se muevan.'
         );
      if (group) {
         const palette = new Set(group.palette.map((c) => c.toLowerCase()));
         if (!Object.values(model.design.palette).some((c) => palette.has(c.toLowerCase())))
            issues.push(
               'Ningún tono de la paleta declarada coincide con la familia. Compara una superficie mixta.'
            );
      }
   }
   return { revision: style.revision, family: group?.name, role: group?.role, issues };
}

/** Review published families in a bounded page without changing plans or models.
 * @param offset First published model index.
 * @returns Project brief, unbuilt names and review evidence for this page.
 */
export function styleReview(offset: number) {
   const style = projectStyle(),
      models = listModels();
   const names = new Set(models.map((m) => words(m.name)));
   const pending = style.direction?.families.flatMap((f) =>
      f.models.filter((n) => !names.has(words(n)))
   );
   const entries = models.slice(offset, offset + 25).map(({ id, revision, name }) => {
      const { family } = readModelSnapshot(id, revision);
      return {
         id,
         name,
         modelRevision: revision,
         ...artFeedback(name, family.plan, family, style),
      };
   });
   return {
      target: currentSpace()?.target,
      ...style,
      pending,
      total: models.length,
      entries,
      nextOffset: offset + entries.length < models.length ? offset + entries.length : undefined,
   };
}
