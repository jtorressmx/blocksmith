import { Box3, MathUtils, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';

const viewpoint = new Vector3(0.78, 0.74, 1).normalize();

/**
 * Frame a visible slice while keeping high and low layers clear of the floating controls.
 * @param camera Orbit camera with the current viewport aspect ratio.
 * @param bounds Occupied world-space voxel bounds.
 * @param viewportHeight Available canvas height in CSS pixels, before overlaying the toolbars.
 * @returns The world-space focus point for orbit controls.
 */
export function frameOrbit(camera: PerspectiveCamera, bounds: Box3, viewportHeight: number) {
   const center = bounds.getCenter(new Vector3());
   const half = bounds.getSize(new Vector3()).multiplyScalar(0.5);
   camera.fov = 38;
   camera.position.copy(center).add(viewpoint);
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
   camera.position.copy(center).addScaledVector(viewpoint, distance);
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
 * @returns A camera with uniform padding on the limiting axis.
 */
export function frameThumbnail(
   positions: Iterable<Float32Array>,
   bounds: Box3,
   aspect: number,
   direction = viewpoint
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
