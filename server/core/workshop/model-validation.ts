import type { Animation, Track } from '../../../shared/animation-schema.ts';
import {
   channelId,
   compileClip,
   loopBreaks,
   motionSamples,
} from '../../../shared/model-animation.ts';
import {
   AppearanceError,
   inScope,
   type ModelFamily,
   type Scope,
   structureOf,
} from '../../../shared/model-family.ts';
import { partition, unique } from '../../../shared/model-parts.ts';
import { bindRig, modelPose } from '../../../shared/model-pose.ts';
import type { Origin } from '../../../shared/sound-schema.ts';
import { UserError } from '../limits.ts';
import { validateModFamily } from '../../game/mods/rules.ts';
import { checkDesign, selectModel, storedFamily } from './model-schema.ts';
import { validateVisuals } from './visual-validation.ts';

/** Serialize exactly the document that will be persisted, including its format tag.
 * @param family Complete payload without publication metadata.
 * @param format Version being read or written. Only old v2 rows may use the former payload-only limit.
 * @returns Canonical validated JSON for a single SQLite field.
 */
function encodeFamily(family: ModelFamily, format: 2 | 3 | 4 | 5 | 6 | 7 | 8) {
   const { visuals, ...prior } = family;
   const { animations, sounds, soundLinks, ...base } = prior;
   const core = JSON.stringify({ format, ...base });
   const motion = animations ? JSON.stringify({ format, ...base, animations }) : core;
   const audio = sounds || soundLinks ? JSON.stringify({ format, ...prior }) : motion;
   const document = visuals ? JSON.stringify({ format, ...family }) : audio;
   if (visuals && (format < 6 || Buffer.byteLength(document) - Buffer.byteLength(audio) > 524288))
      throw new UserError(
         'Los efectos requieren el formato 6 o posterior y admiten hasta 512 KiB.'
      );
   if (Buffer.byteLength(audio) - Buffer.byteLength(motion) > 262144)
      throw new UserError('Las definiciones de sonido superan 256 KiB.');
   if (Buffer.byteLength(motion) - Buffer.byteLength(core) > 1024 * 1024)
      throw new UserError('La biblioteca de animaciones supera 1 MiB.');
   const excess = Buffer.byteLength(core) - 2 * 1024 * 1024;
   if (excess > (format === 2 ? Buffer.byteLength('"format":2,') : 0))
      throw new UserError(
         'La familia supera los 2 MiB. Reduce al menos ' + excess + ' bytes antes de publicar.'
      );
   return document;
}

/** Require distinct IDs which all resolve in the appropriate namespace.
 * @param ids References supplied by one member.
 * @param available Valid keys for the corresponding scope.
 * @returns Nothing.
 */
function references(ids: string[] | undefined, available: string[]): void {
   if (!ids) return;
   unique(ids);
   for (const id of ids)
      if (!available.includes(id))
         throw new AppearanceError('Referencia inexistente o incompatible «' + id + '».');
}

/** Validate local identities, shared conditions and event scopes without expanding geometry.
 * @param family Complete editable snapshot.
 * @param legacy Allow opening older events checked only against the plain model for repair.
 * @param reading Skip motion preflight for already validated publications.
 * @returns Loop discontinuity warnings. Invalid references prevent publication.
 */
function relations(family: ModelFamily, legacy: boolean, reading: boolean) {
   const { variants, states, purpose, events = [] } = family;
   if (purpose && !Object.keys(purpose).length)
      throw new AppearanceError('Omite el propósito si aún no se ha definido.');
   if (purpose?.target && !purpose.target.edition && !purpose.target.version)
      throw new AppearanceError('Indica la edición o la versión, u omite el destino.');
   const ids = ['base', ...variants.map((v) => v.id)];
   const conditions = states.map((s) => s.id);
   unique([...ids, ...conditions]);
   unique(events.map((e) => e.id));
   for (const variant of variants) {
      if (variant.partOverrides) unique(variant.partOverrides.map((p) => p.id));
      if ('colors' in variant && !Object.keys(variant.colors).length)
         throw new AppearanceError('Indica los colores de la variante.');
      selectModel(family, { variantId: variant.id });
   }
   const resolved: Resolved[] = ids.map((variantId) => ({ variantId, source: variantId }));
   for (const state of states) {
      if (state.variantId && state.variantIds)
         throw new AppearanceError('Indica variantId o variantIds, no ambos.');
      const allowed = state.variantId ? [state.variantId] : (state.variantIds ?? ids);
      references(allowed, ids);
      references(
         state.overrides?.map((o) => o.variantId),
         allowed
      );
      for (const entry of [state, ...(state.overrides ?? [])]) {
         if (entry.modelId) references([entry.modelId], ids);
         if (
            (entry !== state && !entry.colors && !entry.modelId) ||
            (entry.colors && !Object.keys(entry.colors).length)
         )
            throw new AppearanceError('Falta un cambio de color o modelo.');
      }
      for (const variantId of allowed) {
         const { source } = selectModel(family, { variantId, stateId: state.id });
         resolved.push({ variantId, stateId: state.id, source: source?.id ?? 'base' });
      }
   }
   for (const event of events) {
      references(event.variantIds, ids);
      references(event.stateIds, conditions);
      const applicable = scopeCases(
         event,
         legacy && !event.stateIds ? resolved.filter((c) => !c.stateId) : resolved
      );
      for (const id of new Set(applicable.map((c) => c.source))) {
         const parts =
            structureOf(
               family,
               variants.find((v) => v.id === id)
            )?.parts ?? [];
         references(
            event.partIds,
            parts.map((p) => p.id)
         );
         references(
            event.anchorIds,
            parts.flatMap((p) => p.anchors?.map((a) => a.id) ?? [])
         );
      }
   }
   const library = family.animations ?? [];
   unique(library.map((c) => c.id));
   soundRelations(family, resolved);
   return {
      cost: validateVisuals(family, resolved),
      warnings: library.flatMap((clip) => validateClip(family, clip, resolved, reading)),
   };
}

type Resolved = { variantId: string; stateId?: string; source: string };

/** Resolve sound triggers and emitters over the intersection of valid appearances.
 * @param family Complete candidate.
 * @param resolved Compatible appearance matrix after state substitutions.
 * @returns Nothing. Dangling or unusable references block publication.
 */
function soundRelations(family: ModelFamily, resolved: Resolved[]) {
   const { sounds = [], soundLinks = [] } = family;
   unique(sounds.map((s) => s.id));
   unique(soundLinks.map((s) => s.id));
   /** Check an emitter on each actual rig, including anchor ownership.
    * @param name Human-readable owner.
    * @param origin Optional emitter.
    * @param cases Matching combinations.
    * @returns Nothing.
    */
   function check(name: string, origin: Origin | undefined, cases: Resolved[]) {
      if (!origin) return;
      const { partId, anchorId, position } = origin;
      if (position && anchorId)
         throw new AppearanceError('Elige posición o anclaje en «' + name + '».');
      if (!partId && !anchorId) return;
      for (const { source, variantId, stateId } of cases) {
         const rig = structureOf(
            family,
            family.variants.find((v) => v.id === source)
         );
         if (
            !rig?.parts.some(
               (p) =>
                  (!partId || partId === p.id) &&
                  (!anchorId || p.anchors?.some((a) => a.id === anchorId))
            )
         )
            throw new AppearanceError(
               'Origen de «' +
                  name +
                  '» incompatible en ' +
                  variantId +
                  '/' +
                  (stateId ?? 'sin estado') +
                  ': ' +
                  (anchorId ?? partId) +
                  '.'
            );
      }
   }
   for (const s of sounds) {
      unique(s.variantIds ?? []);
      unique(s.stateIds ?? []);
      check(s.name, s.origin, scopeCases(s, resolved));
   }
   for (const link of soundLinks) {
      unique(link.variantIds ?? []);
      unique(link.stateIds ?? []);
      const sound = sounds.find((s) => s.id === link.soundId);
      if (!sound) throw new AppearanceError('Sonido inexistente: ' + link.soundId + '.');
      const { trigger: t } = link;
      let scope: Scope | undefined;
      if ('animationId' in t) {
         const clip = family.animations?.find((c) => c.id === t.animationId);
         scope = clip;
         if (t.markerId) {
            const marker = clip?.markers?.find((m) => m.id === t.markerId);
            if (!marker || !clip)
               throw new AppearanceError(
                  'Marcador inexistente: ' + t.animationId + '/' + t.markerId + '.'
               );
            const at = marker.timeMs + (link.offsetMs ?? 0);
            if (at < 0 || at > clip.durationMs)
               throw new AppearanceError(
                  'El sonido de «' + link.id + '» queda fuera de la animación.'
               );
         }
      } else if ('eventId' in t) scope = family.events?.find((e) => e.id === t.eventId);
      else scope = { stateIds: [t.stateId] };
      if (!scope || ((!('markerId' in t) || !t.markerId) && (link.offsetMs ?? 0) < 0))
         throw new AppearanceError('Activación de sonido inválida: ' + link.id + '.');
      const compatible = resolved.filter(
         (c) => inScope(sound, c.variantId, c.stateId) && inScope(scope, c.variantId, c.stateId)
      );
      check(link.id, link.origin, scopeCases({ ...link, name: link.id }, compatible));
   }
}

/** Require every explicitly named appearance to match at least one compatible case.
 * @param scope Named definition with optional variant and state constraints.
 * @param resolved Compatible combinations after applying all substitutions.
 * @returns Every applicable case, including the plain variant for unrestricted conditions.
 */
function scopeCases(scope: Scope & { name: string }, resolved: Resolved[]) {
   const cases = resolved.filter((c) => inScope(scope, c.variantId, c.stateId));
   if (
      !cases.length ||
      scope.variantIds?.some((id) => !cases.some((c) => c.variantId === id)) ||
      scope.stateIds?.some((id) => !cases.some((c) => c.stateId === id))
   )
      throw new AppearanceError(
         'No hay una apariencia compatible para todas las referencias de «' + scope.name + '».'
      );
   return cases;
}

/** Check each authored key, including overrides, independently of runtime sampling.
 * @param clip Owner of the track set.
 * @param tracks Main or exception channels.
 * @returns Nothing.
 */
function checkTracks(clip: Animation, tracks: Track[]) {
   unique(tracks.map(channelId));
   for (const t of tracks) {
      let previous = -1;
      for (const key of t.keys) {
         if (
            key.timeMs <= previous ||
            key.timeMs > clip.durationMs ||
            (key.direct !== undefined && t.kind !== 'rotation')
         )
            throw new AppearanceError(
               'Revisa el tiempo o el giro de «' +
                  clip.name +
                  '», ' +
                  channelId(t) +
                  ' en ' +
                  key.timeMs +
                  ' ms.'
            );
         if (
            clip.mode === 'rest' &&
            key.timeMs === clip.durationMs &&
            key.value !== (t.kind === 'scale' ? 1 : 0)
         )
            throw new AppearanceError(
               'Reserva tiempo para volver al reposo en ' + channelId(t) + '.'
            );
         previous = key.timeMs;
      }
   }
}

/** Check transitions and bindings on every effective appearance, including substituted rigs.
 * @param family Parsed snapshot including the whole library.
 * @param clip One motion definition.
 * @param resolved All legal combinations of the family's states and variants.
 * @param reading Skip preflight of previously published matrices.
 * @returns Advisory loop warnings, distinct from blocking errors.
 */
function validateClip(
   family: ModelFamily,
   clip: Animation,
   resolved: Resolved[],
   reading: boolean
) {
   const library = family.animations ?? [];
   const cases = scopeCases(clip, resolved);
   unique(clip.variantIds ?? []);
   unique(clip.stateIds ?? []);
   unique(clip.eventIds ?? []);
   unique(clip.markers?.map((m) => m.id) ?? []);
   unique(clip.transitions?.map((t) => t.to) ?? []);
   unique(clip.overrides?.map((o) => o.variantId + '/' + (o.stateId ?? '')) ?? []);
   unique(clip.layers?.map((l) => l.animationId) ?? []);
   if (!clip.tracks.length && !clip.layers?.length)
      throw new AppearanceError('Añade al menos una pista o una capa a «' + clip.name + '».');
   checkTracks(clip, clip.tracks);
   for (const layer of clip.layers ?? []) {
      unique(layer.partIds ?? []);
      unique(layer.channels?.map(channelId) ?? []);
   }
   for (const o of clip.overrides ?? []) {
      if (
         !cases.some((c) => c.variantId === o.variantId && (!o.stateId || c.stateId === o.stateId))
      )
         throw new AppearanceError('Excepción sin apariencia en «' + clip.name + '».');
      checkTracks(clip, o.tracks);
   }
   for (const id of clip.eventIds ?? []) {
      const event = family.events?.find((e) => e.id === id);
      if (!event || !cases.some((c) => inScope(event, c.variantId, c.stateId)))
         throw new AppearanceError('Evento incompatible «' + id + '» en ' + clip.name + '.');
   }
   for (const transition of clip.transitions ?? []) {
      const target = library.find((other) => other.id === transition.to);
      if (!target || target === clip || !cases.some((c) => inScope(target, c.variantId, c.stateId)))
         throw new AppearanceError(
            'Transición incompatible de «' + clip.name + '» a ' + transition.to + '.'
         );
      if (
         target.mode !== 'loop' &&
         target.mode !== 'pingPong' &&
         transition.durationMs > target.durationMs
      )
         throw new AppearanceError(
            'La transición a «' + target.name + '» supera la duración del destino.'
         );
   }
   const warnings = new Set<string>();
   const checked = new Set<string>();
   for (const { variantId, stateId, source } of cases) {
      const rig = structureOf(
         family,
         family.variants.find((v) => v.id === source)
      );
      if (!rig)
         throw new AppearanceError(
            '«' +
               clip.name +
               '» requiere estructura en ' +
               variantId +
               '/' +
               (stateId ?? 'sin estado') +
               '.'
         );
      for (const m of clip.markers ?? []) {
         if (
            m.timeMs > clip.durationMs ||
            ((m.partId || m.anchorId) &&
               !rig.parts.some(
                  (p) =>
                     (!m.partId || m.partId === p.id) &&
                     (!m.anchorId || p.anchors?.some((a) => a.id === m.anchorId))
               ))
         )
            throw new AppearanceError(
               '«' +
                  clip.name +
                  '»: marcador «' +
                  m.id +
                  '» incompatible en ' +
                  variantId +
                  '/' +
                  (stateId ?? 'sin estado') +
                  '.'
            );
      }
      const program = compileClip(library, clip.id, rig, variantId, stateId);
      if (reading) continue;
      const exceptions = program.layers.flatMap(
         ({ clip }) =>
            clip.overrides
               ?.filter((o) => o.variantId === variantId && (!o.stateId || o.stateId === stateId))
               .map((o) => clip.id + '/' + o.variantId + '/' + (o.stateId ?? '')) ?? []
      );
      const key = [source, ...exceptions].join('|');
      if (checked.has(key)) continue;
      checked.add(key);
      try {
         const sample = bindRig(rig);
         for (const pose of motionSamples(program, library.length)) sample(pose, false);
      } catch (error) {
         if (error instanceof AppearanceError)
            throw new AppearanceError(
               '«' +
                  clip.name +
                  '» en ' +
                  variantId +
                  '/' +
                  (stateId ?? 'sin estado') +
                  ': ' +
                  error.message
            );
         throw error;
      }
      if (clip.mode === 'loop') {
         const breaks = loopBreaks(program);
         if (breaks.length)
            warnings.add('«' + clip.name + '»: salto al repetir en ' + breaks.join(', ') + '.');
      }
   }
   return [...warnings];
}

/** Check the common Minecraft profile across all geometry sources and clip overrides.
 * @param family Complete family including any inherited media.
 * @returns Nothing. Invalid combinations must be corrected before reviewing or saving.
 */
function checkMinecraft(family: ModelFamily): void {
   const { purpose, design, variants, animations = [], sounds, soundLinks, visuals } = family;
   if (!purpose?.category)
      throw new UserError('Indica la categoría de Minecraft en purpose.category.');
   if (family.pixelsPerBlock !== 16)
      throw new UserError('Usa 16 píxeles por bloque para el estilo Minecraft.');
   const block = purpose.category === 'block';
   for (const source of [design, ...variants.flatMap((v) => ('design' in v ? [v.design] : []))]) {
      if (!('cuboids' in source))
         throw new UserError(
            'Usa design.cuboids con texturas por cara para Minecraft o el estilo libre para pintar vóxeles.'
         );
      if (block && source.size.some((value) => value !== 16))
         throw new UserError('Usa un lienzo de 16 × 16 × 16 para un bloque de Minecraft.');
   }
   for (const clip of animations) {
      const tracks = [...clip.tracks, ...(clip.overrides ?? []).flatMap((o) => o.tracks)];
      if (tracks.some((t) => t.kind === 'scale'))
         throw new UserError('Mueve piezas rígidas sin animar la escala en «' + clip.name + '».');
   }
   if (!block) return;
   if (animations.some((a) => !a.eventIds?.length || a.mode === 'loop' || a.mode === 'pingPong'))
      throw new UserError(
         'Un bloque común permanece quieto. Vincula cada movimiento puntual a una acción.'
      );
   if (sounds?.some((s) => s.loop) || soundLinks?.some((l) => 'stateId' in l.trigger))
      throw new UserError(
         'Vincula los sonidos del bloque a acciones puntuales, como pisar o romper.'
      );
   if (
      visuals?.effects?.some((e) => e.mode === 'loop') ||
      visuals?.links?.some((l) => 'stateId' in l.trigger)
   )
      throw new UserError('Vincula los efectos del bloque a acciones puntuales.');
}

/** Validate the entire merged document against the same schema used on reopening.
 * @param input Complete stored or prospective document, including the format tag.
 * @param mode Open or import a saved family, including pre-v4 event scopes. Reads skip motion preflight.
 * @returns Editable fields and the exact serialized value approved for storage.
 */
export function validateFamily(input: unknown, mode?: 'read' | 'import') {
   const result = storedFamily.safeParse(input);
   if (!result.success)
      throw new UserError(
         'La familia completa no cumple el formato o sus límites. Comprueba ' +
            result.error.issues[0].path.join('.') +
            '.'
      );
   const { format, ...family } = result.data;
   if ((format === 8) !== Boolean(family.mod))
      throw new UserError('La configuración del mod requiere el formato 8.');
   if (family.mod) validateModFamily(family, family.mod);
   if (family.style === 'minecraft') checkMinecraft(family);
   const document = encodeFamily(family, format);
   try {
      const { cost, warnings } = relations(
         family,
         mode !== undefined && format < 4,
         mode === 'read'
      );
      return { family, document, warnings, cost };
   } catch (error) {
      if (error instanceof AppearanceError) throw new UserError(error.message);
      throw error;
   }
}

/** Validate every distinct geometry and inherited rig once before preview or publication.
 * @param family Complete candidate after applying incremental changes.
 * @returns Checked base frame for the cover.
 */
export function checkGeometry(family: ModelFamily) {
   const base = checkDesign(family.design);
   try {
      for (const variant of [undefined, ...family.variants]) {
         if (
            variant &&
            'colors' in variant &&
            variant.structure === undefined &&
            !variant.partOverrides
         )
            continue;
         const { design, structure } = selectModel(family, { variantId: variant?.id });
         const grid = variant && !('colors' in variant) ? checkDesign(design) : base;
         if (!structure) continue;
         modelPose(structure);
         const { owner } = partition(grid, structure);
         for (const {
            at: [x, y, z],
            size: [w, h, d],
         } of grid.cuboids ?? []) {
            const piece = owner(x, y, z);
            for (let j = y; j < y + h; j++)
               for (let k = z; k < z + d; k++)
                  for (let i = x; i < x + w; i++)
                     if (owner(i, j, k) !== piece)
                        throw new AppearanceError(
                           'Cada prisma debe moverse como una sola pieza. Revisa sus regiones.'
                        );
         }
      }
   } catch (error) {
      if (error instanceof AppearanceError) throw new UserError(error.message);
      throw error;
   }
   return base;
}
