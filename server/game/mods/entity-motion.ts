import { type MotionBinding, motionTriggers, sampleTiming } from '../../../shared/entity-motion.ts';
import { compileClip, evaluate } from '../../../shared/model-animation.ts';
import {
   AppearanceError,
   type Appearance,
   type ModelFamily,
} from '../../../shared/model-family.ts';
import { cuboidOwners, hierarchy, type Grid, type Structure } from '../../../shared/model-parts.ts';
import { bindRig } from '../../../shared/model-pose.ts';
import type { Point } from '../../../shared/types.ts';
import { UserError } from '../../core/limits.ts';

export type Joint = { id: string; parent: number; pivot: Point; boxes: number[] };
export type GameClip = MotionBinding & { duration: number; frames: number[][] };
export type GameMotion = { joints: Joint[]; clips: GameClip[] };
const offsets = { translation: 0, rotation: 3, scale: 6 };

/** Assign complete cuboids to a parent-first rig, including a static synthetic root.
 * @param grid Resolved paint and occupancy used by the workshop.
 * @param structure Effective rest frames and joint regions.
 * @returns Ordered nodes with absolute pivots and indices into the unchanged atlas.
 */
function jointsFor(grid: Grid, structure: Structure): Joint[] {
   const rest = bindRig(structure)([]);
   const joints: Joint[] = [{ id: '', parent: -1, pivot: [0, 0, 0], boxes: [] }];
   for (const { part } of hierarchy(structure)) {
      const frame = rest.get(part.id);
      if (!frame) throw new UserError('Falta el pivote de «' + part.name + '».');
      joints.push({
         id: part.id,
         parent: joints.findIndex((j) => j.id === (part.parentId ?? '')),
         pivot: frame.pivot,
         boxes: [],
      });
   }
   for (const [index, id] of cuboidOwners(grid, structure).entries()) {
      const joint = joints.find((j) => j.id === id);
      if (!joint) throw new UserError('No se encontró la pieza del prisma ' + (index + 1) + '.');
      joint.boxes.push(index);
   }
   return joints;
}

/** Bake scoped workshop programs into local XYZ channels shared by both game adapters.
 * @param family Validated clip library with the author's events.
 * @param selected Identity and state before geometry substitution.
 * @param structure Effective rig after applying variant overrides.
 * @param grid Validated model frame at rest.
 * @param bindings Checked game triggers, events and clip IDs.
 * @returns Parent-first rig and evenly timed local translation, rotation and scale samples.
 */
export function gameMotion(
   family: ModelFamily,
   selected: Appearance,
   structure: Structure | undefined,
   grid: Grid,
   bindings: MotionBinding[]
): GameMotion {
   if (!structure)
      throw new UserError('Define las piezas y pivotes antes de exportar animaciones.');
   try {
      const joints = jointsFor(grid, structure);
      const index = new Map(joints.map((joint, i) => [joint.id, i]));
      const neutral = joints.flatMap(() => [0, 0, 0, 0, 0, 0, 1, 1, 1]);
      const sample = bindRig(structure);
      const clips: GameClip[] = [];
      for (const trigger of motionTriggers) {
         const binding = bindings.find((b) => b.trigger === trigger);
         if (!binding) continue;
         const program = compileClip(
            family.animations ?? [],
            binding.animationId,
            structure,
            selected.variantId ?? 'base',
            selected.stateId
         );
         const { ping, steps, duration } = sampleTiming(program.clip);
         const frames: number[][] = [];
         for (let i = 0; i <= steps; i++) {
            const time = (i * duration) / steps;
            const pose = evaluate(
               program,
               ping && time > duration / 2 ? duration - time : time,
               false
            );
            sample(pose, false);
            const frame = neutral.slice();
            for (const channel of pose) {
               const joint = index.get(channel.partId);
               if (joint === undefined) throw new UserError('La pista necesita una pieza ausente.');
               frame[joint * 9 + offsets[channel.kind] + 'xyz'.indexOf(channel.axis)] =
                  channel.value;
            }
            frames.push(frame);
         }
         clips.push({ ...binding, duration, frames });
      }
      return { joints, clips };
   } catch (error) {
      if (error instanceof AppearanceError) throw new UserError(error.message);
      throw error;
   }
}
