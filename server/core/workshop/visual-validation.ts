import {
   AppearanceError,
   inScope,
   type ModelFamily,
   type Scope,
} from '../../../shared/model-family.ts';
import { unique } from '../../../shared/model-parts.ts';
import {
   type Effect,
   type VisualEdit,
   type VisualOrigin,
   type Visuals,
   visuals,
} from '../../../shared/visual-schema.ts';
import { UserError } from '../limits.ts';
import { selectModel } from './model-schema.ts';

/** Merge by stable ID before validating all dependencies together.
 * @param library Current private definitions.
 * @param edit Atomic deletions and field replacements.
 * @param edit.remove IDs to retire by collection.
 * @param edit.upsert Entries to merge, replacing array properties as a unit.
 * @returns A complete library without mutating the last valid draft.
 */
export function editVisuals(library: Visuals = {}, edit: VisualEdit) {
   const result: Record<string, unknown> = {};
   for (const key of visuals.keyof().options) {
      const old = library[key] ?? [];
      const remove = edit.remove?.[key] ?? [];
      const upsert = edit.upsert?.[key] ?? [];
      if (!old.length && !remove.length && !upsert.length) continue;
      unique(remove);
      unique(upsert.map((v) => v.id));
      const map = new Map<string, object>(old.map((v) => [v.id, v]));
      for (const id of remove)
         if (!map.delete(id)) throw new UserError('No existe ' + key + '/' + id + '.');
      for (const item of upsert) map.set(item.id, { ...map.get(item.id), ...item });
      result[key] = [...map.values()];
   }
   const parsed = visuals.safeParse(result);
   if (!parsed.success)
      throw new UserError(
         'Revisa la definición visual en ' + parsed.error.issues[0].path.join('.') + '.'
      );
   return parsed.data;
}

type Case = { variantId: string; stateId?: string; source: string };

/** Find a referenced resource with a useful diagnostic.
 * @param list Collection of one kind.
 * @param id Required ID.
 * @returns Matching definition.
 */
function need<T extends { id: string }>(list: T[] | undefined, id: string) {
   const item = list?.find((v) => v.id === id);
   if (!item) throw new AppearanceError('Referencia visual inexistente: ' + id + '.');
   return item;
}

/** Bound expansion and verify scopes against every compatible geometry owner.
 * @param family Fully parsed family.
 * @param cases Valid variant and state pairs.
 * @returns Preflight estimates for each composition.
 */
export function validateVisuals(family: ModelFamily, cases: Case[]) {
   if (!family.visuals) return [];
   const lib = family.visuals;
   const { effects, emitters, particles, textures, materials, links } = lib;
   for (const key of visuals.keyof().options) unique((lib[key] ?? []).map((v) => v.id));
   for (const t of textures ?? []) {
      if (t.assetId && !t.palette && !t.rows) continue;
      if (
         t.assetId ||
         t.local ||
         !t.palette ||
         !t.rows ||
         !t.rows.some((row) => /[^.]/.test(row)) ||
         t.rows.some(
            (row) =>
               row.length !== t.rows?.[0].length ||
               [...row].some((c) => c !== '.' && !t.palette?.[c])
         )
      )
         throw new AppearanceError('Revisa la textura y la transparencia de ' + t.id + '.');
   }
   for (const p of particles ?? []) {
      for (const id of p.textureIds ?? []) need(textures, id);
      if ((p.shape === 'sprite' && !p.textureIds) || p.scale?.some((x) => x <= 0 || x > 8))
         throw new AppearanceError('Revisa los fotogramas o escala de ' + p.id + '.');
   }
   for (const e of emitters ?? []) need(particles, e.particleId);
   const sources = new Map(
      [...new Set(cases.map((c) => c.source))].map((variantId) => [
         variantId,
         selectModel(family, { variantId }),
      ])
   );
   /** Check origin in an effective rig.
    * @param origin Requested binding.
    * @param source Geometry owner.
    * @param surface Whether an occupied part is required.
    * @returns True for a usable origin.
    */
   function valid(origin: VisualOrigin | undefined, source: string, surface = false) {
      if (!origin?.partId && !origin?.anchorId) return !surface;
      return !!sources
         .get(source)
         ?.structure?.parts.some(
            (p) =>
               (!origin.partId || p.id === origin.partId) &&
               (!origin.anchorId || p.anchors?.some((a) => a.id === origin.anchorId)) &&
               (!surface || p.regions?.length)
         );
   }
   for (const entry of [...(emitters ?? []), ...(lib.trails ?? []), ...(lib.lights ?? [])]) {
      if (
         ![...sources.keys()].some((s) =>
            valid(entry.origin, s, 'shape' in entry && entry.shape === 'surface')
         )
      )
         throw new AppearanceError('Origen visual inexistente: ' + entry.id + '.');
   }
   /** Restrict to reachable variant and condition pairs.
    * @param scope Optional variant and state lists.
    * @returns Matching appearances.
    */
   function applicable(scope: Scope) {
      const matches = cases.filter((c) => inScope(scope, c.variantId, c.stateId));
      unique(scope.variantIds ?? []);
      unique(scope.stateIds ?? []);
      if (
         !matches.length ||
         scope.variantIds?.some((id) => !matches.some((c) => c.variantId === id)) ||
         scope.stateIds?.some((id) => !matches.some((c) => c.stateId === id))
      )
         throw new AppearanceError('El alcance visual incluye variantes o estados incompatibles.');
      return matches;
   }
   for (const m of materials ?? []) {
      for (const key of new Set(applicable(m).map((c) => c.source))) {
         const view = sources.get(key);
         for (const r of m.regions) {
            if (
               !view ||
               (!r.symbols && !r.partId && !r.at && !r.faces) ||
               !valid(r, key) ||
               Boolean(r.at) !== Boolean(r.size) ||
               r.at?.some(
                  (x, i) =>
                     !Number.isInteger(x) || x < 0 || x + (r.size?.[i] ?? 0) > view.design.size[i]
               ) ||
               r.size?.some((n) => !Number.isInteger(n) || n <= 0) ||
               [...(r.symbols ?? '')].some((k) => !view.design.palette[k])
            )
               throw new AppearanceError(
                  'Región emisiva incompatible en ' + m.id + ' para ' + key + '.'
               );
         }
      }
   }
   const estimates = (effects ?? []).map((effect) => {
      const matches = applicable(effect);
      const owners = [...new Set(matches.map((c) => c.source))];
      let nodes = 0,
         active = 0,
         lights = 0,
         samples = 0,
         live = 0;
      /** Count every expansion, including repeated uses, before executing a graph.
       * @param current Effect being expanded.
       * @param stack Ancestors for cycle detection.
       * @param inherited Higher-priority origin.
       * @returns Nothing.
       */
      function visit(current: Effect, stack: string[], inherited?: VisualOrigin) {
         if (stack.includes(current.id) || stack.length >= 5)
            throw new AppearanceError(
               'Composición visual circular o demasiado profunda: ' + current.id + '.'
            );
         for (const item of current.components) {
            if (++nodes > 48) throw new AppearanceError('La composición supera 48 componentes.');
            if (
               current.mode === 'loop' &&
               current.durationMs < 500 &&
               (item.kind === 'light' || item.kind === 'material')
            )
               throw new AppearanceError(
                  'Evita pulsos luminosos de más de dos ciclos por segundo.'
               );
            if ((item.delayMs ?? 0) >= current.durationMs)
               throw new AppearanceError('Un componente visual empieza fuera de su efecto.');
            const origin = inherited ?? item.origin;
            if (item.kind === 'effect' || item.kind === 'material') {
               const child =
                  item.kind === 'effect' ? need(effects, item.id) : need(materials, item.id);
               if (matches.some((c) => !inScope(child, c.variantId, c.stateId)))
                  throw new AppearanceError('Alcance visual incompatible: ' + item.id + '.');
               if ('components' in child) visit(child, [...stack, current.id], origin);
               else if (child.lightRadius) lights++;
               if (origin && owners.some((s) => !valid(origin, s)))
                  throw new AppearanceError('Origen incompatible: ' + item.id + '.');
               continue;
            }
            const def =
               item.kind === 'emitter'
                  ? need(emitters, item.id)
                  : item.kind === 'light'
                    ? need(lib.lights, item.id)
                    : need(lib.trails, item.id);
            if (
               owners.some(
                  (s) => !valid(origin ?? def.origin, s, 'shape' in def && def.shape === 'surface')
               )
            )
               throw new AppearanceError('Origen incompatible: ' + item.id + '.');
            if ('particleId' in def) {
               active++;
               const life = need(particles, def.particleId).lifeMs ?? 600;
               const span = Math.min(
                  def.durationMs ?? current.durationMs,
                  Math.min(
                     item.durationMs ?? current.durationMs,
                     current.durationMs - (item.delayMs ?? 0)
                  ) - (def.delayMs ?? 0)
               );
               if (span <= 0) throw new AppearanceError('El emisor no llega a activarse.');
               const period = Math.min(current.durationMs, effect.durationMs);
               const bursts = def.rate ? Math.ceil((Math.min(life, span) * def.rate) / 1000) : 1;
               live +=
                  (def.count ?? 1) *
                  bursts *
                  (effect.mode === 'loop' || current.mode === 'loop'
                     ? Math.ceil((life + span - 1) / period)
                     : 1);
            } else if ('historyMs' in def || 'samples' in def || item.kind === 'trail')
               samples += need(lib.trails, item.id).samples ?? 20;
            else if ('lightRadius' in def && def.lightRadius) lights++;
         }
      }
      visit(effect, []);
      if (live > 1024 || active > 24 || lights > 6 || samples > 256)
         throw new AppearanceError(
            'Presupuesto excedido en ' +
               effect.id +
               ': máximo 1024 partículas, 24 emisores, 6 luces y 256 muestras de estela.'
         );
      return {
         id: effect.id,
         particles: live,
         emitters: active,
         lights,
         trailSamples: samples,
         components: nodes,
      };
   });
   for (const link of links ?? []) {
      const t = link.trigger;
      const effect = need(effects, link.effectId);
      let target: Scope;
      if ('animationId' in t) {
         const clip = need(family.animations, t.animationId);
         if ('markerId' in t) need(clip.markers, t.markerId);
         if ('timeMs' in t && t.timeMs > clip.durationMs)
            throw new AppearanceError('El disparador excede la animación.');
         target = clip;
      } else if ('eventId' in t) target = need(family.events, t.eventId);
      else target = { stateIds: [need(family.states, t.stateId).id] };
      const matches = applicable(link).filter(
         (c) => inScope(target, c.variantId, c.stateId) && inScope(effect, c.variantId, c.stateId)
      );
      if (
         !matches.length ||
         link.variantIds?.some((v) => !matches.some((c) => c.variantId === v)) ||
         link.stateIds?.some((s) => !matches.some((c) => c.stateId === s)) ||
         matches.some((c) => !valid(link.origin, c.source))
      )
         throw new AppearanceError('Asociación visual incompatible: ' + link.id + '.');
   }
   return estimates;
}
