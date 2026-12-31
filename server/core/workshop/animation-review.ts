import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { PNG } from 'pngjs';
import { Box3, Vector3 } from 'three';
import { z } from 'zod';

import { localId } from '../../../shared/animation-schema.ts';
import {
   compileClip,
   crossfade,
   type Fade,
   localTime,
   loopBreaks,
   type Program,
} from '../../../shared/model-animation.ts';
import { inScope, type ModelFamily, selectionFor } from '../../../shared/model-family.ts';
import { hierarchy, partition, type Pose, type Structure } from '../../../shared/model-parts.ts';
import { programCues } from '../../../shared/model-time.ts';
import { modelPose } from '../../../shared/model-pose.ts';
import { frameThumbnail } from '../../../src/scene/rendering/framing.ts';
import { rasterize } from '../../../src/scene/rendering/raster.ts';
import { visualScene, rasterEffects } from '../../../src/scene/workshop/visual-scene.ts';
import { voxelMeshes, whitePixel } from '../../../src/scene/workshop/voxelMesh.ts';
import { UserError } from '../limits.ts';
import { checkDesign, partId, selection, selectModel } from './model-schema.ts';
import { sprites, type TextureBank } from './visual-assets.ts';

const time = z.number().min(0).max(3600000);
export const reviewOptions = z.strictObject({
   animationId: localId,
   seed: z.uint32().optional(),
   eventId: localId.optional(),
   effectIds: z
      .array(localId)
      .min(1)
      .max(16)
      .optional()
      .describe('Solo one or more named effects from time zero instead of following bindings.'),
   isolate: z
      .strictObject({ kind: z.enum(['emitter', 'material', 'trail', 'light']), id: localId })
      .optional(),
   disabled: z.boolean().optional().describe('Suppress visual effects only.'),
   compareEffects: z.boolean().optional().describe('Same pose twice, without and with visuals.'),
   padding: z
      .number()
      .min(1)
      .max(6)
      .optional()
      .describe('Fixed framing multiplier. Default 1.25 with a visual library.'),
   selection: selection.optional(),
   partId: partId
      .optional()
      .describe('Inspect one part. For an empty transform node the image shows its descendants.'),
   view: z
      .enum(['pose', 'sequence', 'sheet', 'compare', 'seam', 'transition'])
      .optional()
      .describe(
         'One pose, individual PNGs, row-major contact sheet, rest versus timeMs, seam, or a transition sheet.'
      ),
   timeMs: time.optional().describe('Absolute elapsed milliseconds. Default zero.'),
   endMs: time
      .optional()
      .describe(
         'Last instant. Use a smaller value for reverse review. Defaults to clip duration or end of the final transition.'
      ),
   frames: z.int().min(2).max(12).optional(),
   camera: z.enum(['isometric', 'front', 'back', 'left', 'right', 'top']).optional(),
   transitions: z
      .array(z.strictObject({ atMs: time, to: localId }))
      .min(1)
      .max(12)
      .optional()
      .describe(
         'Follow declared transitions in increasing absolute time. Interruptions start from the effective pose at atMs.'
      ),
   repeat: z
      .boolean()
      .optional()
      .describe('Override repetition. False exposes the exact last key of a cycle.'),
});
export const effectOptions = reviewOptions.extend({ animationId: localId.optional() });
type Inspection = z.infer<typeof effectOptions>;
type Review = z.infer<typeof reviewOptions>;
type Segment = { start: number; program: Program; fade?: Fade };

/** Evaluate a transition timeline at an arbitrary instant, with no traversal history.
 * @param segments Prepared crossfades sorted by start time.
 * @param structure Effective rig.
 * @param at Global elapsed milliseconds.
 * @param repeat Optional mode override.
 * @returns Effective pose, active clip and its local time.
 */
function instant(segments: Segment[], structure: Structure, at: number, repeat?: boolean) {
   const active = segments.findLast((s) => s.start <= at) ?? segments[0];
   const time = at - active.start;
   const pose = crossfade(structure, active.program, time, repeat, active.fade);
   return { pose, active, time };
}

/** Build the requested inspection times in chronological display order.
 * @param input Validated request with optional time interval.
 * @param duration Primary clip duration in milliseconds.
 * @param end Last declared crossfade endpoint.
 * @returns Ordered absolute sample times. Null denotes rest.
 */
function samples(input: Inspection, duration: number, end: number): (number | null)[] {
   const start = input.timeMs ?? 0;
   if (!input.view || input.view === 'pose') return [start];
   if (input.view === 'compare') return [null, start];
   if (input.view === 'seam') {
      const delta = Math.min(50, duration / 10);
      return [duration - delta, duration, duration + delta];
   }
   const stop = input.endMs ?? (end || duration);
   if (stop === start) throw new UserError('Selecciona dos instantes distintos.');
   return Array.from(
      { length: input.frames ?? 6 },
      (_, i) => start + ((stop - start) * i) / ((input.frames ?? 6) - 1)
   );
}

/** Collect every crossing for a single interval regardless of the number of images.
 * @param segments Ordered activations of primary clips.
 * @param from Global departure time in milliseconds.
 * @param to Global arrival time, possibly earlier.
 * @param repeat Explicit playback override.
 * @returns At most 2048 timed crossings and a truncation flag.
 */
export function timelineCues(segments: Segment[], from: number, to: number, repeat?: boolean) {
   const hits: ReturnType<typeof programCues>['hits'] = [];
   const limit = 2048;
   const reverse = to < from;
   const order = segments.map((_, i) => i);
   for (const i of reverse ? order.reverse() : order) {
      const { program, start } = segments[i];
      const stop = segments[i + 1]?.start ?? Infinity;
      const low = Math.min(from, to),
         high = Math.max(from, to);
      if (high < start || low >= stop || from === to) continue;
      const head = reverse ? Math.min(from, stop) : from < start ? start - 0.000001 : from;
      const tail = reverse ? Math.max(start, to) : Math.min(to, stop - 0.000001);
      if ((reverse ? head - tail : tail - head) <= 0) continue;
      const result = programCues(
         program,
         head - start,
         tail - start,
         repeat,
         limit - hits.length + (head < start ? 1152 : 0)
      );
      for (const hit of result.hits) {
         if (head < start && hit.atMs === 0 && hit.localMs !== 0) continue;
         if (hits.length === limit) return { hits, limit, truncated: true };
         hits.push({ ...hit, atMs: hit.atMs + start });
      }
      if (result.truncated) return { hits, limit, truncated: true };
   }
   return { hits, limit, truncated: false };
}

/** Bind clips and interruption poses once for both visual and auditory review.
 * @param family Private snapshot.
 * @param input Validated clip, selection, interval and transition options from reviewOptions.
 * @returns Consistent sample times, resolved geometry and activation history.
 */
export function reviewTimeline(family: ModelFamily, input: Review) {
   const library = family.animations ?? [];
   const requested = library.find((c) => c.id === input.animationId);
   if (!requested) throw new UserError('No existe la animación solicitada.');
   const { design, structure, variant, state } = selectModel(
      family,
      input.selection ?? selectionFor(family, requested)
   );
   if (!structure) throw new UserError('La apariencia elegida no tiene estructura.');
   const variantId = variant?.id ?? 'base';
   const first = compileClip(library, input.animationId, structure, variantId, state?.id);
   const segments: Segment[] = [{ start: 0, program: first }];
   let end = 0;
   for (const step of input.transitions ?? []) {
      const previous = segments[segments.length - 1];
      const transition = previous.program.clip.transitions?.find((t) => t.to === step.to);
      if (!transition || (segments.length > 1 && previous.start >= step.atMs))
         throw new UserError('Revisa la transición y el orden de los instantes.');
      const from = instant(segments, structure, step.atMs, input.repeat).pose;
      const program = compileClip(library, step.to, structure, variantId, state?.id);
      segments.push({ start: step.atMs, program, fade: { ...transition, from } });
      end = step.atMs + transition.durationMs;
   }
   if (input.view === 'transition' && !end)
      throw new UserError('Indica las transiciones que quieres revisar.');
   if (input.view === 'seam' && (end || first.clip.mode !== 'loop'))
      throw new UserError('Selecciona un bucle sin transiciones.');
   const times = samples(input, first.clip.durationMs, end);

   return { design, structure, state, variantId, first, segments, end, times };
}

/** Resolve a static inspection without inventing a motion track.
 * @param family Private family.
 * @param input Temporary preview choices.
 * @returns Static timeline, with the same sample semantics as motion review.
 */
function stationary(family: ModelFamily, input: Inspection) {
   if (input.transitions || input.view === 'transition')
      throw new UserError('Selecciona la animación inicial.');
   const effect = family.visuals?.effects?.find((e) => input.effectIds?.includes(e.id));
   const event = family.events?.find((e) => e.id === input.eventId);
   const { design, structure, variant, state } = selectModel(
      family,
      input.selection ?? selectionFor(family, effect ?? event ?? {})
   );
   const duration = effect?.durationMs ?? 1000;
   const segments: Segment[] = [];
   return {
      design,
      structure: structure ?? { parts: [] },
      variantId: variant?.id ?? 'base',
      state,
      first: undefined,
      segments,
      times: samples(input, duration, 0),
   };
}

/** Render poses of a private family under one fitted camera and a bounded pixel budget.
 * @param family Validated draft with editable designs.
 * @param input Selected animation, appearance, optional transitions and visual inspection parameters.
 * @param input.animationId Optional primary clip.
 * @param input.seed Deterministic particle seed.
 * @param input.eventId Event to launch at zero.
 * @param input.effectIds Direct auditions.
 * @param input.isolate Component filter.
 * @param input.disabled Hide all effects.
 * @param input.compareEffects Before/after inspection.
 * @param input.padding Fixed framing multiplier.
 * @param bank Session texture imports.
 * @param input.selection Optional variant and condition.
 * @param input.partId Optional isolated part.
 * @param input.view Review mode, defaulting to a single pose.
 * @param input.timeMs Global start time.
 * @param input.endMs Optional last sample time.
 * @param input.frames Sequence length.
 * @param input.camera Viewing direction.
 * @param input.transitions Scheduled switches including interruptions.
 * @param input.repeat Override authored cycling.
 * @returns MCP metadata and PNG images. No changes to the draft or published family.
 */
export function reviewAnimation(
   family: ModelFamily,
   input: Inspection,
   bank: TextureBank = new Map()
): CallToolResult {
   const isolated = input.isolate;
   if (
      isolated &&
      !input.animationId &&
      !input.eventId &&
      !input.effectIds &&
      !input.selection?.stateId
   ) {
      const effect = family.visuals?.effects?.find(
         (e) =>
            (!input.selection ||
               !('variantId' in input.selection) ||
               inScope(e, input.selection.variantId, input.selection.stateId)) &&
            e.components.some((c) => c.kind === isolated.kind && c.id === isolated.id)
      );
      if (!effect) throw new UserError('Selecciona un efecto que contenga el componente.');
      input = { ...input, effectIds: [effect.id] };
   }
   const plan = input.animationId
      ? reviewTimeline(family, { ...input, animationId: input.animationId })
      : stationary(family, input);
   const { design, structure, state, variantId, first, segments } = plan;
   const times = input.compareEffects ? [input.timeMs ?? 0, input.timeMs ?? 0] : plan.times;
   const lib = family.visuals;
   if (
      input.effectIds?.some(
         (id) => !lib?.effects?.some((e) => e.id === id && inScope(e, variantId, state?.id))
      ) ||
      (input.eventId &&
         !family.events?.some((e) => e.id === input.eventId && inScope(e, variantId, state?.id))) ||
      (input.isolate &&
         !lib?.effects?.some((e) =>
            e.components.some((c) => c.kind === input.isolate?.kind && c.id === input.isolate.id)
         ))
   )
      throw new UserError('Efecto, evento o componente incompatible con la revisión.');
   const grid = checkDesign(design);
   const owners = partition(grid, structure);
   const focus = new Set([input.partId]);
   if (input.partId && !owners.counts.get(input.partId)) {
      for (const { part } of hierarchy(structure)) {
         if (part.parentId && focus.has(part.parentId)) focus.add(part.id);
      }
      if (![...focus].some((id) => id && owners.counts.get(id)))
         throw new UserError('La parte seleccionada no contiene geometría.');
   }
   const pieces = voxelMeshes(grid, owners);
   let batch: ReturnType<typeof visualScene> | undefined;
   try {
      const visible = pieces.filter((p) => !input.partId || focus.has(p.id));
      if (lib && !input.disabled)
         batch = visualScene(
            lib,
            design.size,
            structure,
            variantId,
            state?.id,
            visible,
            sprites(family, bank)
         );
      const bounds = new Box3();
      const repeat = input.view === 'seam' ? true : input.repeat;
      const startTime = times[0] ?? 0,
         finish = times.at(-1) ?? startTime;
      const interval = timelineCues(segments, startTime, finish, repeat);
      let last: number | undefined;
      const frames = times.map((at, index) => {
         const effective = first ? instant(segments, structure, at ?? 0, repeat) : undefined;
         const pose: Pose = at === null ? [] : (effective?.pose ?? []);
         const clip = effective?.active.program.clip;
         const effects =
            at === null || (input.compareEffects && index === 0)
               ? undefined
               : batch?.sample(at, segments, { ...input, repeat });
         const matrices = modelPose(structure, pose);
         const meshes = visible.map((piece) => {
            const transform = matrices.get(piece.id)?.matrix;
            const box = piece.geometry.boundingBox?.clone();
            if (box) bounds.union(transform ? box.applyMatrix4(transform) : box);
            return { ...piece, transform };
         });
         const previous = last;
         const crossings =
            previous === undefined || at === null
               ? []
               : interval.hits.filter((h) =>
                    at >= previous
                       ? h.atMs > previous && h.atMs <= at
                       : h.atMs < previous && h.atMs >= at
                 );
         if (at !== null) last = at;
         const parts = [...matrices]
            .filter(([id]) => !input.partId || id === input.partId)
            .map(([id, p]) => ({
               id,
               worldPivot: p.pivot,
               worldAnchors: p.anchors,
               transform: p.matrix.toArray(),
            }));
         return {
            meshes,
            effects,
            info: {
               visual: effects
                  ? {
                       ...effects.stats,
                       visibleQuads: 0,
                       visibleParticles: 0,
                       rasterTruncated: false,
                       particles: effects.motes.slice(0, 32).map((m) => ({
                          position: m.position.toArray(),
                          size: m.scale.toArray(),
                          opacity: m.opacity,
                          intensity: m.intensity,
                          color: m.color.toArray(),
                       })),
                    }
                  : undefined,
               timeMs: at,
               animationId: at === null ? undefined : clip?.id,
               localMs:
                  at === null || !clip ? undefined : localTime(clip, effective?.time ?? 0, repeat),
               pose,
               parts,
               markers: crossings.map((m) => m.markerId),
               crossings,
            },
         };
      });
      const width = frames.length === 1 ? 560 : 352,
         height = frames.length === 1 ? 400 : 264;
      const direction = {
         isometric: [1, 0.65, 1.6],
         front: [0, 0, 1],
         back: [0, 0, -1],
         left: [-1, 0, 0],
         right: [1, 0, 0],
         top: [0, 1, 0.00001],
      }[input.camera ?? 'isometric'];
      const vertices = [];
      for (const x of [bounds.min.x, bounds.max.x])
         for (const y of [bounds.min.y, bounds.max.y])
            for (const z of [bounds.min.z, bounds.max.z]) vertices.push(x, y, z);
      const camera = frameThumbnail(
         [Float32Array.from(vertices)],
         bounds,
         width / height,
         new Vector3().fromArray(direction).normalize()
      );
      camera.zoom /= input.padding ?? (lib ? 1.25 : 1);
      camera.updateProjectionMatrix();
      const separate = input.view === 'sequence';
      const columns = separate ? 1 : Math.ceil(Math.sqrt(frames.length));
      const sheet = new PNG({
         width: width * columns,
         height: height * (separate ? 1 : Math.ceil(frames.length / columns)),
      });
      sheet.data.fill(0);
      const images: CallToolResult['content'] = [];
      for (const [i, frame] of frames.entries()) {
         const data = new Uint8ClampedArray(width * height * 4);
         const depth = new Float32Array(width * height);
         batch?.reset();
         for (const [j, p] of visible.entries())
            Object.assign(p, { transform: frame.meshes[j].transform });
         const count = batch && frame.effects ? batch.draw(frame.effects, camera) : 0;
         if (
            !rasterize(
               frame.meshes,
               camera,
               whitePixel,
               { width, height, data, depth },
               undefined,
               Math.floor(64000000 / frames.length)
            )
         )
            throw new UserError(
               'Reduce los fotogramas o aísla una pieza para revisar esta secuencia.'
            );
         if (batch && frame.info.visual) {
            const raster = rasterEffects(
               batch,
               count,
               camera,
               { width, height, data, depth },
               Math.floor(16000000 / frames.length)
            );
            frame.info.visual.visibleQuads = raster.visible;
            frame.info.visual.visibleParticles = raster.visibleParticles;
            frame.info.visual.rasterTruncated = raster.truncated;
         }
         const x = (i % columns) * width,
            y = separate ? 0 : Math.floor(i / columns) * height;
         for (let row = 0; row < height; row++)
            sheet.data.set(
               data.subarray(row * width * 4, (row + 1) * width * 4),
               ((row + y) * sheet.width + x) * 4
            );
         if (separate || i === frames.length - 1)
            images.push({
               type: 'image',
               mimeType: 'image/png',
               data: PNG.sync.write(sheet).toString('base64'),
            });
      }
      const details = {
         crossingLimit: interval.limit,
         crossingsTruncated: interval.truncated,
         crossingCount: interval.hits.length,
         variantId,
         stateId: state?.id,
         columns,
         frames: frames.map((f) => f.info),
         representation: batch
            ? 'Software depth-tested quads and sampled face lighting. Halos are sprites, no shadows or physical bloom. Up to 32 sample particles reported per frame.'
            : undefined,
         discontinuousChannels: first?.clip.mode === 'loop' ? loopBreaks(first) : undefined,
         scope: 'Local joint transforms and sampled visual review only. No collision, contact or in-game verification.',
      };
      return { content: [{ type: 'text', text: JSON.stringify(details) }, ...images] };
   } finally {
      batch?.dispose();
      for (const piece of pieces) piece.geometry.dispose();
   }
}
