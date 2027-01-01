import { Box3, MathUtils, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';

import type { Point } from '../../../shared/types.ts';
import type { Space } from '../space.ts';

export type OrbitTarget = Point | 'top';

const viewpoint = new Vector3(0.78, 0.74, 1).normalize();
// A small southward offset keeps north up at the pole of the orbit controls.
const above = new Vector3(0, 1, 0.00001).normalize();

/** Frame a few blocks around a waypoint, preferring an unobstructed view from the current side.
 * @param camera Orbit camera before the visit.
 * @param center Center of the destination voxel.
 * @param at Looks up occupied cells along each candidate sightline.
 * @returns Nothing. Updates the camera position before the orbit controls aim it.
 */
export function frameWaypoint(camera: PerspectiveCamera, center: Vector3, at: Space['at']) {
   const direction = camera.getWorldDirection(new Vector3());
   const heading = Math.atan2(-direction.x, -direction.z);
   const voxel = center.clone().floor();
   const sample = new Vector3();
   const radius = 9;
   let best = 0;
   for (const elevation of [32, 12, 60]) {
      for (const turn of [0, 1, -1, 2, -2, 3, -3, 4]) {
         direction.setFromSphericalCoords(
            1,
            MathUtils.degToRad(90 - elevation),
            heading + (turn * Math.PI) / 4
         );
         let distance = radius;
         for (let step = 0.5; step <= radius + 0.25; step += 0.25) {
            sample.copy(center).addScaledVector(direction, step).floor();
            if (sample.equals(voxel)) continue;
            if (at(sample.x, sample.y, sample.z) < 0) continue;
            distance = step - 0.5;
            break;
         }
         if (distance <= best) continue;
         best = distance;
         camera.position.copy(center).addScaledVector(direction, distance);
         if (best === radius) return;
      }
   }
}

/**
 * Frame a visible slice while keeping high and low layers clear of the floating controls.
 * @param camera Orbit camera with the current viewport aspect ratio.
 * @param bounds Occupied world-space voxel bounds.
 * @param viewportHeight Available canvas height in CSS pixels, before overlaying the toolbars.
 * @param overhead Fit the model from above with north at the top of the screen.
 * @returns The world-space focus point for orbit controls.
 */
export function frameOrbit(
   camera: PerspectiveCamera,
   bounds: Box3,
   viewportHeight: number,
   overhead = false
) {
   const direction = overhead ? above : viewpoint;
   const center = bounds.getCenter(new Vector3());
   const half = bounds.getSize(new Vector3()).multiplyScalar(0.5);
   camera.fov = 38;
   camera.position.copy(center).add(direction);
   camera.lookAt(center);
   const inverse = camera.quaternion.clone().invert();
   const tangent = Math.tan(MathUtils.degToRad(camera.fov / 2));
   const toolbarMargin = 76;
   const vertical = MathUtils.clamp(1 - (2 * toolbarMargin) / viewportHeight, 0.5, 0.84);
   let distance = 0;
   const point = new Vector3();
   for (const x of [-half.x, half.x]) {
      for (const y of [-half.y, half.y]) {
         for (const z of [-half.z, half.z]) {
            point.set(x, y, z).applyQuaternion(inverse);
            const height = Math.max(
               Math.abs(point.x) / (camera.aspect * 0.84),
               Math.abs(point.y) / vertical
            );
            distance = Math.max(distance, point.z + height / tangent);
         }
      }
   }
   camera.position.copy(center).addScaledVector(direction, distance);
   camera.far = Math.max(1000, 6 * distance);
   camera.updateProjectionMatrix();
   return center;
}

/**
 * Fit the projected outline of a model in an orthographic card image.
 * @param positions Vertex positions packed in world-space XYZ order by chunk.
 * @param bounds Occupied world-space voxel bounds.
 * @param aspect Image width divided by height.
 * @param direction Unit vector from the target to the camera, defaulting to the gallery angle.
 * @param surfaceOnly Ignore underground side walls when framing a generated landscape.
 * @returns A camera with uniform padding on the limiting axis.
 */
export function frameThumbnail(
   positions: Iterable<Float32Array>,
   bounds: Box3,
   aspect: number,
   direction = viewpoint,
   surfaceOnly = false
) {
   const camera = new OrthographicCamera();
   const center = bounds.getCenter(new Vector3());
   const span = bounds.getSize(new Vector3()).length();
   camera.position.copy(center).addScaledVector(direction, span + 2);
   if (!direction.x && !direction.z) camera.up.set(0, 0, -1);
   camera.lookAt(center);
   camera.updateMatrixWorld();
   const projection = new Box3();
   const point = new Vector3();
   for (const xyz of positions) {
      for (let index = 0; index < xyz.length; index += 3) {
         if (surfaceOnly && xyz[index + 1] < bounds.min.y) continue;
         point.fromArray(xyz, index).applyMatrix4(camera.matrixWorldInverse);
         projection.expandByPoint(point);
      }
   }
   const focus = projection.getCenter(point);
   const size = projection.getSize(new Vector3());
   const half = Math.max(1, size.y, size.x / aspect) / (2 * 0.84);
   camera.left = focus.x - half * aspect;
   camera.right = focus.x + half * aspect;
   camera.top = focus.y + half;
   camera.bottom = focus.y - half;
   camera.far = span * 3 + 8;
   camera.updateProjectionMatrix();
   return camera;
}
