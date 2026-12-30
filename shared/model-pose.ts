import { Euler, MathUtils, Matrix4, Vector3 } from 'three';

import { AppearanceError } from './model-family.ts';
import { hierarchy, type Pose, type Structure } from './model-parts.ts';
import type { Point } from './types.ts';

/** Compose a parent-local transform in pixels, XYZ degrees and positive axis multipliers.
 * @param position Translation before rotation.
 * @param rotation Local Euler angles.
 * @param scale Multipliers along local axes.
 * @returns Local-to-parent matrix with column vectors.
 */
function transform(
   position: Point = [0, 0, 0],
   rotation: Point = [0, 0, 0],
   scale: Point = [1, 1, 1]
) {
   const [x, y, z] = rotation.map(MathUtils.degToRad);
   return new Matrix4()
      .makeRotationFromEuler(new Euler(x, y, z, 'XYZ'))
      .scale(new Vector3(...scale))
      .setPosition(...position);
}

/** Keep composed frames invertible and within useful rendering precision.
 * @param matrix Global rest or posed transformation.
 * @returns Nothing.
 */
function checkMatrix(matrix: Matrix4) {
   if (
      !matrix.elements.every((n) => Number.isFinite(n) && Math.abs(n) <= 100000) ||
      !(matrix.determinant() > 1e-9)
   )
      throw new AppearanceError('La escala o la transformación acumulada está fuera de rango.');
}

/** Precompute the bind matrices and reuse channel storage during playback.
 * @param structure Arbitrary part forest in original model coordinates.
 * @returns A sampler whose frame matrices are borrowed until the next call.
 */
export function bindRig(structure: Structure) {
   const order = hierarchy(structure);
   const frames = new Map<
      string,
      {
         bind: Matrix4;
         matrix: Matrix4;
         pivot: Point;
         anchors: { id: string; name: string; position: Point }[];
      }
   >();
   const nodes = order.map(({ part }) => {
      const parent = part.parentId ? frames.get(part.parentId) : undefined;
      const bind = transform(part.rest?.position, part.rest?.rotation, part.rest?.scale);
      if (parent) bind.premultiply(parent.bind);
      checkMatrix(bind);
      const origin = part.pivot
         ? new Vector3(...part.pivot)
         : new Vector3().setFromMatrixPosition(bind);
      const basis = bind.clone().setPosition(origin);
      const matrix = new Matrix4();
      const frame = {
         matrix,
         bind,
         pivot: origin.toArray(),
         anchors: (part.anchors ?? []).map((a) => ({
            ...a,
            position: new Vector3(...a.position).toArray(),
         })),
      };
      frames.set(part.id, frame);
      const values: { rotation: Point; translation: Point; scale: Point } = {
         rotation: [0, 0, 0],
         translation: [0, 0, 0],
         scale: [1, 1, 1],
      };
      return {
         part,
         frame,
         parent,
         origin,
         basis,
         inverse: basis.clone().invert(),
         values,
         used: new Set<string>(),
      };
   });
   const byId = new Map(nodes.map((n) => [n.part.id, n]));
   const point = new Vector3();
   const euler = new Euler();
   const local = new Matrix4();
   /** Apply absolute offsets from rest. Each invocation fully replaces the preceding pose.
    * @param pose Legal local rotation, translation and scale channels.
    * @param points Include world pivots and anchors when needed for inspection.
    * @returns Borrowed per-part frames with model-space transforms.
    */
   function sample(pose: Pose, points = true) {
      for (const { used, values } of nodes) {
         used.clear();
         values.rotation.fill(0);
         values.translation.fill(0);
         values.scale.fill(1);
      }
      for (const { partId, axis, kind, value } of pose) {
         const node = byId.get(partId);
         if (!node) throw new AppearanceError('La pose se refiere a una parte inexistente.');
         const limit = node.part.motion?.find((m) => m.kind === kind && m.axis === axis);
         if (
            !limit ||
            node.used.has(kind + axis) ||
            !Number.isFinite(value) ||
            value < limit.min ||
            value > limit.max
         )
            throw new AppearanceError('Movimiento no permitido en «' + node.part.name + '».');
         node.used.add(kind + axis);
         node.values[kind]['xyz'.indexOf(axis)] = value;
      }
      for (const { parent, part, frame, origin, basis, inverse, values, used } of nodes) {
         const { matrix } = frame;
         if (parent) matrix.copy(parent.matrix);
         else matrix.identity();
         const { rotation: r, translation: d, scale: s } = values;
         if (
            used.size &&
            (r.some((v) => v !== 0) || d.some((v) => v !== 0) || s.some((v) => v !== 1))
         ) {
            euler.set(
               MathUtils.degToRad(r[0]),
               MathUtils.degToRad(r[1]),
               MathUtils.degToRad(r[2]),
               'XYZ'
            );
            local
               .makeRotationFromEuler(euler)
               .scale(point.fromArray(s))
               .setPosition(...d);
            matrix.multiply(basis).multiply(local).multiply(inverse);
            checkMatrix(matrix);
         }
         if (points) {
            point.copy(origin).applyMatrix4(matrix).toArray(frame.pivot);
            part.anchors?.forEach((a, i) =>
               point.fromArray(a.position).applyMatrix4(matrix).toArray(frame.anchors[i].position)
            );
         }
      }
      return frames;
   }
   return sample;
}

/** Compute rigid transformations from absolute rest voxels, preserving exact identity at rest.
 * @param structure Hierarchy shared by compatible geometry.
 * @param pose Temporary offsets on declared local axes. Missing channels use their rest values.
 * @returns Independent model-space transforms, pivots and anchor positions.
 */
export function modelPose(structure: Structure, pose: Pose = []) {
   return bindRig(structure)(pose);
}
