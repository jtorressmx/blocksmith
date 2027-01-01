import { z } from 'zod';

import type { ModelFamily } from '../../../shared/model-family.ts';
import type { ModelPlan } from '../../../shared/model-plan.ts';
import { UserError } from '../limits.ts';
import { currentSpace, database, transaction } from '../projects/database.ts';
import { projections, silhouetteOverlap } from './appearance-review.ts';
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
const study = z.strictObject({
   model: label.describe('Exact display name from families.models.'),
   reference: label.describe(
      'Functional counterpart in this release, used for scale or mechanics only.'
   ),
   action: intent.describe('What this specific model does for the player or during the encounter.'),
   silhouette: intent.describe(
      'How to recognize it without color, surface motifs or size. Include movement for creatures.'
   ),
});
export const direction = z.strictObject({
   style: z.enum(['minecraft', 'free']),
   brief: intent,
   families: z.array(family).min(1).max(48),
   studies: z
      .array(study)
      .max(48 * 32)
      .optional()
      .describe(
         'One per Minecraft item and creature before final publication. Optional for other models. Overrides the family reference.'
      ),
});
const saved = z.strictObject({ revision: z.int().positive(), direction: direction.nullable() });
const key = 'workshop-art-v1';
const studiesKey = 'workshop-studies-v1';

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
   const row = database
      .prepare(
         'SELECT a.value, b.value AS studies FROM preferences a LEFT JOIN preferences b ON b.key=? WHERE a.key=?'
      )
      .get(studiesKey, key);
   if (!row) return { revision: 0, direction: null };
   const style = saved.parse(JSON.parse(String(row.value)));
   if (style.direction && row.studies) {
      const extra = z
         .strictObject({ revision: saved.shape.revision, studies: direction.shape.studies })
         .parse(JSON.parse(String(row.studies)));
      if (extra.revision === style.revision) style.direction.studies = extra.studies;
   }
   return style;
}

/** Replace the selected project's entire brief under an optimistic lock.
 * @param revision Revision seen by the caller.
 * @param next New families and palette rules or null to clear the brief.
 * @returns New revision, selected target and early model-specific warnings.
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
   const studied = new Set<string>();
   for (const entry of next?.studies ?? []) {
      const name = words(entry.model);
      if (!names.has(name) || studied.has(name))
         throw new UserError(
            'Cada estudio corresponde a un único modelo planificado. Revisa «' + entry.model + '».'
         );
      studied.add(name);
   }
   const data = { revision: revision + 1, direction: next };
   const issues = planningIssues(data);
   return transaction(() => {
      if (projectStyle().revision !== revision)
         throw new UserError('El estilo cambió. Consulta review_project_style antes de editar.');
      const save = database.prepare(
         'INSERT INTO preferences(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value'
      );
      save.run(
         key,
         JSON.stringify({ ...data, direction: next && { ...next, studies: undefined } })
      );
      if (next?.studies?.length)
         save.run(studiesKey, JSON.stringify({ revision: data.revision, studies: next.studies }));
      else database.prepare('DELETE FROM preferences WHERE key=?').run(studiesKey);
      return { revision: data.revision, target: space.target, planned: names.size, issues };
   });
}

/** Index planned names and repeated decisions once for all members of a batch.
 * @param style Workspace direction, including legacy family-only plans.
 * @returns Model, family and duplicate lookups by normalized key.
 */
function indexStyle(style: z.infer<typeof saved>) {
   const groups = new Map<string, z.infer<typeof family>>();
   const studies = new Map<string, z.infer<typeof study>>();
   const duplicates = new Map<string, string>();
   const first = new Map<string, string>();
   for (const group of style.direction?.families ?? []) {
      for (const name of group.models) groups.set(words(name), group);
   }
   for (const entry of style.direction?.studies ?? []) {
      const title = words(entry.model);
      studies.set(title, entry);
      for (const field of ['action', 'silhouette', 'reference'] as const) {
         const value =
            field === 'reference' ? entry.reference.replace(/^minecraft:/i, '') : entry[field];
         const key = field + ':' + words(value);
         const other = first.get(key);
         if (other) {
            duplicates.set(field + ':' + title, other);
            duplicates.set(field + ':' + words(other), entry.model);
         } else first.set(key, entry.model);
      }
   }
   return { groups, studies, duplicates };
}

/** Identify planning problems even for models without a sketch.
 * @param style Complete current or proposed brief.
 * @returns Names and concerns, omitting unaffected plans.
 */
function planningIssues(style: z.infer<typeof saved>) {
   const index = indexStyle(style);
   return (
      style.direction?.families.flatMap((group) =>
         group.models.flatMap((name) => {
            const { issues } = artFeedback(name, undefined, undefined, style, index);
            return issues.length ? [{ name, issues }] : [];
         })
      ) ?? []
   );
}

/** Find missing decisions that a schema alone cannot detect.
 * @param name Proposed display name.
 * @param plan Pending or published illustrations and behavior.
 * @param model Optional geometry and placement intent.
 * @param style Project direction read once per batch.
 * @param index Shared lookups for a batch of planned models.
 * @returns Individual study status, final review requirement and advisory feedback.
 */
export function artFeedback(
   name: string,
   plan?: ModelPlan,
   model?: ModelFamily,
   style = projectStyle(),
   index = indexStyle(style)
) {
   const title = words(name);
   const group = index.groups.get(title);
   const entry = index.studies.get(title);
   const role = model?.purpose?.category ?? group?.role;
   const individual = role === 'item' || role === 'creature';
   const minecraft = style.direction?.style === 'minecraft' && model?.style !== 'free';
   const needsStudy = minecraft && individual && (!entry || group?.role !== role);
   const issues: string[] = [];
   if (!style.direction && model?.style === 'minecraft' && role === 'creature')
      issues.push(
         'Incluso para un único boceto, compara dos formas de desplazarse y define postura, apoyos y alcance según su acción. Revisa la silueta en review_model_context antes de exportar.'
      );
   if (style.direction && !group)
      issues.push('Sin familia asignada. Comprueba el nombre y la función en el proyecto.');
   if (group && model?.style && style.direction?.style !== model.style && !group.exception)
      issues.push('El estilo difiere del proyecto. Explica la excepción o corrige la familia.');
   const use = model?.purpose?.use;
   if (needsStudy)
      issues.push(
         'Asigna el rol correcto y añade un estudio individual en plan_project_style.direction.studies con referencia, acción y silueta.'
      );
   if (minecraft && entry && individual) {
      const repeated =
         index.duplicates.get('action:' + title) ?? index.duplicates.get('silhouette:' + title);
      if (repeated)
         issues.push(
            'Acción o silueta repetida con «' +
               repeated +
               '». Describe su diferencia jugable sin recurrir al color o tamaño.'
         );
      const shared = index.duplicates.get('reference:' + title);
      if (shared)
         issues.push(
            'Referencia compartida con «' +
               shared +
               '». Comprueba qué propiedad necesitas en cada caso y justifica el parecido si es intencional.'
         );
   }
   const qualifier = title.match(/\b(?:de|del|of) (?:la |el |the )?(.+)$/u)?.[1];
   const described = [entry?.action, entry?.silhouette, group?.use, use, model?.purpose?.represents]
      .map((text) => words(text ?? ''))
      .filter((text) => text && text !== title);
   if (
      (minecraft || model?.style === 'minecraft') &&
      ((qualifier &&
         !described.some((text) => (' ' + text + ' ').includes(' ' + qualifier + ' ')) &&
         !/^(?:hierro|oro|madera|piedra|cobre|diamante|netherita|acero|iron|gold|wood|stone|copper|diamond|netherite|steel)$/.test(
            qualifier
         )) ||
         (!individual && title.split(' ').length >= 4 && !group?.exception))
   )
      issues.push(
         'Revisa el nombre. Conserva el sustantivo común y solo el material o rasgo que el jugador puede distinguir. Reserva el título para una petición expresa o una función singular.'
      );
   if (
      model?.style === 'minecraft' &&
      individual &&
      use &&
      model.purpose?.interactions?.some((i) => words(i) === words(use))
   )
      issues.push(
         'La interacción repite el uso. Describe el desencadenante y la respuesta concreta de este modelo.'
      );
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
   const entity = model?.mod?.kind === 'entity' ? model.mod : undefined;
   const bound = new Set(
      entity?.rulesVersion === 3 ? entity.spec.bindings?.map((b) => b.animationId) : []
   );
   const unbound =
      entity && model?.animations?.map((clip) => clip.id).filter((id) => !bound.has(id));
   return {
      revision: style.revision,
      family: group?.name,
      unboundAnimations: unbound?.length ? unbound : undefined,
      role: group?.role,
      study: entry,
      needsStudy,
      requiresContext: minecraft && individual,
      issues,
   };
}

/** Identify the latest creature revisions in the selected workspace. No inputs.
 * @returns Up to twelve publications in recency order.
 */
function creatureRevisions() {
   return database
      .prepare(
         `SELECT id,revision FROM voxel_models WHERE json_extract(design,'$.style')='minecraft'
       AND json_extract(design,'$.purpose.category')='creature' ORDER BY updated DESC,rowid DESC LIMIT 12`
      )
      .all()
      .map((row) => ({ id: String(row.id), revision: Number(row.revision) }));
}

/** Load a bounded sample of recent creature outlines in the selected project. No inputs.
 * @returns Base projections with identity and intended action for comparisons.
 */
function recentCreatures() {
   return creatureRevisions().map(({ id, revision }) => {
      const { info, family } = readModelSnapshot(id, revision);
      return {
         id: info.id,
         revision: info.revision,
         name: info.name,
         use: family.purpose?.use,
         view: projections(family.design),
      };
   });
}

/** Compare a creature with recent publications at equal height, excluding its previous revision.
 * @param model Current effective appearance.
 * @param id Published ID for an edit or a saved model.
 * @param peers Recent creature projections shared by the current page.
 * @returns Closest silhouettes and concerns independent of palette and physical scale.
 */
function creatureFeedback(model: ModelFamily, id?: string, peers = recentCreatures()) {
   const view = projections(model.design);
   const use = words(model.purpose?.use ?? '');
   const comparisons = peers
      .filter((peer) => peer.id !== id)
      .map((peer) => {
         const { front, right } = silhouetteOverlap(view, peer.view);
         return {
            id: peer.id,
            revision: peer.revision,
            name: peer.name,
            front,
            right,
            sameUse: !!use && use === words(peer.use ?? ''),
         };
      })
      .sort((a, b) => b.front + b.right - a.front - a.right);
   const issues: string[] = [];
   const similar = comparisons.find((p) => p.front >= 80 && p.right >= 80);
   if (similar)
      issues.push(
         'Contorno muy parecido a «' +
            similar.name +
            '». Revisa apoyos, postura y alcance en ambos perfiles sin contar color ni escala.'
      );
   const repeated = comparisons.find((p) => p.sameUse);
   if (repeated)
      issues.push(
         'Uso idéntico a «' +
            repeated.name +
            '». Distingue movimiento, ataque y respuesta del jugador.'
      );
   return { comparisons, issues };
}

/** Review the chosen geometry against the current brief and nearby publications.
 * @param name Planned or published model name.
 * @param model Effective appearance at rest.
 * @param id Current publication to exclude from comparisons.
 * @param style Shared project brief for a review page.
 * @param peers Optional shared projections for a review page.
 * @returns Art feedback and the creature comparisons behind it.
 */
export function contextFeedback(
   name: string,
   model: ModelFamily,
   id?: string,
   style = projectStyle(),
   peers?: ReturnType<typeof recentCreatures>
) {
   const art = artFeedback(name, model.plan, model, style);
   const comparison =
      model.style === 'minecraft' && model.purpose?.category === 'creature'
         ? creatureFeedback(model, id, peers)
         : undefined;
   art.issues.push(...(comparison?.issues ?? []));
   return { art, comparisons: comparison?.comparisons };
}

/** Check the evidence for final publication without consuming private session data.
 * @param draft Immutable proposed family and optional replacement target.
 * @param evidence Context review of this exact base draft, if available.
 * @param note Explicit gameplay reason for retaining advisory findings.
 * @returns Nothing. Throws a recoverable error for missing or stale evidence.
 */
export function requireArtReview(
   draft: ModelFamily & { name: string; replace?: { id: string } },
   evidence?: ReturnType<typeof contextFeedback>,
   note?: string
) {
   const style = projectStyle();
   if (style.direction?.style !== 'minecraft' || draft.style !== 'minecraft') return;
   const art = artFeedback(draft.name, undefined, undefined, style);
   const role = draft.purpose?.category ?? art.role;
   if (role !== 'creature' && role !== 'item') return;
   if (art.needsStudy || art.role !== role)
      throw new UserError(
         'Completa el rol y el estudio de «' +
            draft.name +
            '» en plan_project_style.direction.studies y revisa la vista base.'
      );
   if (evidence?.art.revision !== style.revision)
      throw new UserError(
         'Usa review_model_context con sample:{previewId} sin selección para la última vista y dirección.'
      );
   if (evidence.comparisons) {
      const peers = creatureRevisions().filter((p) => p.id !== draft.replace?.id);
      const previous = evidence.comparisons;
      if (
         previous.length !== peers.length ||
         peers.some((p) => !previous.some((q) => p.id === q.id && p.revision === q.revision))
      )
         throw new UserError(
            'Las criaturas publicadas cambiaron. Vuelve a comparar la vista base con review_model_context.'
         );
   }
   if (evidence.art.issues.length && !note)
      throw new UserError(
         evidence.art.issues.join(' ') +
            ' Corrige y vuelve a revisar o justifica la decisión en reviewNote.'
      );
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
   let peers: ReturnType<typeof recentCreatures> | undefined;
   const entries = models.slice(offset, offset + 25).map(({ id, revision, name }) => {
      const { family } = readModelSnapshot(id, revision);
      if (family.style === 'minecraft' && family.purpose?.category === 'creature')
         peers ??= recentCreatures();
      const { art, comparisons } = contextFeedback(name, family, id, style, peers);
      return {
         id,
         name,
         modelRevision: revision,
         ...art,
         comparisons,
      };
   });
   return {
      target: currentSpace()?.target,
      ...style,
      pending,
      planningIssues: planningIssues(style),
      total: models.length,
      entries,
      nextOffset: offset + entries.length < models.length ? offset + entries.length : undefined,
   };
}
